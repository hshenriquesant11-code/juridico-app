-- NEKA 1.7. O cadastro de um segundo fator continua opcional.
set local lock_timeout='5s';
create or replace function private.session_has_required_aal()
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and exists (
      select 1 from auth.sessions s
      where s.id = nullif(auth.jwt()->>'session_id','')::uuid and s.user_id=auth.uid()
        and (s.not_after is null or s.not_after > now())
    ) and (
      coalesce(auth.jwt()->>'aal','')='aal2' or not exists (
        select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified'
      )
    );
$$;
revoke all on function private.session_has_required_aal() from public, anon;
grant execute on function private.session_has_required_aal() to authenticated;

-- Registra a autorização anterior à leitura. Não afirma que os bytes foram recebidos.
create table neka_guard.document_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  document_id uuid not null,
  purpose text not null check (purpose in ('download','nia','remove')),
  requested_at timestamptz not null default clock_timestamp()
);
alter table neka_guard.document_requests enable row level security;
revoke all on neka_guard.document_requests from public, anon, authenticated, service_role;
create index document_requests_actor on neka_guard.document_requests(actor_id, requested_at desc);
create index document_requests_ticket on neka_guard.document_requests(session_id,document_id, requested_at desc);
create index document_requests_retention on neka_guard.document_requests(requested_at);

create function neka_guard.request_document(p_org uuid, p_document uuid, p_purpose text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  path text;
begin
  if p_purpose is null or p_purpose not in ('download','nia','remove') or
     (private.is_org_member(p_org) and private.section_ok(p_org,'documentos')
      and private.has_active_subscription(p_org)) is not true then
    raise insufficient_privilege;
  end if;
  if p_purpose='remove' and private.has_org_role(p_org,array['owner','admin']::public.organization_role[]) is not true then
    raise insufficient_privilege;
  end if;
  select storage_path into path from public.case_documents
    where id=p_document and organization_id=p_org and status='available';
  if path is null then raise insufficient_privilege; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 17));
  if (select count(*) from neka_guard.document_requests where actor_id=actor
      and requested_at>=now()-interval '1 minute') >= 120 then
    raise exception 'Aguarde um minuto.' using errcode='P0017';
  end if;
  insert into neka_guard.document_requests(organization_id,actor_id,session_id,document_id,purpose)
  values (p_org,actor,(auth.jwt()->>'session_id')::uuid,p_document,p_purpose);
  return path;
end $$;
create function public.request_document(p_org uuid,p_document uuid,p_purpose text)
returns text language sql volatile security invoker set search_path=''
return neka_guard.request_document($1,$2,$3);

-- Esta condição se soma às políticas de associação, seção e estado do arquivo.
create function private.document_ticket(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from neka_guard.document_requests r
    join public.case_documents d on d.id=r.document_id and d.organization_id=r.organization_id
    where r.session_id=(auth.jwt()->>'session_id')::uuid and r.actor_id=auth.uid()
      and r.requested_at>statement_timestamp()-interval '60 seconds'
      and d.storage_path=p_path and d.status='available'
  );
$$;
revoke all on function private.document_ticket(text) from public,anon;
grant execute on function private.document_ticket(text) to authenticated;
create policy neka_document_request_required on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'neka-case-documents' or private.document_ticket(name));

-- Somente a própria conta. A verificação leve não expõe histórico, IP ou identificadores.
create function neka_guard.account_safety(p_org uuid, p_detail boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  result jsonb;
begin
  if not coalesce(private.session_has_required_aal(),false) then
    raise exception 'Sessão indisponível' using errcode='PT401';
  end if;
  if private.is_org_member(p_org) is not true then raise insufficient_privilege; end if;
  select jsonb_build_object(
    'others', count(*) filter(where s.id<>sid),
    'recent', count(*) filter(where s.id<>sid and s.created_at>now()-interval '24 hours'),
    'burst', (select count(distinct document_id)>=10 from neka_guard.document_requests
       where actor_id=actor and organization_id=p_org and requested_at>now()-interval '10 minutes'),
    'sessions', case when p_detail then (
       select coalesce(jsonb_agg(jsonb_build_object('current',t.id=sid,'started',t.created_at,
        'device',case when t.user_agent ilike '%iphone%' then 'iPhone'
                      when t.user_agent ilike '%ipad%' then 'iPad'
                      when t.user_agent ilike '%android%' then 'Android'
                      when t.user_agent ilike '%windows%' then 'Windows'
                      when t.user_agent ilike '%macintosh%' then 'Mac'
                      when t.user_agent ilike '%linux%' then 'Linux' else 'Dispositivo' end)
         order by (t.id=sid) desc,t.created_at desc),'[]'::jsonb)
       from (select id,created_at,user_agent from auth.sessions where user_id=actor
         and (not_after is null or not_after>now()) order by (id=sid) desc,created_at desc limit 10) t
    ) end,
    'requests', case when p_detail and private.section_ok(p_org,'documentos')
        and private.has_active_subscription(p_org) then (
      select coalesce(jsonb_agg(jsonb_build_object('purpose',r.purpose,'at',r.requested_at)
       order by requested_at desc),'[]'::jsonb) from
       (select purpose,requested_at from neka_guard.document_requests where
        actor_id=actor and organization_id=p_org order by requested_at desc limit 10) r
     ) end
  ) into result from auth.sessions s where s.user_id=actor and (s.not_after is null or s.not_after>now());
  return result;
end $$;
create function public.account_safety(p_org uuid,p_detail boolean)
returns jsonb language sql stable security invoker set search_path=''
return neka_guard.account_safety($1,$2);
revoke all on function public.request_document(uuid,uuid,text),neka_guard.request_document(uuid,uuid,text),
 public.account_safety(uuid,boolean),neka_guard.account_safety(uuid,boolean) from public,anon,service_role,authenticated;
grant execute on function public.request_document(uuid,uuid,text),neka_guard.request_document(uuid,uuid,text),
 public.account_safety(uuid,boolean),neka_guard.account_safety(uuid,boolean) to authenticated;

-- Limpeza diária quando há pg_cron. No laboratório descartável não há agendador.
do $$
begin
  if exists(select from pg_extension where extname='pg_cron') then
    perform cron.schedule('neka-document-retention','17 6 * * *',
    $job$delete from neka_guard.document_requests where requested_at<now()-interval '90 days'$job$);
  end if;
end $$;
alter table public.nia_release_reads drop constraint nia_release_reads_approved,
  add constraint nia_release_reads_approved check (
    release_id in ('nia-2026-12-21','agenda-2026-12-21','neka-2027-01-01','neka-2027-01-02')
  );
