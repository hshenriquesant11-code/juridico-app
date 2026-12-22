-- Aplicar em uma única transação. Convites existentes não iniciam nenhum envio.
SET LOCAL lock_timeout = '5s';

-- Apenas metadados. O destinatário e o autor continuam na tabela de convites.
CREATE TABLE neka_guard.team_invitation_emails (
  invitation_id uuid PRIMARY KEY REFERENCES public.organization_invitations(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL,
  email_status text NOT NULL CHECK (email_status IN ('reserved', 'sent', 'failed', 'unknown', 'limited'))
);
ALTER TABLE neka_guard.team_invitation_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE neka_guard.team_invitation_emails FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX team_invitation_emails_attempted_idx ON neka_guard.team_invitation_emails (attempted_at)
  WHERE email_status <> 'limited';

-- A função de borda valida a sessão e fornece o usuário e o nível da sessão.
-- O cliente nunca escolhe o destinatário do envio nem informa esses dois dados.
CREATE FUNCTION neka_guard.reserve_team_invitation_email(
  p_invitation_id uuid, p_actor_id uuid, p_token_hash text, p_aal text
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  invitation public.organization_invitations%ROWTYPE;
  attempted timestamptz;
  limited boolean;
BEGIN
  IF p_actor_id IS NULL OR p_aal IS NULL OR p_aal NOT IN ('aal1', 'aal2')
     OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN '{"status":"unavailable"}'::jsonb;
  END IF;

  SELECT i.* INTO invitation
  FROM public.organization_invitations i
  JOIN public.organization_members m ON m.organization_id = i.organization_id AND m.user_id = i.invited_by
  WHERE i.id = p_invitation_id AND i.invited_by = p_actor_id AND i.token_hash = p_token_hash
    AND i.status = 'pending' AND i.expires_at > now()
    AND i.role IN ('lawyer', 'collaborator', 'admin')
    AND (m.role = 'owner' OR (m.role = 'admin' AND i.role <> 'admin'))
    AND i.email !~ '[[:cntrl:][:space:],;<>]'
  FOR SHARE OF i, m;
  IF NOT FOUND OR private.organization_member_limit(invitation.organization_id) IS NULL
     OR (p_aal <> 'aal2' AND EXISTS (
       SELECT FROM auth.mfa_factors f WHERE f.user_id = p_actor_id AND f.status = 'verified'
     )) THEN
    RETURN '{"status":"unavailable"}'::jsonb;
  END IF;

  -- Uma trava para os totais de todos os escritórios, liberada no commit antes
  -- de chamar o Resend. Após a espera, ler o saldo num novo snapshot da API.
  PERFORM pg_advisory_xact_lock(hashtextextended('neka.team_invitation_emails', 0));
  attempted := clock_timestamp();
  IF invitation.expires_at <= attempted THEN
    RETURN '{"status":"unavailable"}'::jsonb;
  END IF;
  IF EXISTS (SELECT FROM neka_guard.team_invitation_emails WHERE invitation_id = p_invitation_id) THEN
    RETURN '{"status":"duplicate"}'::jsonb;
  END IF;

  -- Janelas móveis incluem falhas e resultados incertos. Não devolver cota
  -- ao revogar ou reemitir. Reservar metade do plano para os demais e-mails.
  SELECT count(*) >= 1500
    OR count(*) FILTER (WHERE e.attempted_at > attempted - interval '24 hours') >= 50
    OR count(*) FILTER (WHERE e.attempted_at > attempted - interval '24 hours'
                          AND i.organization_id = invitation.organization_id) >= 20
    OR count(*) FILTER (WHERE e.attempted_at > attempted - interval '1 hour'
                          AND i.invited_by = p_actor_id) >= 10
    OR count(*) FILTER (WHERE e.attempted_at > attempted - interval '24 hours'
                          AND i.email = invitation.email) >= 3
  INTO limited
  FROM neka_guard.team_invitation_emails e
  JOIN public.organization_invitations i ON i.id = e.invitation_id
  WHERE e.attempted_at > attempted - interval '744 hours' AND e.email_status <> 'limited';

  INSERT INTO neka_guard.team_invitation_emails (invitation_id, attempted_at, email_status)
  VALUES (p_invitation_id, attempted, CASE WHEN limited THEN 'limited' ELSE 'reserved' END);
  IF limited THEN
    RETURN '{"status":"limited"}'::jsonb;
  END IF;
  RETURN jsonb_build_object('status', 'reserved', 'email', invitation.email,
                            'role', invitation.role, 'expires_at', invitation.expires_at);
END;
$$;

CREATE FUNCTION neka_guard.finish_team_invitation_email(p_invitation_id uuid, p_status text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE neka_guard.team_invitation_emails SET email_status = p_status
  WHERE invitation_id = p_invitation_id AND email_status = 'reserved'
    AND p_status IN ('sent', 'failed', 'unknown');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION neka_guard.list_team_invitation_emails(p_organization_id uuid)
RETURNS TABLE(invitation_id uuid, email_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR private.has_org_role(
    p_organization_id, ARRAY['owner', 'admin']::public.organization_role[]
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Sem permissão para consultar os envios desta equipe.' USING ERRCODE = '42501';
  END IF;

  -- A mesma janela dos 50 convites recentes. Uma reserva sem confirmação
  -- indica resultado incerto, nunca uma entrega confirmada.
  RETURN QUERY
  SELECT e.invitation_id, CASE
    WHEN e.email_status = 'reserved' AND e.attempted_at < now() - interval '2 minutes'
    THEN 'unknown' ELSE e.email_status END
  FROM (
    SELECT i.id FROM public.organization_invitations i
    WHERE i.organization_id = p_organization_id ORDER BY i.created_at DESC LIMIT 50
  ) recent
  JOIN neka_guard.team_invitation_emails e ON e.invitation_id = recent.id;
END;
$$;

-- Vincular as chamadas por OID sem expor o esquema ou conceder USAGE.
CREATE FUNCTION public.reserve_team_invitation_email(
  p_invitation_id uuid, p_actor_id uuid, p_token_hash text, p_aal text
)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.reserve_team_invitation_email($1, $2, $3, $4);

CREATE FUNCTION public.finish_team_invitation_email(p_invitation_id uuid, p_status text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = ''
RETURN neka_guard.finish_team_invitation_email($1, $2);

CREATE FUNCTION public.list_team_invitation_emails(p_organization_id uuid)
RETURNS TABLE(invitation_id uuid, email_status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
BEGIN ATOMIC
  SELECT * FROM neka_guard.list_team_invitation_emails($1);
END;

REVOKE ALL ON FUNCTION
  public.reserve_team_invitation_email(uuid, uuid, text, text),
  neka_guard.reserve_team_invitation_email(uuid, uuid, text, text),
  public.finish_team_invitation_email(uuid, text),
  neka_guard.finish_team_invitation_email(uuid, text),
  public.list_team_invitation_emails(uuid),
  neka_guard.list_team_invitation_emails(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.reserve_team_invitation_email(uuid, uuid, text, text),
  neka_guard.reserve_team_invitation_email(uuid, uuid, text, text),
  public.finish_team_invitation_email(uuid, text),
  neka_guard.finish_team_invitation_email(uuid, text)
TO service_role;
GRANT EXECUTE ON FUNCTION
  public.list_team_invitation_emails(uuid),
  neka_guard.list_team_invitation_emails(uuid)
TO authenticated;
NOTIFY pgrst, 'reload schema';
