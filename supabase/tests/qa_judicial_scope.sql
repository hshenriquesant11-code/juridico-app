-- Apenas no laboratório descartável PGlite. Sem contato ou entrega externa.
begin;
set local statement_timeout = '10s';
do $$
declare
  manager uuid := gen_random_uuid();
  member uuid := gen_random_uuid();
  org uuid;
  home_org uuid;
  other_org uuid;
  denied text;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
    select u, u::text || '@example.test', now(), '{}'::jsonb from unnest(array[manager,member]) u;
  insert into auth.mfa_factors(user_id, status) values (member, 'verified');
  perform set_config('request.jwt.claim.sub', manager::text, true);
  org := public.create_organization('QA Judicial A');
  home_org := org;
  other_org := public.create_organization('QA Judicial B');
  insert into private.internal_offices(organization_id, owner_id)
    values (org, manager), (other_org, manager);
  insert into public.organization_members(organization_id, user_id, role)
    values (org, member, 'lawyer');
  insert into private.wa_contacts(organization_id, user_id, phone, verified_at)
    values (org, member, '5593999990001', now()), (org, manager, '5593999990002', now());
  set local role authenticated;
  perform public.office_sections(org, member, array['intimacoes','tarefas','clientes','casos']);
  perform set_config('request.jwt.claim.sub', member::text, true);
  perform set_config('neka.qa.aal', 'aal2', true);
  if public.wa_suffix(org) is distinct from '0001' then raise exception 'Vínculo do titular indisponível'; end if;
  insert into public.judicial_preferences(organization_id, whatsapp_enabled) values (org, true);

  foreach denied in array array['MFA','escritório','seção'] loop
    if denied = 'MFA' then
      perform set_config('neka.qa.aal', 'aal1', true);
    elsif denied = 'escritório' then
      perform set_config('neka.qa.aal', 'aal2', true);
      org := other_org;
    else
      perform set_config('request.jwt.claim.sub', manager::text, true);
      org := home_org;
      perform public.office_sections(org, member, array['tarefas','clientes','casos']);
      perform set_config('request.jwt.claim.sub', member::text, true);
    end if;
    if public.wa_suffix(org) is not null then raise exception 'Telefone visível sem acesso (%)', denied; end if;
    begin
      perform public.start_wa_pair(org, '5593999990000');
      raise exception 'Vínculo permitido (%)', denied;
    exception when insufficient_privilege then null; end;
    begin
      perform public.reserve_judicial_search(org);
      raise exception 'Consulta permitida (%)', denied;
    exception when insufficient_privilege then null; end;
    begin
      perform public.record_court_alert(org, gen_random_uuid(), '00000011020268140001', today, 'Juntada');
      raise exception 'Registro permitido (%)', denied;
    exception when insufficient_privilege then null; end;
    begin
      perform public.register_case_check(org, gen_random_uuid(), 'Tribunal', 'Recurso', today, null, gen_random_uuid());
      raise exception 'Conferência permitida (%)', denied;
    exception when insufficient_privilege then null; end;
    begin
      perform public.create_djen_task(org, '81', gen_random_uuid(), gen_random_uuid(), 'Revisar', today, member, gen_random_uuid(), 0);
      raise exception 'Tarefa permitida (%)', denied;
    exception when insufficient_privilege then null; end;
    if denied <> 'seção' then
      begin
        perform public.disconnect_wa(org);
        raise exception 'Desvinculação permitida (%)', denied;
      exception when insufficient_privilege then null; end;
    end if;
  end loop;

  -- Mesmo sem a seção, permitir revogação somente pelo próprio titular com MFA concluído.
  perform public.disconnect_wa(org);
  perform set_config('request.jwt.claim.sub', manager::text, true);
  if public.wa_suffix(org) is distinct from '0002' then raise exception 'Vínculo de outro membro afetado'; end if;
  reset role;
  if exists(select from private.wa_contacts where user_id = member)
     or not exists(select from public.judicial_preferences where user_id = member
                   and not whatsapp_enabled and wa_consent_at is null)
  then raise exception 'Cancelamento incompleto'; end if;
end $$;
rollback;
