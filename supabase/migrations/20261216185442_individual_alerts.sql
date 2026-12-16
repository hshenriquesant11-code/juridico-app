-- Independent read state. Choosing cases limits alerts only, not the shared office inbox.
alter table public.judicial_preferences
 add column case_ids uuid[] not null default '{}',
 add column follow_all boolean not null default true,
 add column notify_notices boolean not null default true,
 add column notify_movements boolean not null default false,
 add column notify_deadlines boolean not null default true,
 add column changed_at timestamptz not null default now(),
 add constraint selected_cases check(cardinality(case_ids)<=500 and (follow_all or cardinality(case_ids)>0));
grant insert(case_ids,follow_all,notify_notices,notify_movements,notify_deadlines),
 update(case_ids,follow_all,notify_notices,notify_movements,notify_deadlines) on public.judicial_preferences to authenticated;

create function private.check_judicial_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.user_id,new.organization_id) is distinct from (old.user_id,old.organization_id)
 then raise insufficient_privilege; end if;
 if cardinality(new.case_ids)>500 or exists(select from unnest(new.case_ids) s
  where not exists(select from public.cases c where c.id=s and c.organization_id=new.organization_id))
 then raise exception 'invalid selection'; end if;
 if new.follow_all then new.case_ids:='{}';end if;
 new.changed_at:=now();
 if tg_op='UPDATE' and (old.follow_all,old.case_ids,old.notify_movements,old.notify_deadlines,old.notify_notices)
 is distinct from (new.follow_all,new.case_ids,new.notify_movements,new.notify_deadlines,new.notify_notices) then
  update private.judicial_outbox set state='skipped',updated_at=now()
   where organization_id=new.organization_id and user_id=new.user_id and state='pending';
 end if;
 return new;
end $$;
revoke all on function private.check_judicial_scope() from public,anon,authenticated;
create trigger restrict_judicial_scope before insert or update on public.judicial_preferences
 for each row execute function private.check_judicial_scope();

create table public.personal_judicial_alerts(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null, user_id uuid not null,
 category text not null check(category in ('notice','movement','deadline')),
 item text not null, case_id uuid, seen boolean not null default false,
 created_at timestamptz not null default now(),
 unique(organization_id,user_id,category,item),
 foreign key(organization_id,user_id) references public.judicial_preferences(organization_id,user_id) on delete cascade,
 foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
create index personal_unread on public.personal_judicial_alerts(organization_id,user_id,seen,created_at desc);
alter table public.personal_judicial_alerts enable row level security;
revoke all on public.personal_judicial_alerts from public,anon,authenticated;
grant select,update(seen) on public.personal_judicial_alerts to authenticated;
create policy my_judicial_alerts on public.personal_judicial_alerts for all to authenticated
 using(user_id=(select auth.uid()) and private.has_active_subscription(organization_id))
 with check(user_id=(select auth.uid()) and private.has_active_subscription(organization_id));
alter table private.judicial_outbox drop constraint judicial_outbox_category_check,
 add constraint judicial_outbox_category_check check(category in ('notice','movement','deadline'));

-- No free text, names, destinations, or document data in the outgoing queue.
create function private.dispatch_personal_alert() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.judicial_outbox(organization_id,user_id,channel,category,item)
 select new.organization_id,new.user_id,ch,new.category,new.item from public.judicial_preferences p
 cross join unnest(array['email','whatsapp']) ch where p.organization_id=new.organization_id and p.user_id=new.user_id
 and ((ch='email' and p.email_enabled) or (ch='whatsapp' and p.whatsapp_enabled))
 on conflict do nothing;
 return new;
end $$;
revoke all on function private.dispatch_personal_alert() from public,anon,authenticated;
create trigger dispatch_personal_alert after insert on public.personal_judicial_alerts
 for each row execute function private.dispatch_personal_alert();

create or replace function private.queue_djen() returns trigger language plpgsql security definer set search_path='' as $$
declare cid uuid; event_key text;
begin
 select case_id into cid from public.djen_watches where organization_id=new.organization_id and npu=new.process_number and enabled;
 event_key:=new.source_id||'/'||gen_random_uuid()::text;
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select p.organization_id,p.user_id,cid,'notice',event_key from public.judicial_preferences p
 where p.organization_id=new.organization_id and p.notify_notices and (p.follow_all or cid=any(p.case_ids));
 return new;
end $$;
create function private.queue_movement() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select p.organization_id,p.user_id,new.case_id,'movement',new.id::text||'/'||gen_random_uuid()::text
 from public.judicial_preferences p where p.organization_id=new.organization_id and p.notify_movements
 and (p.follow_all or new.case_id=any(p.case_ids));
 return new;
end $$;
revoke all on function private.queue_movement() from public,anon,authenticated;
create trigger queue_movement after insert or update of summary,movement_day on public.case_movements
 for each row execute function private.queue_movement();

-- Includes scheduled checks entered manually for administrative and criminal matters.
create function public.prepare_personal_deadlines() returns integer language plpgsql security definer set search_path='' as $$
declare total int;
begin
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select t.organization_id,p.user_id,t.case_id,'deadline',t.id::text||'/'||t.due_date::text
 from public.tasks t join public.judicial_preferences p using(organization_id)
 left join public.djen_notices n on n.task_id=t.id and n.organization_id=t.organization_id
 where p.notify_deadlines and (p.follow_all or t.case_id=any(p.case_ids))
 and (t.case_id is not null or n.task_id is not null) and not coalesce(n.canceled,false)
 and t.status in ('pending','in_progress') and t.due_date=(now() at time zone 'America/Sao_Paulo')::date+1
 and exists(select from public.billing_subscriptions b where b.organization_id=t.organization_id
  and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
  and b.current_period_start<=now() and b.current_period_end>now())
 on conflict do nothing;
 get diagnostics total=row_count;
 return total;
end $$;
revoke all on function public.prepare_personal_deadlines() from public,anon,authenticated;
grant execute on function public.prepare_personal_deadlines() to service_role;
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
   and exists(select from public.billing_subscriptions b where b.organization_id=o.organization_id
    and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
    and b.current_period_start<=now() and b.current_period_end>now())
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
-- Explicit manual confirmation and optional reminder in one transaction.
create function public.register_case_check(p_org uuid,p_case uuid,p_source text,p_event text,p_day date,p_next date,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not coalesce(private.has_active_subscription(p_org) and private.has_org_role(p_org,array['owner','admin','lawyer']::public.organization_role[]),false) then raise insufficient_privilege;end if;
 if p_request is null or p_case is null or p_event is null or p_source is null or p_day is null
  or p_day not between date '1900-01-01' and today or (p_next is not null and (p_next<today or not isfinite(p_next)))
  or not exists(select from public.cases where organization_id=p_org and id=p_case)
  or not (case p_source
   when 'Meu INSS' then p_event in ('Requerimento protocolado','Em análise','Exigência','Perícia agendada','Deferimento','Indeferimento','Recurso')
   when 'Penal' then p_event in ('Movimentação confirmada','Audiência','Decisão','Sentença','Recurso')
   when 'SEEU' then p_event in ('Movimentação confirmada','Decisão','Recurso')
   when 'Domicílio Judicial' then p_event in ('Comunicação conferida','Citação','Intimação')
   when 'Tribunal' then p_event in ('Movimentação confirmada','Audiência','Decisão','Sentença','Recurso')
   else false end)
 then raise exception 'invalid check';end if;
 insert into public.case_movements(organization_id,case_id,provider,provider_id,movement_day,summary)
 values(p_org,p_case,'manual','review:'||p_request::text,p_day,p_source||' · '||p_event||' · conferência manual')
 on conflict(organization_id,case_id,provider,provider_id) do nothing;
 if not found then return false;end if;
 if p_next is not null then
  insert into public.tasks(organization_id,case_id,title,due_date,priority)
  values(p_org,p_case,'Revisar andamento do caso',p_next,'high');
 end if;
 return true;
end $$;
revoke all on function public.register_case_check(uuid,uuid,text,text,date,date,uuid) from public,anon;
grant execute on function public.register_case_check(uuid,uuid,text,text,date,date,uuid) to authenticated;
-- Only additional PUBLIC DJEN metadata for the specific linked case. Never turn a distribution into an intimation.
alter table public.case_movements drop constraint case_movements_provider_check,
 add constraint case_movements_provider_check check(provider in ('manual','escavador','djen'));
create function public.finish_public_batch(p_watch uuid,p_token uuid,p_until date,p_rows jsonb,p_wait integer,p_actions jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare w public.djen_watches;
begin
 if not public.finish_djen(p_watch,p_token,p_until,p_rows,p_wait) then return false; end if;
 if p_rows is null then return true;end if;
 select * into strict w from public.djen_watches where id=p_watch;
 if w.npu is null or w.case_id is null or jsonb_typeof(p_actions) is distinct from 'array'
 or jsonb_array_length(p_actions)>500 or exists(select from jsonb_array_elements(p_actions) e
 where coalesce(e->>'source_id','') !~ '^[0-9]{1,20}$' or coalesce(e->>'kind','') not in
 ('Distribuição','Citação','Edital','Despacho','Decisão','Sentença','Acórdão','Outra publicação')
 or (e->>'available_on')::date>p_until or jsonb_typeof(e->'canceled') is distinct from 'boolean')
 then raise exception 'invalid batch'; end if;
 insert into public.case_movements as m(organization_id,case_id,provider,provider_id,movement_day,summary)
 select w.organization_id,w.case_id,'djen',x.source_id,x.available_on,'DJEN · '||x.kind||case when x.canceled then ' · cancelamento informado' else '' end
 from jsonb_to_recordset(p_actions) x(source_id text,available_on date,kind text,canceled boolean)
 on conflict(organization_id,case_id,provider,provider_id) do update set movement_day=excluded.movement_day,summary=excluded.summary
 where (m.movement_day,m.summary) is distinct from (excluded.movement_day,excluded.summary);
 return true;
end $$;
revoke all on function public.finish_public_batch(uuid,uuid,date,jsonb,integer,jsonb) from public,anon,authenticated;
grant execute on function public.finish_public_batch(uuid,uuid,date,jsonb,integer,jsonb) to service_role;
