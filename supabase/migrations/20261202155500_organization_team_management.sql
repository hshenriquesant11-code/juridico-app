-- ============================================================
-- NEKA | Organization team management and secure invitations
-- Revised before first staging application.
-- Additive migration. Apply to STAGING first; do not apply to production.
-- Membership writes are only available through SECURITY DEFINER RPCs.
-- Invitation tokens are returned once and stored only as SHA-256 hashes.
-- Seat cap: 5 total members per organization, including owner.
-- Pending, unexpired invitations reserve a seat.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Server-side plan entitlements.
-- Unknown plan codes fail closed. Values are managed only by migrations.
-- ------------------------------------------------------------
CREATE TABLE private.billing_plan_entitlements (
  plan_code text PRIMARY KEY,
  max_members integer NOT NULL CHECK (max_members BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT billing_plan_entitlements_plan_code_check
    CHECK (char_length(btrim(plan_code)) BETWEEN 2 AND 80)
);

ALTER TABLE private.billing_plan_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.billing_plan_entitlements FROM PUBLIC, anon, authenticated;

INSERT INTO private.billing_plan_entitlements (plan_code, max_members)
VALUES
  ('neka_monthly', 5),
  ('neka_annual', 5),
  ('neka_founder_annual', 5)
ON CONFLICT (plan_code) DO UPDATE
SET max_members = EXCLUDED.max_members,
    updated_at = pg_catalog.now();

COMMENT ON TABLE private.billing_plan_entitlements IS
  'Private server-side entitlement map. max_members includes the organization owner and seats reserved by pending, unexpired invitations.';

-- Returns the member limit for the currently paid subscription, or NULL
-- when there is no currently eligible subscription or its plan is unknown.
CREATE OR REPLACE FUNCTION private.organization_member_limit(p_organization_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT e.max_members
  FROM (
    SELECT s.plan_code
    FROM public.billing_subscriptions AS s
    WHERE s.organization_id = p_organization_id
      AND (
        s.status IN ('active', 'past_due')
        OR (s.status = 'canceled' AND s.cancel_at_period_end = true)
      )
      AND s.current_period_start IS NOT NULL
      AND s.current_period_end IS NOT NULL
      AND s.current_period_start <= pg_catalog.now()
      AND s.current_period_end > pg_catalog.now()
    ORDER BY s.current_period_start DESC, s.created_at DESC
    LIMIT 1
  ) AS current_subscription
  JOIN private.billing_plan_entitlements AS e
    ON e.plan_code = current_subscription.plan_code;
$function$;

REVOKE ALL ON FUNCTION private.organization_member_limit(uuid)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION private.organization_member_limit(uuid) IS
  'Returns the server-configured member cap for the organization current paid subscription; NULL means no eligible known plan.';

-- Keep the route guard and restrictive operational RLS policies aligned
-- with the same known-plan and paid-period rules used by team invitations.
CREATE OR REPLACE FUNCTION private.has_active_subscription(
  p_organization_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    private.is_org_member(p_organization_id)
    AND private.organization_member_limit(p_organization_id) IS NOT NULL;
$function$;

COMMENT ON FUNCTION private.has_active_subscription(uuid) IS
  'Returns true only for an organization member whose organization has a current paid subscription with a recognized plan entitlement.';

-- ------------------------------------------------------------
-- 2. Invitation storage. Raw invitation tokens are never persisted.
-- ------------------------------------------------------------
CREATE TABLE public.organization_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.organization_role NOT NULL,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT organization_invitations_email_format CHECK (
    email = lower(btrim(email))
    AND char_length(email) BETWEEN 6 AND 254
    AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  CONSTRAINT organization_invitations_role_check CHECK (
    role <> 'owner'::public.organization_role
  ),
  CONSTRAINT organization_invitations_status_check CHECK (
    status IN ('pending', 'accepted', 'revoked', 'expired')
  ),
  CONSTRAINT organization_invitations_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX organization_invitations_org_status_created_idx
  ON public.organization_invitations (organization_id, status, created_at DESC);
CREATE INDEX organization_invitations_email_idx
  ON public.organization_invitations (lower(email), organization_id);
CREATE UNIQUE INDEX organization_invitations_one_pending_email_idx
  ON public.organization_invitations (organization_id, lower(email))
  WHERE status = 'pending';

ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_invitations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.organization_invitations TO service_role;

-- ------------------------------------------------------------
-- 3. Member directory.
-- Membership is checked inside the function; emails and profile names
-- are returned only to authenticated members of that organization.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_organization_members(p_organization_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text,
  role public.organization_role,
  joined_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'Você não tem acesso à equipe deste escritório.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.user_id,
    COALESCE(u.email, ''),
    p.full_name,
    m.role,
    m.created_at
  FROM public.organization_members AS m
  LEFT JOIN public.profiles AS p ON p.id = m.user_id
  LEFT JOIN auth.users AS u ON u.id = m.user_id
  WHERE m.organization_id = p_organization_id
  ORDER BY
    CASE m.role
      WHEN 'owner'::public.organization_role THEN 0
      WHEN 'admin'::public.organization_role THEN 1
      WHEN 'lawyer'::public.organization_role THEN 2
      ELSE 3
    END,
    lower(COALESCE(p.full_name, u.email, ''));
END;
$function$;

-- ------------------------------------------------------------
-- 4. Create invitation.
-- Only owner/admin can invite; only owner can grant admin.
-- Organization row lock serializes seat reservations and acceptances.
-- ------------------------------------------------------------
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

  -- Always lock the organization before invitation rows. Acceptance uses
  -- the same lock order to prevent overbooking and avoid lock-order deadlocks.
  SELECT o.id INTO v_locked_organization_id
  FROM public.organizations AS o
  WHERE o.id = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Escritório não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT m.role INTO v_actor_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = v_actor_id
  FOR SHARE;
  IF NOT FOUND OR v_actor_role NOT IN (
    'owner'::public.organization_role,
    'admin'::public.organization_role
  ) THEN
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

-- ------------------------------------------------------------
-- 5. List invitations. Admin/owner only.
-- Expired pending rows are normalized when this list is requested.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_organization_invitations(p_organization_id uuid)
RETURNS TABLE (
  id uuid,
  email text,
  role public.organization_role,
  status text,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organization_id,
    ARRAY['owner', 'admin']::public.organization_role[]
  ) THEN
    RAISE EXCEPTION 'Somente o proprietário ou administrador pode consultar convites.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_invitations AS i
  SET status = 'expired'
  WHERE i.organization_id = p_organization_id
    AND i.status = 'pending'
    AND i.expires_at <= pg_catalog.now();

  RETURN QUERY
  SELECT i.id, i.email, i.role, i.status, i.expires_at, i.created_at
  FROM public.organization_invitations AS i
  WHERE i.organization_id = p_organization_id
  ORDER BY i.created_at DESC
  LIMIT 50;
END;
$function$;

-- ------------------------------------------------------------
-- 6. Accept invitation.
-- The invited account must be authenticated, email-confirmed, and match.
-- Organization lock is taken before invitation row lock (same order as create).
-- The pending invitation already reserves one seat; acceptance converts that
-- reservation into a membership without increasing total seats used.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_organization_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_hash text;
  v_organization_id uuid;
  v_locked_organization_id uuid;
  v_invitation public.organization_invitations%ROWTYPE;
  v_max_members integer;
  v_member_count integer;
  v_pending_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Entre na NEKA para aceitar o convite.' USING ERRCODE = '28000';
  END IF;
  IF p_token IS NULL OR char_length(p_token) < 32 OR char_length(p_token) > 160 THEN
    RAISE EXCEPTION 'Convite inválido ou incompleto.' USING ERRCODE = '22023';
  END IF;

  SELECT lower(u.email), u.email_confirmed_at
  INTO v_user_email, v_email_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_user_id;
  IF v_user_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirme o e-mail da sua conta antes de aceitar o convite.' USING ERRCODE = '28000';
  END IF;

  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');

  -- Read the organization id without locking the invitation first. This keeps
  -- the global lock order organization -> invitation for both create and accept.
  SELECT i.organization_id INTO v_organization_id
  FROM public.organization_invitations AS i
  WHERE i.token_hash = v_hash;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado ou já indisponível.' USING ERRCODE = 'P0001';
  END IF;

  SELECT o.id INTO v_locked_organization_id
  FROM public.organizations AS o
  WHERE o.id = v_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O escritório deste convite não está mais disponível.' USING ERRCODE = 'P0001';
  END IF;

  SELECT i.* INTO v_invitation
  FROM public.organization_invitations AS i
  WHERE i.token_hash = v_hash
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado ou já indisponível.' USING ERRCODE = 'P0001';
  END IF;

  IF v_invitation.status = 'accepted' AND v_invitation.accepted_by = v_user_id THEN
    RETURN v_invitation.organization_id;
  END IF;
  IF v_invitation.status <> 'pending' THEN
    RAISE EXCEPTION 'Este convite não está mais disponível.' USING ERRCODE = 'P0001';
  END IF;
  IF v_invitation.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'Este convite expirou. Solicite um novo ao proprietário do escritório.' USING ERRCODE = 'P0001';
  END IF;
  IF v_invitation.email <> v_user_email THEN
    RAISE EXCEPTION 'Este convite foi enviado para outro e-mail. Entre com a conta correspondente.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.organization_members AS m
    WHERE m.organization_id = v_invitation.organization_id
      AND m.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Você já faz parte deste escritório.' USING ERRCODE = '23505';
  END IF;

  v_max_members := private.organization_member_limit(v_invitation.organization_id);
  IF v_max_members IS NULL THEN
    RAISE EXCEPTION 'Este escritório não possui uma assinatura vigente de um plano reconhecido. Não é possível aceitar o convite agora.' USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_member_count
  FROM public.organization_members AS m
  WHERE m.organization_id = v_invitation.organization_id;

  SELECT pg_catalog.count(*)::integer INTO v_pending_count
  FROM public.organization_invitations AS i
  WHERE i.organization_id = v_invitation.organization_id
    AND i.status = 'pending'
    AND i.expires_at > pg_catalog.now();

  -- This invitation is included in v_pending_count. Converting it to a member
  -- preserves the total reservation count; a value above the limit is rejected.
  IF v_member_count + v_pending_count > v_max_members THEN
    RAISE EXCEPTION 'O limite de % membros deste escritório foi atingido. Peça ao proprietário que libere uma vaga.', v_max_members
      USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_invitation.organization_id, v_user_id, v_invitation.role);

  UPDATE public.organization_invitations
  SET status = 'accepted', accepted_by = v_user_id, accepted_at = pg_catalog.now()
  WHERE id = v_invitation.id;

  RETURN v_invitation.organization_id;
END;
$function$;

-- ------------------------------------------------------------
-- 7. Revoke a pending invitation. Admins cannot revoke admin invitations.
-- Actor membership is locked while the authorization decision is used.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_organization_invitation(p_invitation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_role public.organization_role;
  v_invitation public.organization_invitations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário entrar na NEKA.' USING ERRCODE = '28000';
  END IF;

  SELECT i.* INTO v_invitation
  FROM public.organization_invitations AS i
  WHERE i.id = p_invitation_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT m.role INTO v_actor_role
  FROM public.organization_members AS m
  WHERE m.organization_id = v_invitation.organization_id
    AND m.user_id = auth.uid()
  FOR SHARE;
  IF NOT FOUND OR v_actor_role NOT IN (
    'owner'::public.organization_role,
    'admin'::public.organization_role
  ) THEN
    RAISE EXCEPTION 'Sem permissão para revogar este convite.' USING ERRCODE = '42501';
  END IF;
  IF v_actor_role = 'admin'::public.organization_role
     AND v_invitation.role = 'admin'::public.organization_role THEN
    RAISE EXCEPTION 'Somente o proprietário pode revogar convites de administrador.' USING ERRCODE = '42501';
  END IF;
  IF v_invitation.status <> 'pending' THEN
    RAISE EXCEPTION 'Somente convites pendentes podem ser revogados.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.organization_invitations
  SET status = 'revoked', revoked_at = pg_catalog.now()
  WHERE id = p_invitation_id;
END;
$function$;

-- ------------------------------------------------------------
-- 8. Change member roles. Owner can manage admins;
-- admins can manage lawyers/collaborators.
-- Actor membership is locked while the authorization decision is used.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_organization_member_role(
  p_organization_id uuid,
  p_user_id uuid,
  p_new_role public.organization_role
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_role public.organization_role;
  v_target_role public.organization_role;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'É necessário entrar na NEKA.' USING ERRCODE = '28000';
  END IF;
  IF p_user_id = v_actor_id THEN
    RAISE EXCEPTION 'Você não pode alterar sua própria função.' USING ERRCODE = '42501';
  END IF;
  IF p_new_role IS NULL OR p_new_role = 'owner'::public.organization_role THEN
    RAISE EXCEPTION 'A função proprietário não pode ser atribuída por esta operação.' USING ERRCODE = '22023';
  END IF;

  SELECT m.role INTO v_actor_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = v_actor_id
  FOR SHARE;
  IF NOT FOUND OR v_actor_role NOT IN (
    'owner'::public.organization_role,
    'admin'::public.organization_role
  ) THEN
    RAISE EXCEPTION 'Sem permissão para alterar funções da equipe.' USING ERRCODE = '42501';
  END IF;

  SELECT m.role INTO v_target_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_target_role = 'owner'::public.organization_role THEN
    RAISE EXCEPTION 'Membro não encontrado ou não pode ser alterado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_role = 'admin'::public.organization_role AND (
    v_target_role NOT IN (
      'lawyer'::public.organization_role,
      'collaborator'::public.organization_role
    )
    OR p_new_role NOT IN (
      'lawyer'::public.organization_role,
      'collaborator'::public.organization_role
    )
  ) THEN
    RAISE EXCEPTION 'Administradores só podem alterar funções de advogados e colaboradores.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_members
  SET role = p_new_role
  WHERE organization_id = p_organization_id
    AND user_id = p_user_id;
END;
$function$;

-- ------------------------------------------------------------
-- 9. Remove members. Owner can remove any non-owner;
-- admins can remove lawyers/collaborators.
-- Actor membership is locked while the authorization decision is used.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_organization_member(
  p_organization_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_role public.organization_role;
  v_target_role public.organization_role;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'É necessário entrar na NEKA.' USING ERRCODE = '28000';
  END IF;
  IF p_user_id = v_actor_id THEN
    RAISE EXCEPTION 'O proprietário/administrador não pode remover a própria conta por esta tela.' USING ERRCODE = '42501';
  END IF;

  SELECT m.role INTO v_actor_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = v_actor_id
  FOR SHARE;
  IF NOT FOUND OR v_actor_role NOT IN (
    'owner'::public.organization_role,
    'admin'::public.organization_role
  ) THEN
    RAISE EXCEPTION 'Sem permissão para remover membros.' USING ERRCODE = '42501';
  END IF;

  SELECT m.role INTO v_target_role
  FROM public.organization_members AS m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_target_role = 'owner'::public.organization_role THEN
    RAISE EXCEPTION 'Membro não encontrado ou o proprietário não pode ser removido.' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_role = 'admin'::public.organization_role AND
     v_target_role NOT IN (
       'lawyer'::public.organization_role,
       'collaborator'::public.organization_role
     ) THEN
    RAISE EXCEPTION 'Administradores só podem remover advogados e colaboradores.' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.organization_members
  WHERE organization_id = p_organization_id
    AND user_id = p_user_id;
END;
$function$;

-- ------------------------------------------------------------
-- 10. Explicit execution privileges. No direct table writes are granted.
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.list_organization_members(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_organization_invitation(uuid, text, public.organization_role)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_organization_invitations(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_organization_invitation(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_organization_invitation(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_organization_member_role(uuid, uuid, public.organization_role)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_organization_member(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.list_organization_members(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_organization_invitation(uuid, text, public.organization_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_organization_invitations(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_organization_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_organization_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_organization_member_role(uuid, uuid, public.organization_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_organization_member(uuid, uuid) TO authenticated;

COMMENT ON TABLE public.organization_invitations IS
  'Pending team invitations. Raw tokens are never stored; clients have no direct table access.';
COMMENT ON FUNCTION public.accept_organization_invitation(text) IS
  'Accepts an invitation only when the authenticated user email exactly matches the invited email; validates current subscription and reserved seat capacity.';
COMMENT ON FUNCTION public.create_organization_invitation(uuid, text, public.organization_role) IS
  'Creates a one-time invitation only for owner/admin actors with a current paid plan and an available organization seat.';

COMMIT;
