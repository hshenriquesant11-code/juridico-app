-- Anotações pessoais. Nenhum arquivo ou histórico é salvo automaticamente.
create table public.nia_case_memory (
  organization_id uuid not null,
  user_id uuid not null,
  case_id uuid not null,
  revision uuid not null default gen_random_uuid(),
  payload jsonb not null,
  primary key (organization_id, user_id, case_id),
  foreign key (organization_id, user_id)
    references public.organization_members(organization_id, user_id) on delete cascade,
  foreign key (case_id, organization_id)
    references public.cases(id, organization_id) on delete cascade,
  constraint nia_memory_limits check (
    octet_length(payload::text) <= 65536
    and jsonb_typeof(payload) = 'object'
    and payload ?& array['note','quotes','questions','savedAt']
    and jsonb_typeof(payload->'note') = 'string'
    and length(payload->>'note') <= 2000
    and jsonb_typeof(payload->'quotes') = 'array'
    and jsonb_array_length(payload->'quotes') <= 12
    and jsonb_typeof(payload->'questions') = 'array'
    and jsonb_array_length(payload->'questions') <= 8
  )
);
create index nia_case_memory_case_idx on public.nia_case_memory(case_id, organization_id);
alter table public.nia_case_memory enable row level security;
revoke all on public.nia_case_memory from public, anon, authenticated, service_role;
grant select, insert(organization_id, user_id, case_id, payload),
  update(payload, revision), delete on public.nia_case_memory to authenticated;

-- A consulta a cases passa pelas políticas do próprio processo (inclui assinatura e MFA).
create policy nia_memory_personal on public.nia_case_memory for all to authenticated
  using (
    user_id = (select auth.uid())
    and private.section_ok(organization_id, 'documentos')
    and exists (
      select 1 from public.cases c where c.id = nia_case_memory.case_id
        and c.organization_id = nia_case_memory.organization_id
    )
  )
  with check (
    user_id = (select auth.uid())
    and private.section_ok(organization_id, 'documentos')
    and exists (
      select 1 from public.cases c where c.id = nia_case_memory.case_id
        and c.organization_id = nia_case_memory.organization_id
    )
  );
