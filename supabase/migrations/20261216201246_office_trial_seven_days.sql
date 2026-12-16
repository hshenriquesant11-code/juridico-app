-- Trial access is separate from billing. No Asaas customer, charge or founder reservation.
create table private.office_trials (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 started_by uuid not null unique,
 started_at timestamptz not null default now(),
 ends_at timestamptz generated always as (((started_at at time zone 'UTC') + interval '168 hours') at time zone 'UTC') stored
);
alter table private.office_trials enable row level security;
revoke all on private.office_trials from public,anon,authenticated;

create function private.trial_active(org uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.office_trials t where organization_id=org
 and started_at<=now() and now()<ends_at)
 and not exists(select from public.billing_subscriptions b where b.organization_id=org
 and (b.current_period_start is not null or b.status in ('active','past_due','suspended')));
$$;
revoke all on function private.trial_active(uuid) from public,anon,authenticated;

create function public.office_trial(p_org uuid,p_start boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 expiry timestamptz;
begin
 if not private.is_org_member(p_org) then raise insufficient_privilege; end if;
 select ends_at into expiry from private.office_trials where organization_id=p_org;
 if found then
   if private.trial_active(p_org) then return jsonb_build_object('state','trial','ends',expiry);end if;
   return jsonb_build_object('state','ended');
 end if;
 if not private.has_org_role(p_org,array['owner']::public.organization_role[])
 or not exists(select from auth.users where id=uid and email_confirmed_at is not null)
 or exists(select from private.office_trials where started_by=uid)
 or exists(select from public.billing_subscriptions where organization_id=p_org)
 then return jsonb_build_object('state','unavailable');end if;
 if p_start is not true then return jsonb_build_object('state','eligible');end if;
 insert into private.office_trials(organization_id,started_by) values(p_org,uid)
 on conflict do nothing returning ends_at into expiry;
 if not found then return jsonb_build_object('state','refresh');end if;
 return jsonb_build_object('state','trial','ends',expiry);
end $$;
revoke all on function public.office_trial(uuid,boolean) from public,anon;
grant execute on function public.office_trial(uuid,boolean) to authenticated;

CREATE OR REPLACE FUNCTION private.organization_member_limit(p_organization_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce((SELECT e.max_members
  FROM (
    SELECT s.plan_code
    FROM public.billing_subscriptions AS s
    WHERE s.organization_id = p_organization_id
      AND (
        s.status IN ('active', 'past_due')
        OR (s.status = 'canceled' AND s.cancel_at_period_end = true)
      )
      AND s.current_period_start IS NOT NULL
      AND s.current_period_end IS NOT NULL
      AND s.current_period_start <= pg_catalog.now()
      AND s.current_period_end > pg_catalog.now()
    ORDER BY s.current_period_start DESC, s.created_at DESC
    LIMIT 1
  ) AS current_subscription
  JOIN private.billing_plan_entitlements AS e
    ON e.plan_code = current_subscription.plan_code),case when private.trial_active(p_organization_id) then 5 end);
$function$;
create or replace function public.claim_djen() returns table(watch_id uuid,token uuid,number_cnj text,bar_number text,bar_state text,start_day date,end_day date)
language plpgsql security definer set search_path='' as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  first_day date;
  w public.djen_watches;
begin
  perform 1 from private.djen_gate where available_at <= now() for update skip locked;
  if not found then return; end if;
  select v.* into w from public.djen_watches v
    where v.enabled and v.due_at <= now()
      and (private.trial_active(v.organization_id) or exists (select 1 from public.billing_subscriptions s
        where s.organization_id=v.organization_id
        and (s.status in ('active','past_due') or (s.status='canceled' and s.cancel_at_period_end))
        and s.current_period_start <= now() and s.current_period_end > now()))
    order by v.due_at,v.id limit 1 for update of v skip locked;
  if not found then return; end if;
  update private.djen_gate set available_at = now()+interval '45 seconds';
  first_day := coalesce(w.through_day - 6,(w.created_at at time zone 'America/Sao_Paulo')::date - 13);
  token := gen_random_uuid();
  update public.djen_watches set lease=token,due_at=now()+interval '3 minutes' where id=w.id;
  return query select w.id, token, w.npu,w.oab,w.uf,first_day,least(today,first_day+13);
end $$;
create or replace function public.prepare_personal_deadlines() returns integer language plpgsql security definer set search_path='' as $$
declare total int;
begin
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select t.organization_id,p.user_id,t.case_id,'deadline',t.id::text||'/'||t.due_date::text
 from public.tasks t join public.judicial_preferences p using(organization_id)
 left join public.djen_notices n on n.task_id=t.id and n.organization_id=t.organization_id
 where p.notify_deadlines and (p.follow_all or t.case_id=any(p.case_ids))
 and (t.case_id is not null or n.task_id is not null) and not coalesce(n.canceled,false)
 and t.status in ('pending','in_progress') and t.due_date=(now() at time zone 'America/Sao_Paulo')::date+1
 and (private.trial_active(t.organization_id) or exists(select from public.billing_subscriptions b where b.organization_id=t.organization_id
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
  where o.state='pending' and o.channel=any(p_channels)
   and ((o.channel='email' and p.email_enabled) or (o.channel='whatsapp' and p.whatsapp_enabled))
   and (private.trial_active(o.organization_id) or exists(select from public.billing_subscriptions b where b.organization_id=o.organization_id
    and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
    and b.current_period_start<=now() and b.current_period_end>now()))
   and (o.category<>'deadline' or exists(select from public.tasks t left join public.djen_notices n on n.task_id=t.id
    where t.organization_id=o.organization_id and not coalesce(n.canceled,false) and t.status in ('pending','in_progress')
    and t.due_date=today+1 and t.id::text||'/'||t.due_date::text=o.item))
   and exists(select from public.personal_judicial_alerts r where r.organization_id=o.organization_id and r.user_id=o.user_id and r.category=o.category and r.item=o.item
      and (p.follow_all or r.case_id=any(p.case_ids)) and case o.category when 'movement' then p.notify_movements when 'notice' then p.notify_notices else p.notify_deadlines end)
  order by o.created_at,o.id limit 1 for update of o skip locked
 )
 update private.judicial_outbox q set state='sending',updated_at=now()
 from chosen c where q.id=c.id returning q.id,q.user_id,q.channel,q.category;
end $$;
