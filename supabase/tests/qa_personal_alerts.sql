-- Homologação isolada ou banco descartável, com migrações. Sempre reverter.
begin;
set local statement_timeout = '10s';
do $$
declare
  uid1 uuid := gen_random_uuid();
  uid2 uuid := gen_random_uuid();
  uid3 uuid := gen_random_uuid();
  org uuid;
  org2 uuid;
  client uuid;
  cid uuid;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select u, u::text||'@example.test',now(),'{}'::jsonb from unnest(array[uid1,uid2,uid3]) u;
  perform set_config('request.jwt.claim.sub',uid1::text,true);
  org:= public.create_organization('NEKA QA nacional A');
  perform set_config('request.jwt.claim.sub',uid2::text,true);
  org2:= public.create_organization('NEKA QA nacional B');
  insert into public.billing_subscriptions(organization_id,provider,status,plan_code,current_period_start,current_period_end)
    select o,'asaas','active','neka_monthly',now()-interval '1 day',now()+interval '1 day' from unnest(array[org,org2]) o;
  insert into public.organization_members(organization_id,user_id,role) values(org,uid3,'collaborator');
  perform set_config('request.jwt.claim.sub',uid1::text,true);
  insert into public.clients(organization_id,full_name) values(org,'QA nacional') returning id into client;
  insert into public.cases(organization_id,client_id,benefit_type,protocol_reference)
    values(org,client,'QA','0000001-10.2026.8.14.0001') returning id into cid;
  perform set_config('qa.org',org::text,true);
  perform set_config('qa.case',cid::text,true);
  perform set_config('qa.other',uid2::text,true);
  perform set_config('qa.member',uid3::text,true);
  perform set_config('qa.owner',uid1::text,true);
end $$;
set local role authenticated;
do $$
declare org uuid:=current_setting('qa.org')::uuid; code uuid;
begin
 begin
  insert into public.judicial_preferences(organization_id,whatsapp_enabled) values(org,true);
  raise exception 'allowed unverified';
 exception when others then if sqlerrm<>'verify WhatsApp first' then raise;end if;end;
 code:=public.start_wa_pair(org,'5593999990000');
 perform set_config('qa.wa',code::text,true);
 begin
 perform public.finish_wa_pair(code,'5593999990000');raise exception 'self confirm';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ declare code uuid:=current_setting('qa.wa')::uuid;
begin
 if public.finish_wa_pair(code,'5593999990001') then raise exception 'wrong user';end if;
 if not public.finish_wa_pair(code,'5593999990000') then raise exception 'not bound';end if;
 if public.finish_wa_pair(code,'5593999990000') then raise exception 'replay';end if;
end $$;
set local role authenticated;
do $$
declare org uuid:=current_setting('qa.org')::uuid; cid uuid:=current_setting('qa.case')::uuid;
 today date:=(now() at time zone 'America/Sao_Paulo')::date; req uuid:=gen_random_uuid();
begin
 insert into public.judicial_preferences(organization_id,case_ids,follow_all,notify_movements,email_enabled,whatsapp_enabled)
 values(org,array[cid],false,true,true,true);
 begin update public.judicial_preferences set case_ids=array[gen_random_uuid()];raise exception 'invalid scope permitted';
 exception when others then if sqlerrm<>'invalid selection' then raise; end if;end;
 if not public.register_case_check(org,cid,'Meu INSS','Exigência',today,today+1,req) then raise exception 'check lost';end if;
 if public.register_case_check(org,cid,'Meu INSS','Exigência',today,today+1,req) then raise exception 'duplicate';end if;
 perform public.register_case_check(org,cid,'SEEU','Decisão',today,null,gen_random_uuid());
 perform public.register_case_check(org,cid,'Penal','Audiência',today,null,gen_random_uuid());
 perform public.register_case_check(org,cid,'Domicílio Judicial','Comunicação conferida',today,null,gen_random_uuid());
 begin perform public.register_case_check(org,cid,'Penal','Deferimento',today,null,gen_random_uuid());
 raise exception 'mismatch allowed';exception when others then if sqlerrm<>'invalid check' then raise;end if; end;
 if (select count(*) from public.personal_judicial_alerts)<>4 then raise exception 'movement alerts';end if;
 if (select count(*) from public.tasks where case_id=cid)<>1 then raise exception 'task count';end if;
 update public.judicial_preferences set whatsapp_enabled=false;
 perform set_config('request.jwt.claim.sub',current_setting('qa.member'),true);
 if public.wa_suffix(org) is not null then raise exception 'shared phone';end if;
 if exists(select from public.personal_judicial_alerts) then raise exception 'shared alert';end if;
 begin perform public.register_case_check(org,cid,'SEEU','Decisão',today,null,gen_random_uuid());raise exception 'collaborator';exception when insufficient_privilege then null;end;
 begin
  insert into public.judicial_preferences(organization_id,notify_movements) values(org,true);
  raise exception 'unexpected default section';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
 perform public.office_sections(org,current_setting('qa.member')::uuid,array['intimacoes','tarefas']);
 perform set_config('request.jwt.claim.sub',current_setting('qa.member'),true);
 if exists(select from public.personal_judicial_alerts) then raise exception 'another member alerts visible';end if;
 insert into public.judicial_preferences(organization_id,notify_movements) values(org,true);
 perform set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
 if exists(select from public.personal_judicial_alerts) then raise exception 'tenant';end if;
end $$;
reset role;
do $$
declare org uuid:=current_setting('qa.org')::uuid;cid uuid:=current_setting('qa.case')::uuid;
 w uuid; tok uuid:=gen_random_uuid(); today date:=(now() at time zone 'America/Sao_Paulo')::date; actions jsonb;
begin
 if exists(select from private.judicial_outbox where organization_id=org and channel='whatsapp' and state='pending') then raise exception 'opt-out';end if;
 insert into public.djen_watches(organization_id,npu,case_id,lease,due_at)
 values(org,'00000011020268140001',cid,tok,now()+interval '2 minutes') returning id into w;
 actions:=jsonb_build_array(jsonb_build_object('source_id','100','kind','Distribuição','available_on',today,'canceled',false));
 if not public.finish_public_batch(w,tok,today,'[]',0,actions) then raise exception 'finish';end if;
 update public.djen_watches set lease=tok where id=w;
 perform public.finish_public_batch(w,tok,today,'[]',0,actions);
 if (select count(*) from public.case_movements where organization_id=org and provider='djen')<>1 then raise exception 'retry produced duplicate';end if;
 insert into public.djen_notices(organization_id,watch_id,source_id,process_number,available_on,court,canceled)
 values(org,w,'111','00000011020268140001',today,'TJPA',false),(org,w,'112','00000029220268140001',today,'TJPA',false);
 if (select count(*) from public.personal_judicial_alerts where organization_id=org and category='notice' and user_id=current_setting('qa.owner')::uuid)<>1 then raise exception 'scope';end if;
 if (select count(*) from public.personal_judicial_alerts where organization_id=org and category='notice' and user_id=current_setting('qa.member')::uuid)<>2 then raise exception 'all';end if;
 if exists(select from public.judicial_preferences where organization_id<>org) then raise exception 'use isolated environment';end if;
 perform public.prepare_personal_deadlines();perform public.prepare_personal_deadlines();
 if (select count(*) from public.personal_judicial_alerts where organization_id=org and category='deadline')<>2 then raise exception 'reminders';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
end $$;
set local role authenticated;
update public.personal_judicial_alerts set seen=true;
do $$ begin
 if (select count(*) from public.djen_notices where reviewed=false)<>2 then raise exception 'read state shared';end if;
end $$;
reset role;
do $$
declare a record;org uuid:=current_setting('qa.org')::uuid;uid uuid:=current_setting('qa.owner')::uuid;
begin
 if exists(select from private.judicial_outbox where organization_id<>org) then raise exception 'isolated lab only';end if;
 select * into strict a from public.claim_judicial_alert(array['email']);
 if public.alert_destination(a.alert_id,a.account_id,a.medium) is distinct from uid::text||'@example.test' then raise exception 'email unavailable';end if;
 if public.alert_destination(a.alert_id,gen_random_uuid(),a.medium) is not null then raise exception 'wrong email';end if;
 perform public.close_judicial_alert(a.alert_id,'skipped');
 if public.alert_destination(a.alert_id,a.account_id,a.medium) is not null then raise exception 'closed alert';end if;
 update public.judicial_preferences set whatsapp_enabled=true where user_id=uid;
 perform public.register_case_check(org,current_setting('qa.case')::uuid,'Tribunal','Recurso',(now() at time zone 'America/Sao_Paulo')::date,null,gen_random_uuid());
 select * into strict a from public.claim_judicial_alert(array['whatsapp']);
 if public.alert_destination(a.alert_id,a.account_id,a.medium) is distinct from '5593999990000' then raise exception 'whatsapp unavailable';end if;
 perform public.stop_wa('5593999990000');
 if public.alert_destination(a.alert_id,a.account_id,a.medium) is not null or public.wa_suffix(org) is not null then raise exception 'stop failed';end if;
end $$;
set local role authenticated;
select category,count(*) as total from public.personal_judicial_alerts group by category order by category;
rollback;
