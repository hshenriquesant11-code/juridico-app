-- Pilot: public DJEN only. No court credentials, content, recipients or deadlines.
create table public.djen_watches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  npu text not null check (
    npu ~ '^[0-9]{20}$' and
    98 - mod((left(npu,7) || substr(npu,10) || '00')::numeric,97) = substr(npu,8,2)::int
  ),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  through_day date,
  failed boolean not null default false,
  due_at timestamptz not null default now(),
  lease uuid,
  foreign key (case_id,organization_id) references public.cases(id,organization_id) on delete cascade,
  unique(organization_id,npu),
  unique(id,organization_id)
);
create index djen_due on public.djen_watches(due_at,id) where enabled;
create index djen_case on public.djen_watches(case_id,organization_id);

create table public.djen_notices (
  organization_id uuid not null,
  watch_id uuid not null,
  source_id text not null check (source_id ~ '^[0-9]{1,20}$'),
  available_on date not null,
  court text not null check (length(court) between 1 and 40),
  unit_name text check (length(unit_name) <= 400),
  certificate text check (certificate ~ '^[A-Za-z0-9_-]{8,150}$'),
  canceled boolean not null,
  reviewed boolean not null default false,
  primary key(watch_id,source_id),
  foreign key(watch_id,organization_id) references public.djen_watches(id,organization_id) on delete cascade
);
create index djen_inbox on public.djen_notices(organization_id,reviewed,available_on desc);
alter table public.djen_watches enable row level security;
alter table public.djen_notices enable row level security;
revoke all on public.djen_watches,public.djen_notices from public,anon,authenticated;
grant select(id,organization_id,case_id,npu,enabled,created_at,checked_at,through_day,failed),
      insert(organization_id,case_id,npu),update(enabled) on public.djen_watches to authenticated;
grant select,update(reviewed) on public.djen_notices to authenticated;
create policy djen_member on public.djen_watches for select to authenticated
  using (private.has_active_subscription(organization_id));
create policy djen_enroll on public.djen_watches for insert to authenticated
  with check (private.has_active_subscription(organization_id)
     and private.has_org_role(organization_id,array['owner','admin']::public.organization_role[]));
create policy djen_toggle on public.djen_watches for update to authenticated
  using (private.has_active_subscription(organization_id)
     and private.has_org_role(organization_id,array['owner','admin']::public.organization_role[]));
create policy djen_inbox on public.djen_notices for select to authenticated
  using (private.has_active_subscription(organization_id));
create policy djen_review on public.djen_notices for update to authenticated
  using (private.has_active_subscription(organization_id)
     and private.has_org_role(organization_id,array['owner','admin','lawyer']::public.organization_role[]));

create function private.djen_toggle() returns trigger language plpgsql set search_path='' as $$
begin
  if old.enabled is distinct from new.enabled then
    new.lease := null;
    new.due_at := now();
  end if;
  return new;
end $$;
create trigger djen_toggle before update of enabled on public.djen_watches
  for each row execute function private.djen_toggle();

-- Only a server may reserve one lookup at a time. Honor global provider cooldowns.
create table private.djen_gate (
  singleton boolean primary key default true check(singleton),
  available_at timestamptz not null default now()
);
insert into private.djen_gate default values;
revoke all on private.djen_gate from public,anon,authenticated;
create function public.claim_djen() returns table(watch_id uuid,token uuid,number_cnj text,start_day date,end_day date)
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
      and exists (select 1 from public.billing_subscriptions s
        where s.organization_id=v.organization_id
        and (s.status in ('active','past_due') or (s.status='canceled' and s.cancel_at_period_end))
        and s.current_period_start <= now() and s.current_period_end > now())
    order by v.due_at,v.id limit 1 for update of v skip locked;
  if not found then return; end if;
  update private.djen_gate set available_at = now()+interval '45 seconds';
  first_day := coalesce(w.through_day - 6,(w.created_at at time zone 'America/Sao_Paulo')::date - 13);
  token := gen_random_uuid();
  update public.djen_watches set lease=token,due_at=now()+interval '3 minutes' where id=w.id;
  return query select w.id, token, w.npu,first_day,least(today,first_day+13);
end $$;

-- Never advance through a partial response. A retry or overlapping interval is idempotent.
create function public.finish_djen(p_watch uuid,p_token uuid,p_until date,p_rows jsonb,p_wait integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  w public.djen_watches;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into w from public.djen_watches where id=p_watch and enabled
    and lease=p_token and due_at > now() for update;
  if not found then return false; end if;
  if p_wait > 0 then
    update private.djen_gate set available_at = greatest(available_at,now()+make_interval(secs=>p_wait));
  end if;
  if p_rows is null then
    update public.djen_watches set failed=true,lease=null,due_at=now()+interval '15 minutes' where id=w.id;
    return true;
  end if;
  if p_until is null or p_until>today or p_until<w.through_day then raise exception 'invalid DJEN date'; end if;
  insert into public.djen_notices as n
    (organization_id,watch_id,source_id,available_on,court,unit_name,certificate,canceled)
  select w.organization_id,w.id,x.* from jsonb_to_recordset(p_rows)
    as x(source_id text,available_on date,court text,unit_name text,certificate text,canceled boolean)
  on conflict(watch_id,source_id) do update set
    available_on=excluded.available_on,court=excluded.court,unit_name=excluded.unit_name,
    certificate=excluded.certificate,canceled=excluded.canceled,reviewed=false
    where (n.available_on,n.court,n.unit_name,n.certificate,n.canceled) is distinct from
    (excluded.available_on,excluded.court,excluded.unit_name,excluded.certificate,excluded.canceled);
  update public.djen_watches set failed=false,checked_at=now(),through_day=p_until,lease=null,
    due_at=now()+case when p_until<today then interval '1 minute' else interval '1 hour' end
    where id=w.id;
  return true;
end $$;
revoke all on function public.claim_djen(), public.finish_djen(uuid,uuid,date,jsonb,integer) from public,anon,authenticated;
grant execute on function public.claim_djen(), public.finish_djen(uuid,uuid,date,jsonb,integer) to service_role;
