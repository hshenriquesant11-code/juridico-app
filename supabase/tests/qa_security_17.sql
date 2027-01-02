-- Banco isolado. Somente identidades e sessões sintéticas.
begin;
do $$
declare
  u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid();
  o uuid; other_org uuid; info jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
   select id,id::text||'@example.test',now(),'{}'::jsonb from unnest(array[u,v])id;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('neka.qa.aal','aal1',true);
  o:=public.create_organization('QA Segurança A');
  perform set_config('request.jwt.claim.sub',v::text,true);
  other_org:=public.create_organization('QA Segurança B');
  insert into private.internal_offices(organization_id,owner_id) values(o,u),(other_org,v);
  insert into auth.sessions (id,user_id,user_agent) values(second_id,u,'Windows teste-secreto');
  insert into auth.sessions (id,user_id,not_after) values(gen_random_uuid(),u,now()-interval '1 minute');
  insert into neka_guard.document_requests(organization_id,actor_id,session_id,document_id,purpose)
   select o,u,u,gen_random_uuid(),'nia' from generate_series(1,9);
  perform set_config('request.jwt.claim.sub',u::text,true);
  if has_table_privilege('authenticated','neka_guard.document_requests','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','neka_guard.document_requests','SELECT,INSERT,UPDATE,DELETE')
    then raise exception 'Histórico acessível diretamente';end if;
  set local role authenticated;
  info:=public.account_safety(o,false);
  if (info->>'recent')::int<>1 or (info->>'others')::int<>1 or info->>'sessions' is not null or
    info->>'requests' is not null or (info->>'burst')::boolean then raise exception 'Alerta ou privacidade incorretos';end if;
  info:=public.account_safety(o,true);
  if jsonb_array_length(info->'sessions')<>2 or info::text like '%teste-secreto%' or info::text like '%'||u::text||'%'
    or jsonb_array_length(info->'requests')<>9 then raise exception 'Dados indevidos ou incompletos';end if;
  begin
    perform public.account_safety(other_org,true);
    raise exception 'Escritório errado';
  exception when insufficient_privilege then null;end;
  perform set_config('neka.qa.session',v::text,true);
  if private.session_has_required_aal() then raise exception 'Sessão de terceiro';end if;
  perform set_config('neka.qa.session',u::text,true);
  reset role;
  insert into neka_guard.document_requests(organization_id,actor_id,session_id,document_id,purpose)
    values(o,u,u,gen_random_uuid(),'download');
  if (public.account_safety(o,false)->>'burst')::boolean is not true then raise exception 'Alerta ausente';end if;
  insert into auth.mfa_factors(user_id,status) values(u,'verified');
  if private.session_has_required_aal() then raise exception 'AAL1 após ativação';end if;
  perform set_config('neka.qa.aal','aal2',true);
  if private.session_has_required_aal() is not true then raise exception 'AAL2 bloqueado';end if;
  delete from auth.sessions where id=u;
  set local role authenticated;
  begin
    perform public.account_safety(o,true);
    raise exception 'Sessão encerrada ainda acessível';
  exception when sqlstate 'PT401' then null; end;
  if private.is_org_member(o) then raise exception 'Sessão encerrada ainda lê escritório';end if;
  perform set_config('neka.qa.session',second_id::text,true);
  if private.is_org_member(o) is not true then raise exception 'Outra sessão removida';end if;
end $$;
rollback;
