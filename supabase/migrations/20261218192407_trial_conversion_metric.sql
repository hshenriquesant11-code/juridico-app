-- Distinguish direct sales from trials that became paid in the same office.
create or replace view private.neka_conversoes with (security_invoker=true) as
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
    bool_or(pay.started is not null) as paid,
    bool_or(t.started_by=o.created_by and pay.started >= t.started_at) as converted_trial
  from public.organizations o
  left join private.office_trials t on t.organization_id=o.id
  left join first_use f on f.organization_id=o.id
  left join lateral (
      select max(b.current_period_start) as started
      from public.billing_subscriptions b join public.billing_payments p
        on p.billing_subscription_id=b.id and p.organization_id=b.organization_id
       where b.organization_id=o.id and b.current_period_start is not null
         and p.provider='asaas' and p.amount_minor > 0
         and p.status in ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH')
         and (p.chargeback_status is null or p.chargeback_status='REVERSED')
  ) pay on true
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
  count(*) filter(where o.paid) as assinaturas_pagas,
  count(*) filter(where o.converted_trial) as testes_convertidos
from audience a left join offices o on o.created_by=a.account_id
group by 1,2;
