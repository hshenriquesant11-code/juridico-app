-- Amounts are stored in centavos. One series is submitted in one transaction.
create table public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  series_id uuid not null,
  installment smallint not null,
  installments smallint not null check (installments between 1 and 60),
  check (installment between 1 and installments),
  unique (organization_id, series_id, installment),
  kind text not null check (kind in ('fee', 'income', 'expense')),
  description text not null check (length(trim(description)) between 1 and 160),
  amount_minor integer not null check (amount_minor > 0),
  due_on date not null check (due_on between date '2000-01-01' and date '2199-12-31'),
  settled boolean not null default false,
  created_at timestamptz not null default now()
);
create index finance_entries_org_due_idx on public.finance_entries(organization_id, due_on, id);
alter table public.finance_entries enable row level security;
revoke all on public.finance_entries from public, anon, authenticated;
grant select, insert (organization_id, series_id, installment, installments, kind, description, amount_minor, due_on),
  update (settled) on public.finance_entries to authenticated;
create policy finance_paid_managers on public.finance_entries for all to authenticated
  using (private.has_active_subscription(organization_id) and private.has_org_role(organization_id, array['owner','admin']::public.organization_role[]))
  with check (private.has_active_subscription(organization_id) and private.has_org_role(organization_id, array['owner','admin']::public.organization_role[]));
