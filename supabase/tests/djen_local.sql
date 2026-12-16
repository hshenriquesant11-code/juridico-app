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
insert into public.cases(organization_id,client_id,benefit_type)
select organization_id,id,'QA' from c;
set local role authenticated;
do $$
begin
 if exists(select 1 from public.cases) then raise exception 'case leaked'; end if;
 begin perform public.claim_djen(); raise exception 'claim permitted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin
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
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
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
