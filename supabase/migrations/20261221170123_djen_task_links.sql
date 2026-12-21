-- One notice can have multiple deliberate tasks. The existing task_id column
-- continues to point at the first one for compatibility with existing readers.
create table public.djen_task_links (
  organization_id uuid not null,
  source_id text not null,
  task_id uuid primary key,
  request_id uuid not null,
  responsible_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, request_id),
  foreign key (organization_id, source_id)
    references public.djen_notices(organization_id, source_id) on delete cascade,
  foreign key (task_id, organization_id)
    references public.tasks(id, organization_id) on delete cascade
);
create index djen_task_links_notice on public.djen_task_links(organization_id, source_id);
alter table public.djen_task_links enable row level security;
revoke all on public.djen_task_links from public, anon, authenticated;
grant select(organization_id, source_id, task_id, responsible_id, created_at)
  on public.djen_task_links to authenticated;
create policy read_djen_task_links on public.djen_task_links for select to authenticated
  using (private.has_active_subscription(organization_id)
    and private.section_ok(organization_id,'intimacoes')
    and private.section_ok(organization_id,'tarefas'));

-- Preserve existing links. A creator is not necessarily a designated assignee.
insert into public.djen_task_links(organization_id, source_id, task_id, request_id, created_at)
select n.organization_id, n.source_id, n.task_id, gen_random_uuid(), t.created_at
from public.djen_notices n
join public.tasks t on t.organization_id=n.organization_id and t.id=n.task_id;

-- The legacy RPC has no watch, case or request confirmation. Preserve the
-- definition for rollback, but do not leave a second way around the checks.
revoke execute on function public.schedule_djen_task(uuid, text, text, date)
  from public, anon, authenticated;

create function public.create_djen_task(
  p_org uuid, p_source text, p_watch uuid, p_case uuid, p_title text, p_date date,
  p_responsible uuid, p_request uuid, p_expected_count integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  notice public.djen_notices;
  watch public.djen_watches;
  candidate public.cases;
  previous public.djen_task_links;
  task uuid;
  reference text;
begin
  if auth.uid() is null or p_responsible is distinct from auth.uid()
    or not coalesce(
      private.has_active_subscription(p_org)
      and private.has_org_role(p_org,array['owner','admin','lawyer']::public.organization_role[])
      and private.section_ok(p_org,'intimacoes') and private.section_ok(p_org,'tarefas')
      and private.section_ok(p_org,'casos') and private.section_ok(p_org,'clientes'),false)
  then raise insufficient_privilege; end if;
  if p_request is null or p_date is null or not isfinite(p_date)
    or p_expected_count is null or p_expected_count<0
    or p_title is null or char_length(btrim(p_title)) not between 3 and 160
  then raise invalid_parameter_value; end if;

  -- Serialize all submissions for this publication, including concurrent tabs.
  select * into notice from public.djen_notices
    where organization_id=p_org and source_id=p_source and watch_id=p_watch for update;
  if not found or notice.canceled then raise invalid_parameter_value; end if;
  select * into previous from public.djen_task_links
    where organization_id=p_org and request_id=p_request;
  if found then
    if previous.source_id<>p_source or previous.responsible_id is distinct from auth.uid()
      or not exists(select from public.tasks where organization_id=p_org and id=previous.task_id
        and title=btrim(p_title) and due_date=p_date and case_id=p_case)
    then raise invalid_parameter_value; end if;
    return previous.task_id;
  end if;
  if (select count(*) from public.djen_task_links
      where organization_id=p_org and source_id=p_source) <> p_expected_count
  then raise exception 'Reabra a publicação antes de criar outra tarefa' using errcode='40001'; end if;

  select * into strict watch from public.djen_watches
    where organization_id=p_org and id=notice.watch_id for share;
  select * into candidate from public.cases where organization_id=p_org and id=p_case for share;
  if not found or candidate.status<>'active' or candidate.stage='archived'
  then raise invalid_parameter_value; end if;
  if btrim(candidate.protocol_reference) ~ '^([0-9]{20}|[0-9]{7}-[0-9]{2}[.][0-9]{4}[.][0-9][.][0-9]{2}[.][0-9]{4})$'
  then reference:=translate(btrim(candidate.protocol_reference),'.-',''); end if;

  -- A process watch is bound to that exact case. A bar registration has no
  -- such link, so require the manually selected case to match the publication.
  if (watch.npu is not null and (watch.npu<>notice.process_number
       or watch.case_id is distinct from p_case or (reference is not null and reference<>watch.npu)))
    or (watch.npu is null and (watch.oab is null or reference is distinct from notice.process_number))
    or 98 - mod((left(notice.process_number,7)||substr(notice.process_number,10)||'00')::numeric,97)
      <> substr(notice.process_number,8,2)::int
  then raise invalid_parameter_value; end if;

  insert into public.tasks(organization_id,title,due_date,priority,case_id,client_id)
    values(p_org,btrim(p_title),p_date,'high',candidate.id,candidate.client_id)
    returning id into task;
  insert into public.djen_task_links(organization_id,source_id,task_id,request_id,responsible_id)
    values(p_org,p_source,task,p_request,auth.uid());
  update public.djen_notices set task_id=task
    where organization_id=p_org and source_id=p_source and task_id is null;
  return task;
end $$;
revoke all on function public.create_djen_task(uuid,text,uuid,uuid,text,date,uuid,uuid,integer)
  from public, anon, authenticated;
grant execute on function public.create_djen_task(uuid,text,uuid,uuid,text,date,uuid,uuid,integer)
  to authenticated;

-- Recheck the notice for every linked task, including backfilled legacy links.
-- Manual case tasks have no link. Do not change tasks when a notice is canceled.
create or replace function public.prepare_personal_deadlines() returns integer language plpgsql security definer set search_path='' as $$
declare total int;
begin
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select t.organization_id,p.user_id,t.case_id,'deadline',t.id::text||'/'||t.due_date::text
 from public.tasks t join public.judicial_preferences p using(organization_id)
 left join public.djen_task_links l on l.organization_id=t.organization_id and l.task_id=t.id
 left join public.djen_notices n on n.organization_id=l.organization_id and n.source_id=l.source_id
 where private.allowed_sections(t.organization_id,p.user_id) @> array['intimacoes','tarefas'] and p.notify_deadlines and (p.follow_all or t.case_id=any(p.case_ids))
 and (t.case_id is not null or l.task_id is not null) and not coalesce(n.canceled,false)
 and t.status in ('pending','in_progress') and t.due_date=(now() at time zone 'America/Sao_Paulo')::date+1
 and ((private.is_internal(t.organization_id) or private.trial_active(t.organization_id)) or exists(select from public.billing_subscriptions b where b.organization_id=t.organization_id
  and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
  and b.current_period_start<=now() and b.current_period_end>now()))
 on conflict do nothing;
 get diagnostics total=row_count;
 return total;
end $$;
create or replace function public.claim_judicial_alert(p_channels text[])
returns table(alert_id uuid,account_id uuid,medium text,topic text)
language plpgsql security definer set search_path='' as $$
declare today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
 perform public.prepare_personal_deadlines();
 update private.judicial_outbox set state='uncertain',updated_at=now()
 where state='sending' and updated_at<now()-interval '10 minutes';
 update private.judicial_outbox set state='skipped',updated_at=now()
 where state='pending' and created_at<now()-interval '24 hours';
 return query
 with chosen as (
  select o.id from private.judicial_outbox o
  join public.judicial_preferences p using(organization_id,user_id)
  where 'intimacoes'=any(private.allowed_sections(o.organization_id,o.user_id))
   and (o.category<>'deadline' or 'tarefas'=any(private.allowed_sections(o.organization_id,o.user_id)))
   and o.state='pending' and o.channel=any(p_channels)
   and ((o.channel='email' and p.email_enabled) or (o.channel='whatsapp' and p.whatsapp_enabled))
   and ((private.is_internal(o.organization_id) or private.trial_active(o.organization_id)) or exists(select from public.billing_subscriptions b where b.organization_id=o.organization_id
    and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
    and b.current_period_start<=now() and b.current_period_end>now()))
   and (o.category<>'deadline' or exists(select from public.tasks t
    left join public.djen_task_links l on l.organization_id=t.organization_id and l.task_id=t.id
    left join public.djen_notices n on n.organization_id=l.organization_id and n.source_id=l.source_id
    where t.organization_id=o.organization_id and not coalesce(n.canceled,false) and t.status in ('pending','in_progress')
    and t.due_date=today+1 and t.id::text||'/'||t.due_date::text=o.item))
   and exists(select from public.personal_judicial_alerts r where r.organization_id=o.organization_id and r.user_id=o.user_id and r.category=o.category and r.item=o.item
      and (p.follow_all or r.case_id=any(p.case_ids)) and case o.category when 'movement' then p.notify_movements when 'notice' then p.notify_notices else p.notify_deadlines end)
  order by o.created_at,o.id limit 1 for update of o skip locked
 )
 update private.judicial_outbox q set state='sending',updated_at=now()
 from chosen c where q.id=c.id returning q.id,q.user_id,q.channel,q.category;
end $$;

-- A cancellation may arrive after the claim, during the worker's account lookup.
create or replace function public.alert_destination(p_id uuid,p_account uuid,p_channel text) returns text
language sql security definer set search_path='' as $$
 select case when o.channel='email' and p.email_enabled and p.email_consent_at<=o.created_at and u.email_confirmed_at<=p.email_consent_at then u.email
 when o.channel='whatsapp' and p.whatsapp_enabled and w.verified_at<=p.wa_consent_at and p.wa_consent_at<=o.created_at then w.phone end
 from private.judicial_outbox o join public.judicial_preferences p using(organization_id,user_id)
 join auth.users u on u.id=o.user_id
 left join private.wa_contacts w on w.organization_id=o.organization_id and w.user_id=o.user_id
 where o.id=p_id and o.user_id=p_account and o.state='sending' and o.channel=p_channel and o.created_at>now()-interval '24 hours'
 and (o.category<>'deadline' or exists(select from public.tasks t
    left join public.djen_task_links l on l.organization_id=t.organization_id and l.task_id=t.id
    left join public.djen_notices n on n.organization_id=l.organization_id and n.source_id=l.source_id
    where t.organization_id=o.organization_id and not coalesce(n.canceled,false) and t.status in ('pending','in_progress')
    and t.due_date=(now() at time zone 'America/Sao_Paulo')::date+1 and t.id::text||'/'||t.due_date::text=o.item))
$$;
