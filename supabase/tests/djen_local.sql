-- Local disposable database with NEKA migrations only. No network.
begin;
insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data)
select ('00000000-0000-4000-8000-00000000000'||i)::uuid,'qa'||i||'@example.test',now(),'{}'::jsonb
from generate_series(1,3) i;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('qa.a',public.create_organization('QA A')::text,true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('qa.b',public.create_organization('QA B')::text,true);
insert into public.billing_subscriptions(organization_id,provider,status,plan_code,current_period_start,current_period_end)
select current_setting(org)::uuid,'asaas','active','neka_monthly',now()-interval '1 day',now()+interval '1 day'
from unnest(array['qa.a','qa.b']) org;
insert into public.organization_members(organization_id,user_id,role)
values(current_setting('qa.a')::uuid,'00000000-0000-4000-8000-000000000003','collaborator');
with c as (insert into public.clients(organization_id,full_name) values(current_setting('qa.a')::uuid,'QA Client') returning *)
insert into public.cases(organization_id,client_id,benefit_type,protocol_reference)
select organization_id,id,'QA','00000011020268140001' from c;
set local role authenticated;
do $$
begin
 if exists(select 1 from public.cases) then raise exception 'case leaked'; end if;
 begin perform public.claim_djen(); raise exception 'claim permitted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin
 if exists(select 1 from public.cases) then raise exception 'unexpected default section'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 perform public.office_sections(current_setting('qa.a')::uuid,'00000000-0000-4000-8000-000000000003'::uuid,array['casos','intimacoes']);
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
 if (select count(*) from public.cases) <> 1 then raise exception 'fixture needs visible case'; end if;
 begin insert into public.djen_watches(organization_id,case_id,npu) select organization_id,id,'00000011020268140001' from public.cases;
 raise exception 'collaborator permitted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ begin
 begin insert into public.djen_watches(organization_id,case_id,npu) select organization_id,id,'00000011120268140001' from public.cases;
 raise exception 'invalid checksum permitted'; exception when check_violation then null; end;
end $$;
insert into public.djen_watches(organization_id,case_id,npu) select organization_id,id,'00000011020268140001' from public.cases;
reset role;
set local role service_role;
do $$ declare w record; begin
 select * into strict w from public.claim_djen();
 if exists(select 1 from public.claim_djen()) then raise exception 'double lease'; end if;
 if public.finish_djen(w.watch_id,gen_random_uuid(),w.end_day,'[]',0) then raise exception 'wrong token'; end if;
 if not public.finish_djen(w.watch_id,w.token,w.end_day,jsonb_build_array(jsonb_build_object(
 'source_id','1','available_on',w.end_day,'court','QA','canceled',false)),0) then raise exception 'import'; end if;
end $$;
reset role;
set local role authenticated;
update public.djen_notices set reviewed=true;
do $$ begin if (select count(*) from public.djen_notices where reviewed)<>1 then raise exception 'review';end if; end $$;
select set_config('qa.pair',public.start_wa_pair(current_setting('qa.a')::uuid,'5593999990000')::text,true);
reset role;
select public.finish_wa_pair(current_setting('qa.pair')::uuid,'5593999990000');
set local role authenticated;
insert into public.judicial_preferences(organization_id,user_id,email_enabled,whatsapp_enabled)
values(current_setting('qa.a')::uuid,auth.uid(),true,true)
on conflict(organization_id,user_id) do update set organization_id=excluded.organization_id,user_id=excluded.user_id,email_enabled=true,whatsapp_enabled=true;
insert into public.case_movements(organization_id,case_id,summary,movement_day) select organization_id,id,'Juntada',current_date from public.cases;
insert into public.djen_watches(organization_id,oab,uf) values(current_setting('qa.a')::uuid,'1234','PA');
reset role;
update public.djen_watches set due_at=now()+interval '1 hour' where npu is not null;
update private.djen_gate set available_at=now();
do $$ declare w record;begin
 select * into strict w from public.claim_djen();
 if w.bar_number is distinct from '1234' or w.bar_state is distinct from 'PA' then raise exception 'OAB';end if;
 perform public.finish_djen(w.watch_id,w.token,w.end_day,jsonb_build_array(
 jsonb_build_object('source_id','1','process_number','00000011020268140001','available_on',w.end_day,'court','QA','canceled',false),
 jsonb_build_object('source_id','2','process_number','00000011020268140001','available_on',w.end_day,'court','QA','canceled',false)),0);
 if (select count(*) from public.djen_notices)<>2 then raise exception 'duplicate by OAB';end if;
end $$;
set local role authenticated;
select public.create_djen_task(current_setting('qa.a')::uuid,'2',
 (select watch_id from public.djen_notices where source_id='2'),(select id from public.cases),
 'Conferir documento',(now() at time zone 'America/Sao_Paulo')::date+1,auth.uid(),gen_random_uuid(),0);
do $$ begin
 if not exists(select from public.tasks where title='Conferir documento' and case_id is not null and priority='high') then raise exception 'not scheduled';end if;
 begin
 perform public.create_djen_task(current_setting('qa.a')::uuid,'2',
 (select watch_id from public.djen_notices where source_id='2'),(select id from public.cases),
 'Duplicata',current_date,auth.uid(),gen_random_uuid(),0);
 raise exception 'duplicate accepted';
 exception when serialization_failure then null; end;
end $$;
update public.judicial_preferences set whatsapp_enabled=false;
reset role;
set local role service_role;
do $$ declare a record; b record;begin
 select * into strict a from public.claim_judicial_alert(array['email','whatsapp']);
 select * into strict b from public.claim_judicial_alert(array['email','whatsapp']);
 if a.medium<>'email' or b.medium<>'email' or a.topic=b.topic then raise exception 'wrong alert';end if;
 if exists(select from public.claim_judicial_alert(array['email','whatsapp'])) then raise exception 'unexpected delivery';end if;
 perform public.close_judicial_alert(a.alert_id,'accepted');
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select from public.judicial_preferences) or exists(select from public.case_movements) then raise exception 'tenant leak';end if;
 begin
 perform public.create_djen_task(current_setting('qa.a')::uuid,'2',gen_random_uuid(),gen_random_uuid(),'Vazamento',current_date,auth.uid(),gen_random_uuid(),0);
 raise exception 'cross tenant scheduling';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.djen_watches set enabled=false where oab is not null;
update public.djen_watches set due_at=now() where npu is not null;
update private.djen_gate set available_at=now();

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
 if exists(select id from public.djen_watches) or exists(select 1 from public.djen_notices) then raise exception 'tenant leak';end if;
end $$;
reset role;
update private.djen_gate set available_at=now();
update public.djen_watches set due_at=now();
do $$ declare w record;begin
 select * into strict w from public.claim_djen();
 perform public.finish_djen(w.watch_id,w.token,w.end_day,jsonb_build_array(jsonb_build_object(
 'source_id','1','available_on',w.end_day,'court','QA','canceled',false)),0);
 if (select count(*) from public.djen_notices where reviewed)<>1 then raise exception 'duplicate'; end if;
 update private.djen_gate set available_at=now();
 update public.djen_watches set due_at=now();
 select * into strict w from public.claim_djen();
 perform public.finish_djen(w.watch_id,w.token,w.end_day,null,900);
 if not exists (select id from public.djen_watches where failed and through_day=w.end_day)
    or not exists (select 1 from private.djen_gate where available_at>=now()+interval '900 seconds')
 then raise exception 'failure lost cursor or cooldown'; end if;
 update private.djen_gate set available_at=now();
 update public.djen_watches set due_at=now();
 select * into strict w from public.claim_djen();
 update public.djen_watches set enabled=false;
 if public.finish_djen(w.watch_id,w.token,w.end_day,'[]',0) then raise exception 'paused lease'; end if;
 update public.djen_watches set enabled=true;
 update private.djen_gate set available_at=now();
 update public.billing_subscriptions set current_period_end=now();
 if exists(select 1 from public.claim_djen()) then raise exception 'expired'; end if;
end $$;
rollback;
