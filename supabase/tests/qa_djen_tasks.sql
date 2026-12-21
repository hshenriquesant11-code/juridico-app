-- Synthetic data in the disposable CI database. Do not use live accounts.
begin;
do $$
declare
  owner_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  member_id uuid:=gen_random_uuid();
  org uuid; other_org uuid; client_id uuid; cid uuid; duplicate_case uuid;
  process_watch uuid; bar_watch uuid;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select u,u::text||'@example.test',now(),'{}'::jsonb from unnest(array[owner_id,other_id,member_id]) u;
  perform set_config('request.jwt.claim.sub',other_id::text,true);
  other_org:=public.create_organization('QA outra equipe');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  org:=public.create_organization('QA origem');
  insert into public.billing_subscriptions(organization_id,provider,status,plan_code,current_period_start,current_period_end)
    select o,'asaas','active','neka_monthly',now()-interval '1 day',now()+interval '1 day' from unnest(array[org,other_org]) o;
  insert into public.organization_members(organization_id,user_id,role) values(org,member_id,'lawyer');
  insert into public.clients(organization_id,full_name) values(org,'QA Cliente') returning id into client_id;
  insert into public.cases(organization_id,client_id,benefit_type,protocol_reference)
    values(org,client_id,'QA principal','0000001-10.2026.8.14.0001') returning id into cid;
  insert into public.cases(organization_id,client_id,benefit_type,protocol_reference)
    values(org,client_id,'QA outro','00000011020268140001') returning id into duplicate_case;
  insert into public.djen_watches(organization_id,case_id,npu)
    values(org,cid,'00000011020268140001') returning id into process_watch;
  insert into public.djen_watches(organization_id,oab,uf)
    values(org,'123','PA') returning id into bar_watch;
  insert into public.djen_notices(organization_id,watch_id,source_id,process_number,available_on,court,canceled,reviewed)
    values(org,process_watch,'81','00000011020268140001',current_date,'QA',false,true),
          (org,bar_watch,'82','00000011020268140001',current_date,'QA',false,false),
          (org,bar_watch,'83','00000029220268140001',current_date,'QA',false,false),
          (org,bar_watch,'84','00000011020268140001',current_date,'QA',true,false);
  perform set_config('qa.org',org::text,true);
  perform set_config('qa.owner',owner_id::text,true);
  perform set_config('qa.member',member_id::text,true);
  perform set_config('qa.other',other_id::text,true);
  perform set_config('qa.case',cid::text,true);
  perform set_config('qa.duplicate',duplicate_case::text,true);
  perform set_config('qa.process',process_watch::text,true);
  perform set_config('qa.bar',bar_watch::text,true);
  perform set_config('qa.client',client_id::text,true);
end $$;
set local role authenticated;
do $$
declare
  org uuid:=current_setting('qa.org')::uuid;
  cid uuid:=current_setting('qa.case')::uuid;
  other_case uuid:=current_setting('qa.duplicate')::uuid;
  pw uuid:=current_setting('qa.process')::uuid;
  bw uuid:=current_setting('qa.bar')::uuid;
  member uuid:=current_setting('qa.member')::uuid;
  req uuid:=gen_random_uuid();
  first_id uuid; second_id uuid;
begin
  begin perform public.schedule_djen_task(org,'81','Legada',current_date); raise exception 'legacy allowed';
    exception when insufficient_privilege then null;end;
  begin perform public.create_djen_task(org,'81',pw,other_case,'Caso incorreto',current_date,auth.uid(),req,0); raise exception 'wrong watch case';
    exception when invalid_parameter_value then null;end;
  begin perform public.create_djen_task(org,'81',bw,cid,'Origem errada',current_date,auth.uid(),req,0); raise exception 'wrong watch';
    exception when invalid_parameter_value then null;end;
  begin perform public.create_djen_task(org,'81',pw,cid,'Sem data',null,auth.uid(),req,0); raise exception 'missing date';
    exception when invalid_parameter_value then null;end;
  begin perform public.create_djen_task(org,'81',pw,cid,'Outra pessoa',current_date,member,req,0); raise exception 'wrong actor';
    exception when insufficient_privilege then null;end;
  first_id:=public.create_djen_task(org,'81',pw,cid,'Conferir',current_date,auth.uid(),req,0);
  if public.create_djen_task(org,'81',pw,cid,'Conferir',current_date,auth.uid(),req,0)<>first_id then raise exception 'replay'; end if;
  begin perform public.create_djen_task(org,'81',pw,cid,'Alterada',current_date,auth.uid(),req,0); raise exception 'different payload';
    exception when invalid_parameter_value then null; end;
  begin perform public.create_djen_task(org,'81',pw,cid,'Conferir',current_date,auth.uid(),gen_random_uuid(),0); raise exception 'stale duplicate';
    exception when serialization_failure then null; end;
  second_id:=public.create_djen_task(org,'81',pw,cid,'Rever',current_date+1,auth.uid(),gen_random_uuid(),1);
  if second_id=first_id or (select count(*) from public.tasks)<>2 then raise exception 'additional task'; end if;
  if (select count(*) from public.djen_task_links where responsible_id=auth.uid() and source_id='81')<>2 then raise exception 'missing links'; end if;
  if not exists(select from public.tasks where id=first_id and client_id=current_setting('qa.client')::uuid and case_id=cid and description is null and due_date=current_date) then raise exception 'details'; end if;
  begin perform public.create_djen_task(org,'82',bw,null,'Sem escolha',current_date,auth.uid(),gen_random_uuid(),0); raise exception 'OAB missing selection';
    exception when invalid_parameter_value then null; end;
  begin perform public.create_djen_task(org,'83',bw,cid,'CNJ errado',current_date,auth.uid(),gen_random_uuid(),0); raise exception 'OAB incompatible';
    exception when invalid_parameter_value then null; end;
  begin perform public.create_djen_task(org,'84',bw,cid,'Cancelada',current_date,auth.uid(),gen_random_uuid(),0); raise exception 'canceled';
    exception when invalid_parameter_value then null; end;
  perform public.create_djen_task(org,'82',bw,other_case,'Ler',current_date,auth.uid(),gen_random_uuid(),0);
  update public.tasks set status='completed' where id in (first_id,second_id) or case_id=other_case;
  if (select count(*) from public.djen_notices where reviewed)<>1 or not exists(select from public.djen_notices where source_id='81' and reviewed)
    then raise exception 'review changed'; end if;
  begin delete from public.djen_task_links where task_id=first_id; raise exception 'direct mutation permitted';
    exception when insufficient_privilege then null; end;
  perform public.office_sections(org, member, array['tarefas']);
  perform set_config('request.jwt.claim.sub',member::text,true);
  if exists(select task_id from public.djen_task_links) then raise exception 'task-only role'; end if;
  begin perform public.create_djen_task(org,'81',pw,cid,'Sem direito',current_date,auth.uid(),gen_random_uuid(),2);
    raise exception 'missing section'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
  perform public.office_sections(org, member, array['intimacoes','tarefas','casos']);
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin perform public.create_djen_task(org,'81',pw,cid,'Sem cliente',current_date,auth.uid(),gen_random_uuid(),2);
    raise exception 'missing clients'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
  if exists(select task_id from public.djen_task_links) then raise exception 'cross-tenant link'; end if;
  begin perform public.create_djen_task(org,'81',pw,cid,'Conferir',current_date,auth.uid(),req,0);
    raise exception 'cross-tenant replay'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
  org uuid:=current_setting('qa.org')::uuid;
  uid uuid:=current_setting('qa.owner')::uuid;
  cid uuid:=current_setting('qa.case')::uuid;
  tomorrow date:=(now() at time zone 'America/Sao_Paulo')::date+1;
  manual_id uuid;
  delivery record;
begin
  perform set_config('request.jwt.claim.sub',uid::text,true);
  update public.tasks set status='pending',due_date=tomorrow where organization_id=org and case_id=cid;
  insert into public.judicial_preferences(organization_id,user_id,email_enabled,notify_notices)
    values(org,uid,true,false);
  if public.prepare_personal_deadlines()<>2 then raise exception 'both linked deadlines expected'; end if;
  if (select count(*) from private.judicial_outbox where organization_id=org and state='pending'
      and category='deadline' and channel='email')<>2 then raise exception 'missing queued reminders'; end if;

  -- Cancellation after enqueue must also block the second task, even though
  -- only the first task is referenced by djen_notices.task_id.
  update public.djen_notices set canceled=true where organization_id=org and source_id='81';
  if exists(select from public.claim_judicial_alert(array['email'])) then raise exception 'canceled deadline claimed'; end if;
  insert into public.judicial_preferences(organization_id,user_id,notify_notices)
    values(org,current_setting('qa.member')::uuid,false);
  if public.prepare_personal_deadlines()<>0 then raise exception 'canceled deadline queued'; end if;
  if (select count(*) from public.tasks where organization_id=org and case_id=cid and status='pending')<>2
    then raise exception 'cancellation modified tasks'; end if;

  -- A manual deadline in the very same case remains eligible for both members.
  insert into public.tasks(organization_id,case_id,title,due_date,priority)
    values(org,cid,'QA manual',tomorrow,'high') returning id into manual_id;
  if public.prepare_personal_deadlines()<>2 then raise exception 'missing manual deadlines'; end if;
  select * into strict delivery from public.claim_judicial_alert(array['email']);
  if not exists(select from private.judicial_outbox where id=delivery.alert_id and item=manual_id::text||'/'||tomorrow::text)
    or public.alert_destination(delivery.alert_id,uid,'email') is null then raise exception 'manual delivery'; end if;

  -- A cancellation can also arrive between the worker's claim and its final
  -- address lookup. Both linked tasks must then fail the lookup.
  update public.djen_notices set canceled=false where organization_id=org and source_id='81';
  for i in 1..2 loop
    select * into strict delivery from public.claim_judicial_alert(array['email']);
    if public.alert_destination(delivery.alert_id,uid,'email') is null then raise exception 'active delivery'; end if;
  end loop;
  update public.djen_notices set canceled=true where organization_id=org and source_id='81';
  if exists(select from private.judicial_outbox where organization_id=org and state='sending'
      and item<>manual_id::text||'/'||tomorrow::text and public.alert_destination(id,uid,'email') is not null)
    then raise exception 'canceled deadline destination'; end if;
end $$;
rollback;
