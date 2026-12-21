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
declare
  org uuid:=current_setting('qa.org')::uuid;
  cid uuid:=current_setting('qa.case')::uuid;
  n text:='00000011020268140001';
  d date:=(now() at time zone 'America/Sao_Paulo')::date-1;
begin
  if public.record_court_alert(org,cid,n,d,'Juntada') is not true then raise exception 'missing'; end if;
  if public.record_court_alert(org,cid,n,d,'Juntada') is not false then raise exception 'duplicate'; end if;
  if (select count(*) from public.case_movements where organization_id=org)<>1 then raise exception 'count'; end if;
  begin perform public.record_court_alert(org,cid,n,d,'texto não permitido');raise exception 'content';
    exception when others then if sqlerrm<>'invalid alert' then raise;end if;end;
  begin perform public.record_court_alert(org,cid,n,d+5,'Remessa');raise exception 'future';
    exception when others then if sqlerrm<>'invalid alert' then raise;end if;end;
  begin perform public.record_court_alert(org,gen_random_uuid(),n,d,'Despacho');raise exception 'case';
    exception when others then if sqlerrm<>'check case link' then raise;end if;end;
  begin perform public.record_court_alert(org,cid,'00000011120268140001',d,'Despacho');raise exception 'checksum';
    exception when others then if sqlerrm<>'invalid number' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',current_setting('qa.member'),true);
  begin perform public.record_court_alert(org,cid,n,d,'Despacho');raise exception 'collaborator';
    exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
  if exists(select 1 from public.case_movements where organization_id=org) then raise exception 'read cross tenant';end if;
  begin perform public.record_court_alert(org,cid,n,d,'Despacho');raise exception 'write cross tenant';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Cron must not see these rows. Enqueue only a synthetic watch inside this transaction.
do $$
declare
  org uuid:=current_setting('qa.org')::uuid;
  cid uuid:=current_setting('qa.case')::uuid;
  w uuid; tok uuid;
  today date:=(now() at time zone 'America/Sao_Paulo')::date;
  rows jsonb;
begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
  tok:=gen_random_uuid();
  insert into public.djen_watches(organization_id,uf,oab,lease,due_at)
    values(org,'PA','987654321',tok,now()+interval '1 minute') returning id into w;
  select jsonb_agg(jsonb_build_object('source_id',i::text,'court',court,'available_on',today,
    'process_number','00000011020268140001','canceled',false)) into rows
    from unnest(array['TJPA','TJBA','TJDFT','TJSP','TJRS','TRF1','TRT8','STJ']) with ordinality as sample(court,i);
  if not public.finish_djen(w,tok,today,rows,0) then raise exception 'batch';end if;
  tok:=gen_random_uuid();
  insert into public.djen_watches(organization_id,case_id,npu,lease,due_at)
    values(org,cid,'00000011020268140001',tok,now()+interval '1 minute') returning id into w;
  if not public.finish_djen(w,tok,today,rows,0) then raise exception 'retry';end if;
  if (select count(distinct court) from public.djen_notices where organization_id=org)<>8
    or (select count(*) from public.djen_notices where organization_id=org)<>8 then raise exception 'eight expected';end if;
  perform public.create_djen_task(org,'1',
    (select watch_id from public.djen_notices where organization_id=org and source_id='1'),
    cid,'QA nacional',today+1,auth.uid(),gen_random_uuid(),0);
  update public.djen_notices set reviewed=true where organization_id=org and source_id='1';
  tok:=gen_random_uuid();
  update public.djen_watches set lease=tok,due_at=now()+interval '1 minute' where id=w;
  if not public.finish_djen(w,tok,today,jsonb_set(rows,'{0,canceled}','true'),0) then raise exception 'cancel';end if;
  if not exists(select from public.djen_notices n join public.tasks t on t.id=n.task_id and t.organization_id=n.organization_id
    where n.organization_id=org and n.source_id='1' and n.canceled and not n.reviewed and t.case_id=cid) then raise exception 'recheck';end if;
  update public.cases set protocol_reference=null where id=cid;
  if not public.record_court_alert(org,cid,'00000011020268140001',today,'Decisão') then raise exception 'watch';end if;
  update public.billing_subscriptions set current_period_end=now() where organization_id=org;
  begin perform public.record_court_alert(org,cid,'00000011020268140001',today,'Recurso'); raise exception 'expired';
    exception when insufficient_privilege then null;end;
end $$;
select 'ok' as qa, count(*) as notices, count(distinct court) as courts, count(*) filter(where canceled) as canceled,
 (select count(*) from public.case_movements where organization_id=current_setting('qa.org')::uuid) as movements
from public.djen_notices where organization_id=current_setting('qa.org')::uuid;
rollback;
