-- Somente no laboratório em memória de scripts/qa-team-mfa.mjs.
-- Metadados de teste, sem bytes de arquivos nem chamadas ao serviço Storage.
begin;
do $$
declare
  u uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  w uuid := gen_random_uuid(); a uuid; b uuid;
begin
  insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
    select id, id::text || '@example.test', now(), '{}'::jsonb
      from unnest(array[u,v,w]) id;
  perform set_config('request.jwt.claim.sub', u::text, true);
  a := public.create_organization('Documentos A');
  perform set_config('request.jwt.claim.sub', v::text, true);
  b := public.create_organization('Documentos B');
  insert into private.internal_offices(organization_id, owner_id) values(a,u), (b,v);
  insert into public.organization_members(organization_id, user_id, role)
    values (a,w,'admin');
  perform set_config('qa.owners', array[u,v]::text, true);
  perform set_config('qa.offices', array[a,b]::text, true);
  perform set_config('qa.member', w::text, true);
end $$;

set local role authenticated;
do $$
declare
  owners uuid[] := current_setting('qa.owners')::uuid[];
  offices uuid[] := current_setting('qa.offices')::uuid[];
  member_id uuid := current_setting('qa.member')::uuid;
  cid uuid;
  ca uuid;
  cb uuid;
  rev uuid;
  data constant jsonb := '{"note":"Anotação sintética","quotes":[],"questions":[],"savedAt":"2026-12-27T12:10:00Z"}';
begin
  if has_table_privilege('anon','public.nia_case_memory','select') then raise exception 'anon'; end if;
  perform set_config('request.jwt.claim.sub',owners[1]::text,true);
  cid := public.save_client_profile(offices[1], null, '{"full_name":"Cliente de teste"}');
  insert into public.cases(organization_id,client_id,benefit_type) values(offices[1],cid,'Caso A') returning id into ca;
  insert into public.cases(organization_id,client_id,benefit_type) values(offices[1],cid,'Caso B') returning id into cb;

  insert into public.nia_case_memory(organization_id,user_id,case_id,payload)
    values(offices[1],owners[1],ca,data) returning revision into rev;
  if not exists(select from public.nia_case_memory where case_id=ca and payload=data) or
    exists(select from public.nia_case_memory where case_id=cb) then raise exception 'leitura por caso'; end if;
  update public.nia_case_memory set revision=gen_random_uuid(),payload=data where revision=rev;
  if not found then raise exception 'atualização'; end if;
  delete from public.nia_case_memory where revision=rev;
  if found then raise exception 'versão antiga'; end if;
  begin
    update public.nia_case_memory set payload=data||jsonb_build_object('note',repeat('x',2001));
    raise exception 'limite';
  exception when check_violation then null; end;
  begin
    insert into public.nia_case_memory(organization_id,user_id,case_id,payload)
      values(offices[1],member_id,cb,data);
    raise exception 'outro autor';
  exception when insufficient_privilege then null; end;
  foreach cid in array array[member_id,owners[2]] loop
    perform set_config('request.jwt.claim.sub',cid::text,true);
    if exists(select from public.nia_case_memory) then raise exception 'isolamento'; end if;
    delete from public.nia_case_memory;
    if found then raise exception 'exclusão indevida'; end if;
    update public.nia_case_memory set payload=data;
    if found then raise exception 'edição indevida'; end if;
  end loop;
  begin
    insert into public.nia_case_memory(organization_id,user_id,case_id,payload)
      values(offices[2],owners[2],ca,data);
    raise exception 'outro escritório';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owners[1]::text,true);
  delete from public.nia_case_memory where case_id=ca;
  if not found then raise exception 'exclusão pelo autor'; end if;
end $$;
rollback;
