-- A leitura pertence ao vínculo com o escritório e termina quando o membro sai.
create table public.nia_release_reads (
  organization_id uuid not null,
  user_id uuid not null,
  release_id text not null,
  read_at timestamptz not null default now(),
  primary key (organization_id, user_id, release_id),
  foreign key (organization_id, user_id)
    references public.organization_members (organization_id, user_id) on delete cascade,
  -- Para publicar outra novidade, recriar este CHECK em nova migração antes
  -- de atualizar o catálogo no app. Preservar todos os IDs anteriores.
  constraint nia_release_reads_approved check (
    release_id in ('nia-2026-12-21', 'agenda-2026-12-21')
  )
);

alter table public.nia_release_reads enable row level security;
revoke all on public.nia_release_reads from public, anon, authenticated, service_role;

-- Os filtros por escritório e conta também exigem SELECT nessas colunas.
grant select (organization_id, user_id, release_id),
      insert (organization_id, user_id, release_id)
  on public.nia_release_reads to authenticated;

-- has_active_subscription já exige vínculo, acesso vigente e MFA quando cadastrado.
create policy nia_release_reads_select_own on public.nia_release_reads
  for select to authenticated
  using (user_id = (select auth.uid()) and private.has_active_subscription(organization_id));

create policy nia_release_reads_insert_own on public.nia_release_reads
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.has_active_subscription(organization_id));
