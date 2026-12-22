-- Somente PGlite, sem envio de mensagens nem serviços externos.
BEGIN;
DO $$
DECLARE
  owner_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  office_id uuid;
  other_office uuid;
  invite jsonb;
  key_id uuid;
  digest text;
  result jsonb;
  target text := 'equipe@example.test';
  threshold integer;
BEGIN
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    SELECT u, u::text || '@example.test', now(), '{}'::jsonb FROM unnest(array[owner_id,manager_id]) u;
  INSERT INTO auth.mfa_factors(user_id, status) VALUES (manager_id, 'verified');
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  office_id := public.create_organization('Testes de envio A');
  other_office := public.create_organization('Testes de envio B');
  INSERT INTO public.billing_subscriptions
    (organization_id, provider, status, plan_code, current_period_start, current_period_end)
    SELECT o, 'asaas', 'active', 'neka_monthly', now(), now() + interval '1 day'
    FROM unnest(array[office_id,other_office]) o;
  INSERT INTO public.organization_members (organization_id, user_id, role)
    VALUES (office_id, manager_id, 'admin');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', manager_id::text, true);
  invite := public.create_organization_invitation(office_id, 'Equipe@EXAMPLE.test', 'lawyer');
  key_id := (invite->>'invitation_id')::uuid;
  digest := encode(sha256(convert_to(invite->>'token', 'UTF8')), 'hex');
  BEGIN
    PERFORM public.reserve_team_invitation_email(key_id,manager_id,digest,'aal2');
    RAISE EXCEPTION 'Reserva disponível ao navegador';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.finish_team_invitation_email(key_id,'sent');
    RAISE EXCEPTION 'Confirmação disponível ao navegador';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT FROM public.list_team_invitation_emails(office_id)) THEN
    RAISE EXCEPTION 'Criar o convite não deve disparar um envio no banco';
  END IF;
  SET LOCAL ROLE service_role;
  IF public.reserve_team_invitation_email(key_id,manager_id,digest,'aal1') <> '{"status":"unavailable"}'::jsonb
     OR public.reserve_team_invitation_email(key_id,owner_id,digest,'aal2') <> '{"status":"unavailable"}'::jsonb
     OR public.reserve_team_invitation_email(key_id,manager_id,repeat('0', 64),'aal2') <> '{"status":"unavailable"}'::jsonb
     OR public.reserve_team_invitation_email(key_id,manager_id,digest,NULL) <> '{"status":"unavailable"}'::jsonb THEN
    RAISE EXCEPTION 'Reserva sem segundo fator, autor ou prova do convite';
  END IF;
  RESET ROLE;
  UPDATE public.organization_members SET role='collaborator' WHERE user_id=manager_id;
  IF public.reserve_team_invitation_email(key_id,manager_id,digest,'aal2')->>'status' <> 'unavailable' THEN
    RAISE EXCEPTION 'Gestor sem permissão atual conseguiu reservar';
  END IF;
  BEGIN
    PERFORM public.list_team_invitation_emails(office_id);
    RAISE EXCEPTION 'Colaborador com acesso aos envios';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.organization_members SET role='admin' WHERE user_id=manager_id;
  SET LOCAL ROLE service_role;
  result := public.reserve_team_invitation_email(key_id,manager_id,digest,'aal2');
  IF result IS DISTINCT FROM jsonb_build_object('status','reserved','email',target,'role','lawyer','expires_at',invite->'expires_at')
      OR public.reserve_team_invitation_email(key_id,manager_id,digest,'aal2') <> '{"status":"duplicate"}'::jsonb THEN
    RAISE EXCEPTION 'Reserva incorreta ou duplicada';
  END IF;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('neka.qa.aal','aal1',true);
  BEGIN
    PERFORM public.list_team_invitation_emails(office_id);
    RAISE EXCEPTION 'Consulta sem segundo fator';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('neka.qa.aal','aal2',true);
  BEGIN
    PERFORM public.list_team_invitation_emails(other_office);
    RAISE EXCEPTION 'Consulta entre escritórios';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF NOT EXISTS(SELECT FROM public.list_team_invitation_emails(office_id)
                WHERE invitation_id=key_id AND email_status='reserved') THEN
    RAISE EXCEPTION 'Reserva não exibida';
  END IF;
  RESET ROLE;
  UPDATE neka_guard.team_invitation_emails SET attempted_at = now() - interval '3 minutes';
  IF NOT EXISTS(SELECT FROM public.list_team_invitation_emails(office_id) WHERE email_status='unknown') THEN
    RAISE EXCEPTION 'Reserva antiga sem resposta deve ficar incerta';
  END IF;
  SET LOCAL ROLE service_role;
  IF public.finish_team_invitation_email(key_id,'delivered') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
  IF NOT public.finish_team_invitation_email(key_id,'sent') THEN RAISE EXCEPTION 'Envio não registrado'; END IF;
  IF public.finish_team_invitation_email(key_id,'failed') THEN RAISE EXCEPTION 'Envio sobrescrito'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  IF NOT EXISTS(SELECT FROM public.list_team_invitation_emails(office_id) WHERE email_status='sent')
     OR EXISTS(SELECT FROM public.list_team_invitation_emails(other_office)) THEN
    RAISE EXCEPTION 'Estado final ou isolamento incorreto';
  END IF;
  PERFORM public.revoke_organization_invitation(key_id);
  SET LOCAL ROLE service_role;
  IF public.reserve_team_invitation_email(key_id,manager_id,digest,'aal2')->>'status' <> 'unavailable' THEN
    RAISE EXCEPTION 'Convite revogado';
  END IF;

  -- O destinatário já recebeu uma tentativa. Somente mais duas são permitidas,
  -- inclusive se o convite for substituído, o escritório mudar ou o envio falhar.
  FOR n IN 2..4 LOOP
    SET LOCAL ROLE authenticated;
    invite := public.create_organization_invitation(other_office, target, 'admin');
    key_id := (invite->>'invitation_id')::uuid;
    digest := encode(sha256(convert_to(invite->>'token', 'UTF8')), 'hex');
    SET LOCAL ROLE service_role;
    result := public.reserve_team_invitation_email(key_id,owner_id,digest,'aal1');
    IF n = 4 THEN
      IF result IS DISTINCT FROM '{"status":"limited"}'::jsonb
         OR public.finish_team_invitation_email(key_id,'sent') THEN RAISE EXCEPTION 'Limite do destinatário'; END IF;
    ELSIF result->>'status' <> 'reserved' OR NOT public.finish_team_invitation_email(key_id,'failed') THEN
      RAISE EXCEPTION 'Limite prematuro ou falha sem registro';
    END IF;
  END LOOP;

  -- Testar cada janela independentemente com históricos descartáveis.
  RESET ROLE;
  FOREACH threshold IN ARRAY ARRAY[10,20,50,1500] LOOP
    DELETE FROM neka_guard.team_invitation_emails;
    WITH history AS (
      INSERT INTO public.organization_invitations(organization_id, email, role, token_hash, status, invited_by, expires_at)
      SELECT other_office, n::text || '@example.test', 'lawyer', gen_random_uuid()::text,
             'revoked', owner_id, now() + interval '1 day'
      FROM generate_series(1,threshold) n RETURNING id
    )
    INSERT INTO neka_guard.team_invitation_emails(invitation_id,attempted_at,email_status)
    SELECT id, now() - CASE threshold WHEN 1500 THEN interval '30 days'
                    WHEN 10 THEN interval '10 minutes' ELSE interval '2 hours' END, 'unknown'
    FROM history;
    invite := public.create_organization_invitation(
      CASE WHEN threshold IN (10,50) THEN office_id ELSE other_office END, target, 'lawyer'
    );
    key_id := (invite->>'invitation_id')::uuid;
    digest := encode(sha256(convert_to(invite->>'token', 'UTF8')), 'hex');
    IF public.reserve_team_invitation_email(key_id,owner_id,digest,'aal1') IS DISTINCT FROM '{"status":"limited"}'::jsonb THEN
      RAISE EXCEPTION 'Limite não aplicado (%)', threshold;
    END IF;
  END LOOP;
  UPDATE neka_guard.team_invitation_emails SET attempted_at = now() - interval '32 days';
  invite := public.create_organization_invitation(office_id, target, 'lawyer');
  key_id := (invite->>'invitation_id')::uuid;
  digest := encode(sha256(convert_to(invite->>'token', 'UTF8')), 'hex');
  IF public.reserve_team_invitation_email(key_id,owner_id,digest,'aal1')->>'status' <> 'reserved' THEN
    RAISE EXCEPTION 'Cota vencida ainda bloqueia convites';
  END IF;
  UPDATE public.organization_invitations SET created_at=now()-interval '8 days', expires_at=now()-interval '1 day'
    WHERE id=key_id;
  IF public.reserve_team_invitation_email(key_id,owner_id,digest,'aal1')->>'status' <> 'unavailable' THEN
    RAISE EXCEPTION 'Convite expirado';
  END IF;
END;
$$;
ROLLBACK;
