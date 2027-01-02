-- Banco descartável PGlite. O laboratório simula auth.jwt() com neka.qa.aal.
begin;
set local statement_timeout = '10s';

do $$
declare
  owner_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  paid_org uuid;
  trial_org uuid;
  nia constant text := 'nia-2026-12-21';
  agenda constant text := 'agenda-2026-12-21';
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    select u, u::text || '@example.test', now(), '{}'::jsonb
    from unnest(array[owner_id, member_id]) u;
  insert into auth.mfa_factors (user_id, status) values (member_id, 'verified');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform set_config('neka.qa.aal', 'aal1', true);
  paid_org := public.create_organization('QA NIA A');
  trial_org := public.create_organization('QA NIA B');
  insert into public.billing_subscriptions
    (organization_id, provider, status, plan_code, current_period_start, current_period_end)
    values (paid_org, 'asaas', 'active', 'neka_monthly', now(), now() + interval '1 day');
  insert into public.organization_members (organization_id, user_id, role)
    values (paid_org, member_id, 'collaborator');

  if has_any_column_privilege('anon', 'public.nia_release_reads', 'select,insert')
     or has_any_column_privilege('authenticated', 'public.nia_release_reads', 'update')
     or has_table_privilege('authenticated', 'public.nia_release_reads', 'delete,truncate')
     or has_column_privilege('authenticated', 'public.nia_release_reads', 'read_at', 'select,insert')
  then raise exception 'Permissões excessivas para leituras da NIA'; end if;

  set local role authenticated;
  perform public.office_trial(trial_org, true);
  -- Verifica a nova entrada e desfaz somente a linha de teste.
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id)
      values (paid_org, owner_id, 'neka-2027-01-01'), (paid_org, owner_id, 'neka-2027-01-02');
    raise exception using errcode = 'Z1600';
  exception when sqlstate 'Z1600' then null;
  end;
  insert into public.nia_release_reads (organization_id, user_id, release_id)
    values (paid_org, owner_id, nia), (trial_org, owner_id, nia), (trial_org, owner_id, agenda);
  if (select array_agg(release_id) from public.nia_release_reads
      where organization_id = paid_org and user_id = owner_id) is distinct from array[nia]
  then raise exception 'Filtro por conta e escritório incorreto'; end if;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, owner_id, nia);
    raise exception 'Leitura duplicada';
  exception when unique_violation then null; end;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, owner_id, 'inexistente');
    raise exception 'ID de novidade não aprovado';
  exception when check_violation then null; end;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, member_id, nia);
    raise exception 'Proprietário marcou em nome de outra pessoa';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', member_id::text, true);
  perform set_config('neka.qa.aal', 'aal2', true);
  if exists (select release_id from public.nia_release_reads) then
    raise exception 'Colaborador vê leituras de outro usuário';
  end if;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (trial_org, member_id, nia);
    raise exception 'Colaborador marcou em outro escritório';
  exception when insufficient_privilege then null; end;
  insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, member_id, nia);
  if (select array_agg(release_id) from public.nia_release_reads) is distinct from array[nia] then
    raise exception 'Leitura do colaborador indisponível com MFA concluído';
  end if;
  perform set_config('neka.qa.aal', 'aal1', true);
  if exists (select release_id from public.nia_release_reads) then
    raise exception 'Leitura disponível sem MFA obrigatório';
  end if;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, member_id, agenda);
    raise exception 'Gravação sem MFA obrigatório';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if (select count(release_id) from public.nia_release_reads) <> 3 then
    raise exception 'Proprietário deveria ver apenas as três leituras próprias';
  end if;
  perform public.remove_organization_member(paid_org, member_id);
  reset role;
  if exists (select from public.nia_release_reads where user_id = member_id)
     or (select count(*) from public.nia_release_reads where user_id = owner_id and read_at = now()) <> 3
  then raise exception 'Remoção do membro ou data de leitura incorreta'; end if;
  update private.office_trials set started_at = now() - interval '8 days' where organization_id = trial_org;

  set local role authenticated;
  if exists (select release_id from public.nia_release_reads where organization_id = trial_org) then
    raise exception 'Leituras disponíveis após expiração';
  end if;
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (trial_org, owner_id, nia);
    raise exception 'Gravação após expiração';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  perform set_config('neka.qa.aal', 'aal2', true);
  begin
    insert into public.nia_release_reads (organization_id, user_id, release_id) values (paid_org, member_id, nia);
    raise exception 'Gravação após remoção do membro';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
