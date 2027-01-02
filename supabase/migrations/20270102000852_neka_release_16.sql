-- Manter os IDs já registrados ao publicar a novidade da versão 1.6.
alter table public.nia_release_reads
  drop constraint nia_release_reads_approved,
  add constraint nia_release_reads_approved check (
    release_id in ('nia-2026-12-21', 'agenda-2026-12-21', 'neka-2027-01-01')
  );
