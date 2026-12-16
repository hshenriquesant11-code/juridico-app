-- Pilot: public DJEN only. No court credentials, content, recipients or deadlines.
create table public.djen_watches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid,
  oab text check (oab ~ '^[1-9][0-9]{0,8}[A-Z]?$'),
  uf text check (uf in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  check ((npu is not null and case_id is not null and oab is null and uf is null)
    or (npu is null and case_id is null and oab is not null and uf is not null)),
  unique(organization_id,oab,uf),
  npu text check (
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
  process_number text not null check (process_number ~ '^[0-9]{20}$'),
  unique(organization_id,source_id),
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
grant select(id,organization_id,case_id,npu,oab,uf,enabled,created_at,checked_at,through_day,failed),
      insert(organization_id,case_id,npu,oab,uf),update(enabled) on public.djen_watches to authenticated;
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
  token_hash text,
  available_at timestamptz not null default now()
);
insert into private.djen_gate default values;
revoke all on private.djen_gate from public,anon,authenticated;
create function public.claim_djen() returns table(watch_id uuid,token uuid,number_cnj text,bar_number text,bar_state text,start_day date,end_day date)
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
  return query select w.id, token, w.npu,w.oab,w.uf,first_day,least(today,first_day+13);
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
  if w.npu is null and exists(select from jsonb_array_elements(p_rows) e
    where coalesce(e->>'process_number','') !~ '^[0-9]{20}$') then raise exception 'missing process'; end if;
  insert into public.djen_notices as n
    (organization_id,watch_id,process_number,source_id,available_on,court,unit_name,certificate,canceled)
  select w.organization_id,w.id,coalesce(w.npu,x.process_number),x.source_id,x.available_on,x.court,x.unit_name,x.certificate,x.canceled from jsonb_to_recordset(p_rows)
    as x(process_number text,source_id text,available_on date,court text,unit_name text,certificate text,canceled boolean)
  on conflict(organization_id,source_id) do update set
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

create function public.verify_djen_worker(p_digest text) returns boolean
language sql security definer set search_path='' as $$
 select coalesce(token_hash=p_digest,false) from private.djen_gate;
$$;
revoke all on function public.verify_djen_worker(text) from public,anon,authenticated;
grant execute on function public.verify_djen_worker(text) to service_role;

-- A deadline is always selected by a human. There is no deadline arithmetic.
alter table public.djen_notices add column task_id uuid,
  add constraint djen_deadline_fk foreign key(task_id,organization_id)
  references public.tasks(id,organization_id) on delete set null (task_id);
create function public.schedule_djen_task(p_org uuid,p_source text,p_title text,p_date date)
returns uuid language plpgsql security definer set search_path='' as $$
declare n public.djen_notices; t uuid; c uuid;
begin
 if not coalesce(private.has_active_subscription(p_org)
   and private.has_org_role(p_org,array['admin','owner','lawyer']::public.organization_role[]),false)
   then raise insufficient_privilege; end if;
 select * into strict n from public.djen_notices where organization_id=p_org and source_id=p_source for update;
 if n.canceled or p_date is null or not isfinite(p_date) then raise exception 'invalid date or notice'; end if;
 if n.task_id is not null then raise exception 'task already scheduled'; end if;
 select case_id into c from public.djen_watches where organization_id=p_org and npu=n.process_number;
 insert into public.tasks(organization_id,title,description,due_date,priority,case_id)
 values(p_org,btrim(p_title),'DJEN #'||n.source_id||' · '||n.process_number,p_date,'high',c) returning id into t;
 update public.djen_notices set task_id=t where organization_id=p_org and source_id=n.source_id;
 return t;
end $$;
revoke all on function public.schedule_djen_task(uuid,text,text,date) from public,anon;
grant execute on function public.schedule_djen_task(uuid,text,text,date) to authenticated;

create table public.case_movements(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 case_id uuid not null,
 movement_day date not null,
 summary text not null check(length(btrim(summary)) between 2 and 240),
 provider text not null default 'manual' check(provider in ('manual','escavador')),
 provider_id text,
 created_at timestamptz not null default now(),
 unique(organization_id,case_id,provider,provider_id),
 foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
alter table public.case_movements enable row level security;
revoke all on public.case_movements from public,anon,authenticated;
grant select,insert(organization_id,case_id,movement_day,summary) on public.case_movements to authenticated;
grant select,insert on public.case_movements to service_role;
create policy movement_read on public.case_movements for select to authenticated using(private.has_active_subscription(organization_id));
create policy movement_insert on public.case_movements for insert to authenticated
 with check(private.has_active_subscription(organization_id) and private.has_org_role(organization_id,array['admin','owner','lawyer']::public.organization_role[]));

-- Per-account opt-in. No client-supplied destination or message.
create table public.judicial_preferences (
 organization_id uuid not null,
 user_id uuid not null default auth.uid(),
 email_enabled boolean not null default false,
 whatsapp_enabled boolean not null default false,
 primary key(organization_id,user_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
alter table public.judicial_preferences enable row level security;
revoke all on public.judicial_preferences from public,anon,authenticated;
grant select, insert(organization_id,user_id,email_enabled,whatsapp_enabled),update(organization_id,user_id,email_enabled,whatsapp_enabled)
 on public.judicial_preferences to authenticated;
create policy self_preference on public.judicial_preferences for all to authenticated
 using(user_id=(select auth.uid()) and private.has_active_subscription(organization_id))
 with check(user_id=(select auth.uid()) and private.has_active_subscription(organization_id));
create table private.judicial_outbox(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 user_id uuid not null,
 channel text not null check(channel in ('email','whatsapp')),
 category text not null check(category in ('notice','deadline')),
 item text not null,
 state text not null default 'pending' check(state in ('pending','sending','accepted','uncertain','skipped')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(organization_id,user_id,channel,category,item),
 foreign key(organization_id,user_id) references public.judicial_preferences(organization_id,user_id) on delete cascade
);
revoke all on private.judicial_outbox from public,anon,authenticated;
create index judicial_pending on private.judicial_outbox(created_at) where state='pending';
create function private.queue_djen() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.judicial_outbox(organization_id,user_id,channel,category,item)
 select p.organization_id,p.user_id,ch,'notice',new.source_id||'/'||gen_random_uuid()::text
 from public.judicial_preferences p cross join unnest(array['email','whatsapp']) ch
 where p.organization_id=new.organization_id and
 ((ch='email' and p.email_enabled) or (ch='whatsapp' and p.whatsapp_enabled));
 return new;
end $$;
create trigger queue_djen after insert or update of canceled,available_on,certificate,court,unit_name
 on public.djen_notices for each row execute function private.queue_djen();

create function private.skip_judicial_alerts() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update private.judicial_outbox set state='skipped',updated_at=now()
 where state='pending' and organization_id=new.organization_id and user_id=new.user_id
 and ((channel='email' and not new.email_enabled) or (channel='whatsapp' and not new.whatsapp_enabled));
 return new;
end $$;
create trigger opt_out after update on public.judicial_preferences for each row execute function private.skip_judicial_alerts();

create function public.claim_judicial_alert(p_channels text[])
returns table(alert_id uuid,account_id uuid,medium text,topic text)
language plpgsql security definer set search_path='' as $$
declare today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
 insert into private.judicial_outbox(organization_id,user_id,channel,category,item)
 select p.organization_id,p.user_id,ch,'deadline',t.id::text||'/'||t.due_date::text
 from public.judicial_preferences p join public.tasks t using(organization_id)
 join public.djen_notices n on n.task_id=t.id and n.organization_id=t.organization_id
 cross join unnest(array['email','whatsapp']) ch
 where t.status in ('pending','in_progress') and not n.canceled and t.due_date=today+1
 and ((ch='email' and p.email_enabled) or (ch='whatsapp' and p.whatsapp_enabled))
 on conflict do nothing;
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
   and exists(select from public.billing_subscriptions b where b.organization_id=o.organization_id
    and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
    and b.current_period_start<=now() and b.current_period_end>now())
   and (o.category='notice' or exists(select from public.tasks t join public.djen_notices n on n.task_id=t.id
    where t.organization_id=o.organization_id and not n.canceled and t.status in ('pending','in_progress')
    and t.due_date=today+1 and t.id::text||'/'||t.due_date::text=o.item))
  order by o.created_at,o.id limit 1 for update of o skip locked
 )
 update private.judicial_outbox q set state='sending',updated_at=now()
 from chosen c where q.id=c.id returning q.id,q.user_id,q.channel,q.category;
end $$;
create function public.close_judicial_alert(p_alert uuid,p_state text) returns void
language sql security definer set search_path='' as $$
 update private.judicial_outbox set state=p_state,updated_at=now()
 where id=p_alert and state='sending' and p_state in ('accepted','uncertain','skipped');
$$;
revoke all on function public.claim_judicial_alert(text[]),public.close_judicial_alert(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_judicial_alert(text[]),public.close_judicial_alert(uuid,text) to service_role;

-- Only explicit, licensed lookups. One attempt per watch per day and a small daily pilot ceiling per office.
alter table public.djen_watches add column indexed_at timestamptz;
create function public.reserve_index_lookup(p_org uuid,p_watch uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 if (select count(*) from public.djen_watches where organization_id=p_org and indexed_at>now()-interval '24 hours')>=5 then return false; end if;
 update public.djen_watches set indexed_at=now() where id=p_watch and organization_id=p_org and enabled
 and npu is not null and (indexed_at is null or indexed_at<=now()-interval '24 hours');
 return found;
end $$;
revoke all on function public.reserve_index_lookup(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_index_lookup(uuid,uuid) to service_role;
