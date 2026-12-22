-- NEKA. Aplicar em uma única transação. Não há alteração de dados.
-- Manter neka_guard fora dos esquemas da API. Não conceder USAGE aos clientes.
SET LOCAL lock_timeout = '5s';
CREATE SCHEMA neka_guard;
REVOKE ALL ON SCHEMA neka_guard FROM PUBLIC, anon, authenticated, service_role;

-- Acesso à equipe e preservação de convites de administrador.
CREATE OR REPLACE FUNCTION public.create_organization_invitation(
  p_organization_id uuid,
  p_email text,
  p_role public.organization_role
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_role public.organization_role;
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_token text;
  v_token_hash text;
  v_invitation_id uuid;
  v_expires_at timestamptz;
  v_locked_organization_id uuid;
  v_max_members integer;
  v_member_count integer;
  v_pending_count integer;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'É necessário entrar na NEKA.' USING ERRCODE = '28000';
  END IF;
  IF private.session_has_required_aal() IS NOT TRUE THEN
    RAISE EXCEPTION 'Conclua a verificação em duas etapas antes de continuar.'
      USING ERRCODE = '42501';
  END IF;

  -- Always lock the organization before invitation rows. Acceptance uses
  -- the same lock order to prevent overbooking and avoid lock-order deadlocks.
  SELECT o.id INTO v_locked_organization_id
  FROM public.organizations AS o
  WHERE o.id = p_organization_id
    AND private.has_org_role(o.id, ARRAY['owner', 'admin']::public.organization_role[])
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Somente o proprietário ou administrador pode convidar membros.' USING ERRCODE = '42501';
  END IF;

  SELECT m.role INTO v_actor_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = v_actor_id
  FOR SHARE;
  IF NOT FOUND OR private.has_org_role(
    p_organization_id, ARRAY['owner', 'admin']::public.organization_role[]
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Somente o proprietário ou administrador pode convidar membros.' USING ERRCODE = '42501';
  END IF;

  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR char_length(v_email) NOT BETWEEN 6 AND 254 THEN
    RAISE EXCEPTION 'Informe um endereço de e-mail válido.' USING ERRCODE = '22023';
  END IF;
  IF p_role IS NULL OR p_role = 'owner'::public.organization_role THEN
    RAISE EXCEPTION 'A função proprietário não pode ser atribuída por convite.' USING ERRCODE = '22023';
  END IF;
  IF v_actor_role = 'admin'::public.organization_role
     AND p_role = 'admin'::public.organization_role THEN
    RAISE EXCEPTION 'Somente o proprietário pode convidar outro administrador.' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM auth.users AS u
    JOIN public.organization_members AS m ON m.user_id = u.id
    WHERE m.organization_id = p_organization_id
      AND lower(u.email) = v_email
  ) THEN
    RAISE EXCEPTION 'Este e-mail já pertence à equipe deste escritório.' USING ERRCODE = '23505';
  END IF;

  v_max_members := private.organization_member_limit(p_organization_id);
  IF v_max_members IS NULL THEN
    RAISE EXCEPTION 'É necessária uma assinatura vigente de um plano reconhecido para convidar membros.' USING ERRCODE = '55000';
  END IF;

  -- Clear expired rows and replace any still-pending invitation for this email.
  UPDATE public.organization_invitations AS i
  SET status = 'expired'
  WHERE i.organization_id = p_organization_id
    AND i.status = 'pending'
    AND i.expires_at <= pg_catalog.now();

  -- Reemitir um convite também revoga o anterior. Aplicar aqui a mesma
  -- autorização de revoke_organization_invitation, com o escritório já bloqueado.
  IF v_actor_role <> 'owner'::public.organization_role AND EXISTS (
    SELECT 1
    FROM public.organization_invitations AS i
    WHERE i.organization_id = p_organization_id
      AND lower(i.email) = v_email
      AND i.status = 'pending'
      AND i.role = 'admin'::public.organization_role
  ) THEN
    RAISE EXCEPTION 'Somente o proprietário pode substituir convites de administrador.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_invitations AS i
  SET status = 'revoked', revoked_at = pg_catalog.now()
  WHERE i.organization_id = p_organization_id
    AND lower(i.email) = v_email
    AND i.status = 'pending';

  SELECT pg_catalog.count(*)::integer INTO v_member_count
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id;

  SELECT pg_catalog.count(*)::integer INTO v_pending_count
  FROM public.organization_invitations AS i
  WHERE i.organization_id = p_organization_id
    AND i.status = 'pending'
    AND i.expires_at > pg_catalog.now();

  IF v_member_count + v_pending_count >= v_max_members THEN
    RAISE EXCEPTION 'Este escritório atingiu o limite de % membros. Remova um membro ou libere um convite pendente antes de convidar outra pessoa.', v_max_members
      USING ERRCODE = '54000';
  END IF;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_token_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
  v_expires_at := pg_catalog.now() + interval '7 days';

  INSERT INTO public.organization_invitations (
    organization_id, email, role, token_hash, status, invited_by, expires_at
  ) VALUES (
    p_organization_id, v_email, p_role, v_token_hash, 'pending', v_actor_id, v_expires_at
  ) RETURNING id INTO v_invitation_id;

  RETURN jsonb_build_object(
    'invitation_id', v_invitation_id,
    'token', v_token,
    'expires_at', v_expires_at,
    'max_members', v_max_members,
    'used_seats', v_member_count + v_pending_count + 1
  );
END;
$function$;

-- O vínculo é pessoal. Uma seção revogada deixa de exibir o final do celular.
-- O titular mantém a opção de cancelar o vínculo e interromper os avisos.
create or replace function public.wa_suffix(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select right(c.phone, 4)
  from private.wa_contacts c
  where c.organization_id = p_org and c.user_id = auth.uid()
    and private.has_active_subscription(p_org)
    and private.section_ok(p_org, 'intimacoes');
$$;

-- A consulta de assinatura já usa um predicado privado disponível ao usuário.
ALTER FUNCTION public.has_active_organization_subscription(uuid) SECURITY INVOKER;

-- Isolar os corpos privilegiados e manter os mesmos contratos externos.
-- As referências SQL abaixo são resolvidas pelo PostgreSQL na criação (OID).
-- O usuário tem EXECUTE somente nas rotinas necessárias e não tem USAGE no
-- esquema interno. Cada corpo mantém as verificações de sessão e autorização.

ALTER FUNCTION public.accept_organization_invitation(text) SET SCHEMA neka_guard;
CREATE FUNCTION public.accept_organization_invitation(p_token text)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.accept_organization_invitation($1);
REVOKE ALL ON FUNCTION public.accept_organization_invitation(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_organization_invitation(text) TO authenticated;

ALTER FUNCTION public.client_identity(uuid, uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.client_identity(p_org uuid, p_client uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.client_identity($1, $2);
REVOKE ALL ON FUNCTION public.client_identity(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.client_identity(uuid, uuid) TO authenticated;

ALTER FUNCTION public.create_djen_task(uuid, text, uuid, uuid, text, date, uuid, uuid, integer) SET SCHEMA neka_guard;
CREATE FUNCTION public.create_djen_task(p_org uuid, p_source text, p_watch uuid, p_case uuid, p_title text, p_date date, p_responsible uuid, p_request uuid, p_expected_count integer)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.create_djen_task($1, $2, $3, $4, $5, $6, $7, $8, $9);
REVOKE ALL ON FUNCTION public.create_djen_task(uuid, text, uuid, uuid, text, date, uuid, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_djen_task(uuid, text, uuid, uuid, text, date, uuid, uuid, integer) TO authenticated;

ALTER FUNCTION public.create_organization(text) SET SCHEMA neka_guard;
CREATE FUNCTION public.create_organization(p_name text)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.create_organization($1);
REVOKE ALL ON FUNCTION public.create_organization(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_organization(text) TO authenticated;

ALTER FUNCTION public.create_organization_invitation(uuid, text, public.organization_role) SET SCHEMA neka_guard;
CREATE FUNCTION public.create_organization_invitation(p_organization_id uuid, p_email text, p_role public.organization_role)
RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.create_organization_invitation($1, $2, $3);
REVOKE ALL ON FUNCTION public.create_organization_invitation(uuid, text, public.organization_role) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_organization_invitation(uuid, text, public.organization_role) TO authenticated;

ALTER FUNCTION public.disconnect_wa(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.disconnect_wa(p_org uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.disconnect_wa($1);
REVOKE ALL ON FUNCTION public.disconnect_wa(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.disconnect_wa(uuid) TO authenticated;

ALTER FUNCTION public.finalize_case_document_deletion(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.finalize_case_document_deletion(p_document_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.finalize_case_document_deletion($1);
REVOKE ALL ON FUNCTION public.finalize_case_document_deletion(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finalize_case_document_deletion(uuid) TO authenticated;

ALTER FUNCTION public.list_organization_invitations(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.list_organization_invitations(p_organization_id uuid)
RETURNS TABLE(id uuid, email text, role public.organization_role, status text, expires_at timestamptz, created_at timestamptz)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
BEGIN ATOMIC
  SELECT * FROM neka_guard.list_organization_invitations($1);
END;
REVOKE ALL ON FUNCTION public.list_organization_invitations(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_organization_invitations(uuid) TO authenticated;

ALTER FUNCTION public.list_organization_members(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.list_organization_members(p_organization_id uuid)
RETURNS TABLE(user_id uuid, email text, full_name text, role public.organization_role, joined_at timestamptz)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
BEGIN ATOMIC
  SELECT * FROM neka_guard.list_organization_members($1);
END;
REVOKE ALL ON FUNCTION public.list_organization_members(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_organization_members(uuid) TO authenticated;

ALTER FUNCTION public.office_sections(uuid, uuid, text[]) SET SCHEMA neka_guard;
CREATE FUNCTION public.office_sections(p_org uuid, p_user uuid DEFAULT NULL, p_sections text[] DEFAULT NULL)
RETURNS text[]
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.office_sections($1, $2, $3);
REVOKE ALL ON FUNCTION public.office_sections(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.office_sections(uuid, uuid, text[]) TO authenticated;

ALTER FUNCTION public.office_trial(uuid, boolean) SET SCHEMA neka_guard;
CREATE FUNCTION public.office_trial(p_org uuid, p_start boolean DEFAULT false)
RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.office_trial($1, $2);
REVOKE ALL ON FUNCTION public.office_trial(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.office_trial(uuid, boolean) TO authenticated;

ALTER FUNCTION public.publish_case_document_upload(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.publish_case_document_upload(p_document_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.publish_case_document_upload($1);
REVOKE ALL ON FUNCTION public.publish_case_document_upload(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.publish_case_document_upload(uuid) TO authenticated;

ALTER FUNCTION public.record_court_alert(uuid, uuid, text, date, text) SET SCHEMA neka_guard;
CREATE FUNCTION public.record_court_alert(p_org uuid, p_case uuid, p_npu text, p_day date, p_kind text)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.record_court_alert($1, $2, $3, $4, $5);
REVOKE ALL ON FUNCTION public.record_court_alert(uuid, uuid, text, date, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_court_alert(uuid, uuid, text, date, text) TO authenticated;

ALTER FUNCTION public.register_case_check(uuid, uuid, text, text, date, date, uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.register_case_check(p_org uuid, p_case uuid, p_source text, p_event text, p_day date, p_next date, p_request uuid)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.register_case_check($1, $2, $3, $4, $5, $6, $7);
REVOKE ALL ON FUNCTION public.register_case_check(uuid, uuid, text, text, date, date, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_case_check(uuid, uuid, text, text, date, date, uuid) TO authenticated;

ALTER FUNCTION public.remove_organization_member(uuid, uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.remove_organization_member(p_organization_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.remove_organization_member($1, $2);
REVOKE ALL ON FUNCTION public.remove_organization_member(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.remove_organization_member(uuid, uuid) TO authenticated;

ALTER FUNCTION public.reserve_judicial_search(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.reserve_judicial_search(p_org uuid)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.reserve_judicial_search($1);
REVOKE ALL ON FUNCTION public.reserve_judicial_search(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_judicial_search(uuid) TO authenticated;

ALTER FUNCTION public.revoke_organization_invitation(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.revoke_organization_invitation(p_invitation_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.revoke_organization_invitation($1);
REVOKE ALL ON FUNCTION public.revoke_organization_invitation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_organization_invitation(uuid) TO authenticated;

ALTER FUNCTION public.save_client_profile(uuid, uuid, jsonb, timestamptz) SET SCHEMA neka_guard;
CREATE FUNCTION public.save_client_profile(p_org uuid, p_client uuid, p_form jsonb, p_revision timestamptz DEFAULT NULL)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.save_client_profile($1, $2, $3, $4);
REVOKE ALL ON FUNCTION public.save_client_profile(uuid, uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_client_profile(uuid, uuid, jsonb, timestamptz) TO authenticated;

ALTER FUNCTION public.start_wa_pair(uuid, text) SET SCHEMA neka_guard;
CREATE FUNCTION public.start_wa_pair(p_org uuid, p_phone text)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.start_wa_pair($1, $2);
REVOKE ALL ON FUNCTION public.start_wa_pair(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.start_wa_pair(uuid, text) TO authenticated;

ALTER FUNCTION public.update_organization_member_role(uuid, uuid, public.organization_role) SET SCHEMA neka_guard;
CREATE FUNCTION public.update_organization_member_role(p_organization_id uuid, p_user_id uuid, p_new_role public.organization_role)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.update_organization_member_role($1, $2, $3);
REVOKE ALL ON FUNCTION public.update_organization_member_role(uuid, uuid, public.organization_role) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_organization_member_role(uuid, uuid, public.organization_role) TO authenticated;

ALTER FUNCTION public.wa_suffix(uuid) SET SCHEMA neka_guard;
CREATE FUNCTION public.wa_suffix(p_org uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.wa_suffix($1);
REVOKE ALL ON FUNCTION public.wa_suffix(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wa_suffix(uuid) TO authenticated;

-- Validar o conjunto de operações internas antes de recarregar a API.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA neka_guard FROM PUBLIC, anon, service_role;
DO $guard$
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'neka_guard' AND p.prosecdef
        AND p.proconfig @> ARRAY['search_path=""']
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')) <> 21
    OR has_schema_privilege('authenticated','neka_guard','USAGE')
    OR has_schema_privilege('anon','neka_guard','USAGE') THEN
    RAISE EXCEPTION 'Verifique as permissões das funções internas da NEKA.';
  END IF;
END;
$guard$;
NOTIFY pgrst, 'reload schema';
