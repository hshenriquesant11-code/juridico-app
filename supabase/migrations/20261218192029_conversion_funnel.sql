-- No triggers on auth, cases or payments. Public writes cannot award a conversion.
create schema neka_metrics;
revoke all on schema neka_metrics from public, anon, authenticated;
grant usage on schema neka_metrics to anon, authenticated;

create table neka_metrics.visits (
  visit_id uuid primary key,
  source text not null check (source in
    ('instagram_bio','instagram_stories','instagram_direct','instagram',
     'whatsapp','google','facebook','direto','outros')),
  opened_at timestamptz not null default now(),
  demo_at timestamptz,
  clicked_at timestamptz,
  signup_id uuid unique references auth.users(id) on delete set null,
  linked_at timestamptz
);
create index visits_opened_idx on neka_metrics.visits(opened_at);
alter table neka_metrics.visits enable row level security;
revoke all on neka_metrics.visits from public, anon, authenticated;

-- Origin is a browser filter, not authentication. Treat these three counters
-- as untrusted. Bound new rows, ignore duplicates, never accept free text.
create function neka_metrics.collect(p_visit uuid, p_source text, p_step text)
returns void language plpgsql security definer set search_path='' as $$
declare
  origin text := nullif(current_setting('request.headers', true),'')::jsonb ->> 'origin';
begin
  if origin is null or origin not in ('https://nekajuridico.com.br','https://neka-staging.pages.dev')
     or p_visit is null or substr(p_visit::text,15,1) <> '4'
     or p_step is null or p_step not in ('visit','demo','signup_click')
     or p_source is null or p_source not in
      ('instagram_bio','instagram_stories','instagram_direct','instagram',
       'whatsapp','google','facebook','direto','outros')
  then return; end if;

  if not exists(select from neka_metrics.visits where visit_id=p_visit) then
    perform pg_catalog.pg_advisory_xact_lock(781642, 91);
    if (select count(*) from neka_metrics.visits where opened_at >= now() - interval '1 minute') >= 120
       or (select count(*) from neka_metrics.visits where opened_at >= now() - interval '24 hours') >= 10000
    then return; end if;
    insert into neka_metrics.visits(visit_id, source) values (p_visit,p_source)
    on conflict do nothing;
  end if;

  if p_step='demo' then
    update neka_metrics.visits set demo_at=now()
    where visit_id=p_visit and source=p_source and demo_at is null and opened_at>now()-interval '24 hours';
  elsif p_step='signup_click' then
    update neka_metrics.visits set clicked_at=now()
    where visit_id=p_visit and source=p_source and clicked_at is null and opened_at>now()-interval '24 hours';
  end if;
end $$;
revoke all on function neka_metrics.collect(uuid,text,text) from public,anon,authenticated;
grant execute on function neka_metrics.collect(uuid,text,text) to anon;

create function public.record_site_event(p_visit uuid,p_source text,p_step text)
returns void language sql security invoker set search_path='' as $$
  select neka_metrics.collect(p_visit,p_source,p_step);
$$;
revoke all on function public.record_site_event(uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_site_event(uuid,text,text) to anon;

-- Optional association only for a fresh, confirmed account in its own session.
create function neka_metrics.bind_visit(p_visit uuid)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
  if uid is null or p_visit is null or not private.session_has_required_aal() then return; end if;
  update neka_metrics.visits v set signup_id=uid, linked_at=now()
    from auth.users u
    where v.visit_id=p_visit and v.signup_id is null and v.linked_at is null
      and u.id=uid and u.email_confirmed_at is not null and u.deleted_at is null
      and v.clicked_at is not null and v.clicked_at >= now()-interval '24 hours'
      and u.created_at >= v.clicked_at-interval '30 seconds'
      and not exists (select from neka_metrics.visits old where old.signup_id=uid);
exception when unique_violation then return;
end $$;
revoke all on function neka_metrics.bind_visit(uuid) from public,anon,authenticated;
grant execute on function neka_metrics.bind_visit(uuid) to authenticated;

create function public.link_site_signup(p_visit uuid)
returns void language sql security invoker set search_path='' as $$
  select neka_metrics.bind_visit(p_visit);
$$;
revoke all on function public.link_site_signup(uuid) from public,anon,authenticated;
grant execute on function public.link_site_signup(uuid) to authenticated;

-- Cohorts by visit day (or signup day when unlinked). One row per source/day.
-- Retain unattributed counts even if a user declines the optional link.
create view private.neka_conversoes with (security_invoker=true) as
with external_accounts as (
  select u.id, u.created_at, u.email_confirmed_at
  from auth.users u
  where u.deleted_at is null and u.created_at >= now()-interval '90 days'
    and not exists(select from private.internal_offices i where i.owner_id=u.id)
), audience as (
  select coalesce(v.opened_at,u.created_at) as started,
         coalesce(v.source,'sem_atribuicao') as source,
         v.visit_id, v.demo_at, v.clicked_at, u.id as account_id, u.email_confirmed_at
    from external_accounts u full join neka_metrics.visits v on u.id=v.signup_id
    where (v.visit_id is null or v.opened_at>=now()-interval '90 days')
      and (v.signup_id is null or u.id is not null)
), first_use as (
  select organization_id, min(created_at) as first_at,
    min(created_at) filter(where entity_type='tasks') as task_at
  from public.activity_logs where action='insert'
    and entity_type in ('leads','clients','cases','tasks') group by organization_id
), offices as (
  select o.created_by,
    bool_or(t.started_at is not null and t.started_by=o.created_by) as trial,
    bool_or(f.first_at is not null
        or exists(select from public.case_documents d where d.organization_id=o.id and d.status='available')
        or exists(select from public.finance_entries e where e.organization_id=o.id)
        or exists(select from public.djen_watches w where w.organization_id=o.id)) as used,
    bool_or(f.task_at is not null) as task,
    bool_or(exists(
      select from public.billing_subscriptions b join public.billing_payments p
        on p.billing_subscription_id=b.id and p.organization_id=b.organization_id
       where b.organization_id=o.id and b.current_period_start is not null
         and p.provider='asaas' and p.amount_minor > 0
         and p.status in ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH')
         and (p.chargeback_status is null or p.chargeback_status='REVERSED')
    )) as paid
  from public.organizations o
  left join private.office_trials t on t.organization_id=o.id
  left join first_use f on f.organization_id=o.id
  where not exists(select from private.internal_offices i where i.organization_id=o.id)
  group by o.created_by
)
select (a.started at time zone 'America/Sao_Paulo')::date as dia,
  a.source as origem, count(a.visit_id) as visitas, count(a.demo_at) as demonstracoes,
  count(a.clicked_at) as cliques_cadastro, count(a.account_id) as cadastros,
  count(a.email_confirmed_at) as confirmados,
  count(*) filter(where o.created_by is not null) as escritorios_criados,
  count(*) filter(where o.trial) as testes_ativados,
  count(*) filter(where o.used) as primeiro_uso,
  count(*) filter(where o.task) as primeira_tarefa,
  count(*) filter(where o.paid) as assinaturas_pagas
from audience a left join offices o on o.created_by=a.account_id
group by 1,2;
revoke all on private.neka_conversoes from public,anon,authenticated;

-- The disposable PGlite test harness has no scheduler.
do $setup$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('neka-metrics-retention','22 4 * * *',
      $job$delete from neka_metrics.visits where opened_at < now()-interval '90 days'$job$);
  end if;
end $setup$;

-- Snapshot just the single existing operator. No future internal/pilot account
-- inherits analytics permissions. Deleting the grant revokes the report.
create table neka_metrics.report_owners (
  organization_id uuid primary key references private.internal_offices(organization_id) on delete cascade,
  owner_id uuid not null
);
alter table neka_metrics.report_owners enable row level security;
revoke all on neka_metrics.report_owners from public,anon,authenticated;
insert into neka_metrics.report_owners
  select organization_id,owner_id from private.internal_offices
  where (select count(*) from private.internal_offices)=1;

create function neka_metrics.report(p_org uuid) returns jsonb
language plpgsql security definer stable set search_path='' as $$
declare result jsonb;
begin
  if not exists (
    select from neka_metrics.report_owners r
    join private.internal_offices i using (organization_id,owner_id)
    join public.organization_members m on m.organization_id=r.organization_id and m.user_id=r.owner_id
    where r.organization_id=p_org and r.owner_id=auth.uid() and m.role='owner'
      and private.session_has_required_aal()
  ) then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.dia desc,d.origem),'[]'::jsonb)
    into result from private.neka_conversoes d
    where d.dia >= (now() at time zone 'America/Sao_Paulo')::date - 89;
  return result;
end $$;
revoke all on function neka_metrics.report(uuid) from public,anon,authenticated;
grant execute on function neka_metrics.report(uuid) to authenticated;
create function public.site_funnel(p_org uuid) returns jsonb
language sql security invoker stable set search_path='' as $$
  select neka_metrics.report(p_org);
$$;
revoke all on function public.site_funnel(uuid) from public,anon,authenticated;
grant execute on function public.site_funnel(uuid) to authenticated;
