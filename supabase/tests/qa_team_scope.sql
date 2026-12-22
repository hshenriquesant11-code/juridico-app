-- Escritórios e identidades fictícios. Executar exclusivamente no laboratório PGlite.
begin;
set local statement_timeout = '10s';
do $$
declare
  titular uuid := gen_random_uuid();
  gestor uuid := gen_random_uuid();
  membro uuid := gen_random_uuid();
  escritorio uuid;
  outro uuid;
  convite jsonb;
  novo jsonb;
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    select u, u::text || '@example.test', now(), '{}'::jsonb
    from unnest(array[titular, gestor, membro]) u;
  insert into auth.mfa_factors(user_id, status) values (gestor, 'verified');
  perform set_config('request.jwt.claim.sub', titular::text, true);
  escritorio := public.create_organization('Equipe A');
  outro := public.create_organization('Equipe B');
  insert into public.billing_subscriptions
    (organization_id, provider, status, plan_code, current_period_start, current_period_end)
    values (escritorio, 'asaas', 'active', 'neka_monthly', now(), now() + interval '1 day');
  insert into public.organization_members (organization_id, user_id, role)
    values (escritorio, gestor, 'admin'), (escritorio, membro, 'collaborator');

  set local role authenticated;
  convite := public.create_organization_invitation(escritorio, 'convite@example.test', 'admin');
  perform set_config('request.jwt.claim.sub', gestor::text, true);
  perform set_config('neka.qa.aal', 'aal1', true);
  begin
    perform public.list_organization_members(escritorio);
    raise exception 'Membros disponíveis sem concluir o segundo fator';
  exception when insufficient_privilege then null; end;
  begin
    perform public.list_organization_invitations(escritorio);
    raise exception 'Convites disponíveis sem concluir o segundo fator';
  exception when insufficient_privilege then null; end;
  perform set_config('neka.qa.aal', 'aal2', true);
  if (select count(*) from public.list_organization_members(escritorio)) <> 3
    then raise exception 'Diretório de equipe incorreto'; end if;
  begin
    perform public.list_organization_members(outro);
    raise exception 'Diretório de outro escritório';
  exception when insufficient_privilege then null; end;
  begin
    perform public.list_organization_invitations(outro);
    raise exception 'Convites de outro escritório';
  exception when insufficient_privilege then null; end;
  begin
    perform public.revoke_organization_invitation((convite->>'invitation_id')::uuid);
    raise exception 'Revogação de convite administrativo sem autorização';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_organization_invitation(escritorio, ' Convite@EXAMPLE.test ', 'lawyer');
    raise exception 'Substituição de convite administrativo sem autorização';
  exception when insufficient_privilege then null; end;
  if not exists(select from public.list_organization_invitations(escritorio)
                where id = (convite->>'invitation_id')::uuid and status = 'pending' and role = 'admin')
    then raise exception 'O convite original deveria permanecer pendente'; end if;
  perform set_config('request.jwt.claim.sub', membro::text, true);
  begin
    perform public.list_organization_invitations(escritorio);
    raise exception 'Convites disponíveis para colaborador';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', titular::text, true);
  novo := public.create_organization_invitation(escritorio, 'convite@example.test', 'lawyer');
  perform set_config('request.jwt.claim.sub', gestor::text, true);
  perform public.create_organization_invitation(escritorio, 'convite@example.test', 'collaborator');
  if (select count(*) from public.list_organization_invitations(escritorio)
      where id in ((convite->>'invitation_id')::uuid, (novo->>'invitation_id')::uuid)
        and status = 'revoked') <> 2
    then raise exception 'Reemissões autorizadas devem substituir os convites anteriores'; end if;
end $$;
rollback;
