-- Private grants never create a subscription or suppress an existing charge.
create table private.internal_offices(
 organization_id uuid primary key, owner_id uuid not null, granted_at timestamptz not null default now(),
 foreign key(organization_id,owner_id) references public.organization_members(organization_id,user_id) on delete cascade
);
create table private.section_access(
 organization_id uuid not null,user_id uuid not null,sections text[] not null,changed_at timestamptz not null default now(),changed_by uuid,
 primary key(organization_id,user_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
create table private.client_identity(
 organization_id uuid not null,client_id uuid primary key,cpf text,rg text,street text,neighborhood text,complement text,cep text,
 foreign key(client_id,organization_id) references public.clients(id,organization_id) on delete cascade,
 check(cpf ~ '^[0-9]{11}$' and length(rg)<=30 and length(street)<=180 and length(neighborhood)<=90 and length(complement)<=100 and cep ~ '^[0-9]{8}$')
);
alter table private.internal_offices enable row level security;
alter table private.section_access enable row level security;
alter table private.client_identity enable row level security;
revoke all on private.internal_offices,private.section_access,private.client_identity from public,anon,authenticated;
create function private.is_internal(org uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.internal_offices i join public.organization_members m
 on m.organization_id=i.organization_id and m.user_id=i.owner_id and m.role='owner' where i.organization_id=org);
$$;
revoke all on function private.is_internal(uuid) from public,anon,authenticated;
-- Retain legacy operational rights. No automatic access to new identity fields.
insert into private.section_access(organization_id,user_id,sections)
 select organization_id,user_id,array['leads','clientes','casos','intimacoes','documentos','tarefas'] from public.organization_members where role in ('lawyer','collaborator');
create function private.allowed_sections(org uuid,uid uuid) returns text[] language sql stable security definer set search_path='' as $$
 select coalesce((select case when m.role in ('owner','admin') then array['leads','clientes','casos','intimacoes','documentos','tarefas','identidade','financeiro'] else a.sections end
 from public.organization_members m left join private.section_access a using(organization_id,user_id)
 where m.organization_id=org and m.user_id=uid),'{}'::text[]);
$$;
revoke all on function private.allowed_sections(uuid,uuid) from public,anon,authenticated;
create function private.section_ok(org uuid,area text) returns boolean language sql stable security definer set search_path='' as $$
 select private.session_has_required_aal() and area=any(private.allowed_sections(org,auth.uid()));
$$;
revoke all on function private.section_ok(uuid,text) from public,anon;
grant execute on function private.section_ok(uuid,text) to authenticated;
create function public.office_sections(p_org uuid,p_user uuid default null,p_sections text[] default null) returns text[]
language plpgsql security definer set search_path='' as $$
declare target uuid:=coalesce(p_user,auth.uid());
begin
 if not private.is_org_member(p_org) or ((target<>auth.uid() or p_sections is not null)
 and not private.has_org_role(p_org,array['owner']::public.organization_role[])) then raise insufficient_privilege;end if;
 if p_sections is not null then
  if not private.has_active_subscription(p_org) or not p_sections <@ array['leads','clientes','casos','intimacoes','documentos','tarefas','identidade']
   or ('identidade'=any(p_sections) and not 'clientes'=any(p_sections)) or cardinality(p_sections)>7
   then raise insufficient_privilege;end if;
  perform 1 from public.organization_members where organization_id=p_org and user_id=target and role in ('lawyer','collaborator') for update;
  if not found then raise insufficient_privilege;end if;
  insert into private.section_access(organization_id,user_id,sections,changed_by) values(p_org,target,p_sections,auth.uid())
  on conflict(organization_id,user_id) do update set sections=excluded.sections,changed_at=now(),changed_by=auth.uid();
 end if;
 return private.allowed_sections(p_org,target);
end $$;
revoke all on function public.office_sections(uuid,uuid,text[]) from public,anon;
grant execute on function public.office_sections(uuid,uuid,text[]) to authenticated;
do $$
declare r record;
begin
 for r in select * from (values ('clients','clientes'),('leads','leads'),('tasks','tarefas'),('cases','casos'),('case_documents','documentos'),('djen_notices','intimacoes'),('case_movements','intimacoes'),('djen_watches','intimacoes'),('judicial_preferences','intimacoes'),('personal_judicial_alerts','intimacoes'),('finance_entries','financeiro')) as t(tbl,area)
 loop
  execute format('create policy section_access on public.%I as restrictive for all to authenticated using (private.section_ok(organization_id,%L)) with check (private.section_ok(organization_id,%L))',r.tbl,r.area,r.area);
 end loop;
end $$;
create policy section_access on public.activity_logs as restrictive for select to authenticated using(private.section_ok(organization_id,case entity_type when 'clients' then 'clientes' when 'tasks' then 'tarefas' when 'cases' then 'casos' when 'leads' then 'leads' end));
create policy personal_deadlines on public.personal_judicial_alerts as restrictive for select to authenticated using(category<>'deadline' or private.section_ok(organization_id,'tarefas'));

-- The only read for sensitive fields is a single, explicit request for one client.
create function public.client_identity(p_org uuid,p_client uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare info jsonb;
begin
 if not (private.has_active_subscription(p_org) and private.section_ok(p_org,'clientes') and private.section_ok(p_org,'identidade')) then raise insufficient_privilege; end if;
 select jsonb_build_object('cpf',i.cpf,'rg',i.rg,'street',i.street,'neighborhood',i.neighborhood,'complement',i.complement,'cep',i.cep,'revision',c.updated_at)
 into strict info from public.clients c left join private.client_identity i on i.client_id=c.id and i.organization_id=c.organization_id where c.id=p_client and c.organization_id=p_org;
 return info;
end $$;
create function public.save_client_profile(p_org uuid,p_client uuid,p_form jsonb,p_revision timestamptz default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare cid uuid; n text:=trim(p_form->>'full_name'); ph text:=nullif(trim(p_form->>'phone'),''); em text:=nullif(lower(trim(p_form->>'email')),'');
 loc text:=nullif(trim(p_form->>'city'),''); uf text:=upper(nullif(trim(p_form->>'state'),''));
 tax text:=nullif(translate(trim(p_form->>'cpf'),'.-',''),''); zip text:=nullif(replace(trim(p_form->>'cep'),'-',''),'');
 i int; j int; s int;
begin
 if not (private.has_active_subscription(p_org) and private.section_ok(p_org,'clientes')) then raise insufficient_privilege;end if;
 if length(uf)<>2 or not (length(n) between 3 and 120) then raise invalid_parameter_value;end if;
 if p_client is null then
  insert into public.clients(organization_id,full_name,phone,email,city,state) values(p_org,n,ph,em,loc,uf) returning id into cid;
 else
  update public.clients set full_name=n,phone=ph,email=em,city=loc,state=uf
  where id=p_client and organization_id=p_org and updated_at=p_revision returning id into cid;
  if not found then raise exception 'Reabra a ficha' using errcode='40001';end if;
 end if;
 if p_form ?| array['cpf','rg','street','neighborhood','complement','cep'] then
  if not private.section_ok(p_org,'identidade') then raise insufficient_privilege;end if;
  if tax is not null then
   if tax !~ '^[0-9]{11}$' or tax=repeat(left(tax,1),11) then raise invalid_parameter_value;end if;
   for i in 10..11 loop
    s:=0;
    for j in 1..i-1 loop s:=s+substr(tax,j,1)::int*(i+1-j);end loop;
    if (s*10%11)%10<>substr(tax,i,1)::int then raise invalid_parameter_value;end if;
   end loop;
  end if;
  insert into private.client_identity(organization_id,client_id,cpf,rg,street,neighborhood,complement,cep)
  values(p_org,cid,tax,nullif(trim(p_form->>'rg'),''),nullif(trim(p_form->>'street'),''),nullif(trim(p_form->>'neighborhood'),''),nullif(trim(p_form->>'complement'),''),zip)
  on conflict(client_id) do update set cpf=excluded.cpf,rg=excluded.rg,street=excluded.street,neighborhood=excluded.neighborhood,complement=excluded.complement,cep=excluded.cep;
 end if;
 return cid;
end $$;
revoke all on function public.client_identity(uuid,uuid),public.save_client_profile(uuid,uuid,jsonb,timestamptz) from public,anon;
grant execute on function public.client_identity(uuid,uuid),public.save_client_profile(uuid,uuid,jsonb,timestamptz) to authenticated;
-- Protect operations implemented with definer rights as well as row policies.
CREATE OR REPLACE FUNCTION public.finalize_case_document_deletion(p_document_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_document public.case_documents%ROWTYPE;
  v_is_admin boolean;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_document
  FROM public.case_documents AS d
  WHERE d.id = p_document_id
  FOR UPDATE;
  IF FOUND AND NOT private.section_ok(v_document.organization_id,'documentos') THEN RAISE insufficient_privilege; END IF;

  -- Idempotent retry: a previously completed deletion is already finished.
  IF NOT FOUND THEN
    RETURN;
  END IF;

    v_is_admin := COALESCE(
    private.has_org_role(
      v_document.organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    ),
    false
  );

  IF v_document.status = 'available' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Only organization owners or admins may delete available documents'
      USING ERRCODE = '42501';
  END IF;

  IF v_document.status = 'pending'
    AND NOT v_is_admin
    AND NOT (
      v_document.uploaded_by = (SELECT auth.uid())
      AND private.is_org_member(v_document.organization_id)
    ) THEN
    RAISE EXCEPTION 'Not authorized to clean up this pending upload'
      USING ERRCODE = '42501';
  END IF;

  IF v_document.status NOT IN ('pending', 'available') THEN
    RAISE EXCEPTION 'Invalid document state' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'neka-case-documents'
      AND o.name = v_document.storage_path
  ) THEN
    RAISE EXCEPTION 'Storage object still exists; remove the file before deleting its metadata'
      USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.case_documents
  WHERE id = p_document_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.publish_case_document_upload(p_document_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_document public.case_documents%ROWTYPE;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_document
  FROM public.case_documents AS d
  WHERE d.id = p_document_id
    AND d.uploaded_by = (SELECT auth.uid())
    AND d.status = 'pending'
  FOR UPDATE;
  IF FOUND AND NOT private.section_ok(v_document.organization_id,'documentos') THEN RAISE insufficient_privilege; END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending document not found or not owned by current user'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_org_member(v_document.organization_id) THEN
    RAISE EXCEPTION 'Organization access denied' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'neka-case-documents'
      AND o.name = v_document.storage_path
      AND COALESCE(o.metadata ->> 'mimetype', '') = v_document.mime_type
      AND CASE
        WHEN COALESCE(o.metadata ->> 'size', '') ~ '^[0-9]+$'
          THEN (o.metadata ->> 'size')::bigint
        ELSE -1
      END = v_document.size_bytes
  ) THEN
    RAISE EXCEPTION 'Uploaded object is missing or its metadata does not match the document record'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.case_documents
  SET status = 'available'
  WHERE id = p_document_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.record_court_alert(p_org uuid, p_case uuid, p_npu text, p_day date, p_kind text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare affected integer; linked uuid[];
begin
 if not private.section_ok(p_org,'intimacoes') or not private.section_ok(p_org,'casos') then raise insufficient_privilege; end if;
  if not coalesce(private.has_active_subscription(p_org) and
    private.has_org_role(p_org,array['owner','admin','lawyer']::public.organization_role[]),false)
  then raise insufficient_privilege; end if;
  if p_case is null or p_npu is null or p_npu !~ '^[0-9]{20}$'
      or p_day is null or not isfinite(p_day)
      or p_day not between date '1900-01-01' and (now() at time zone 'America/Sao_Paulo')::date
      or p_kind is null or p_kind not in ('Juntada','Despacho','Decisão','Sentença','Audiência','Distribuição','Recurso','Remessa','Arquivamento','Outra movimentação')
  then raise exception 'invalid alert'; end if;
  if 98 - mod((left(p_npu,7) || substr(p_npu,10) || '00')::numeric,97) <> substr(p_npu,8,2)::int
  then raise exception 'invalid number'; end if;

  select array_agg(distinct id) into linked from (
    select c.id from public.cases c where c.organization_id=p_org
      and btrim(c.protocol_reference) ~ '^([0-9]{20}|[0-9]{7}-[0-9]{2}[.][0-9]{4}[.][0-9][.][0-9]{2}[.][0-9]{4})$'
      and translate(btrim(c.protocol_reference),'.-','')=p_npu
    union all
    select w.case_id from public.djen_watches w where w.organization_id=p_org
      and w.enabled and w.npu=p_npu
  ) candidates;
  if linked is distinct from array[p_case] then raise exception 'check case link'; end if;

  insert into public.case_movements(organization_id,case_id,provider,provider_id,movement_day,summary)
  values(p_org,p_case,'manual','push:' || p_npu || ':' || to_char(p_day,'YYYYMMDD') || ':' || p_kind,
    p_day,'Aviso por e-mail conferido · ' || p_kind)
  on conflict(organization_id,case_id,provider,provider_id) do nothing;
  get diagnostics affected = row_count;
  return affected = 1;
end $function$;
CREATE OR REPLACE FUNCTION public.register_case_check(p_org uuid, p_case uuid, p_source text, p_event text, p_day date, p_next date, p_request uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not private.section_ok(p_org,'intimacoes') or not private.section_ok(p_org,'casos') or (p_next is not null and not private.section_ok(p_org,'tarefas')) then raise insufficient_privilege; end if;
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
end $function$;
CREATE OR REPLACE FUNCTION public.schedule_djen_task(p_org uuid, p_source text, p_title text, p_date date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n public.djen_notices; t uuid; c uuid;
begin
 if not private.section_ok(p_org,'intimacoes') or not private.section_ok(p_org,'tarefas') then raise insufficient_privilege; end if;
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
end $function$;
CREATE OR REPLACE FUNCTION public.start_wa_pair(p_org uuid, p_phone text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare token uuid:=gen_random_uuid(); uid uuid:=auth.uid();
begin
 if not private.section_ok(p_org,'intimacoes') then raise insufficient_privilege; end if;
 if uid is null or private.has_active_subscription(p_org) is not true then raise insufficient_privilege;end if;
 if p_phone is null or p_phone !~ '^55[1-9][0-9]9[0-9]{8}$' then raise exception 'invalid phone';end if;
 insert into private.wa_contacts as w(organization_id,user_id,challenge,expected,expires_at)
 values(p_org,uid,sha256(convert_to(token::text,'UTF8')),sha256(convert_to(token::text||p_phone,'UTF8')),now()+interval '10 minutes')
 on conflict(organization_id,user_id) do update set challenge=excluded.challenge,expected=excluded.expected,expires_at=excluded.expires_at
 where w.phone is null and (w.expires_at is null or w.expires_at<now()+interval '9 minutes 30 seconds');
 if not found then raise exception 'pairing unavailable';end if;
 return token;
end $function$;
create table private.judicial_search_quota(uid uuid primary key references auth.users on delete cascade,next_at timestamptz not null);
alter table private.judicial_search_quota enable row level security;
revoke all on private.judicial_search_quota from public,anon,authenticated;
create function public.reserve_judicial_search(p_org uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.section_ok(p_org,'intimacoes') or private.has_active_subscription(p_org) is not true then raise insufficient_privilege;end if;
 insert into private.judicial_search_quota as q(uid,next_at) values(auth.uid(),now()+interval '30 seconds')
 on conflict(uid) do update set next_at=excluded.next_at where q.next_at<=now();
 return found;
end $$;
revoke all on function public.reserve_judicial_search(uuid) from public,anon;
grant execute on function public.reserve_judicial_search(uuid) to authenticated;
create or replace function public.office_trial(p_org uuid,p_start boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 expiry timestamptz;
begin
 if not private.is_org_member(p_org) then raise insufficient_privilege; end if;
 if private.is_internal(p_org) then return jsonb_build_object('state','internal');end if;
 select ends_at into expiry from private.office_trials where organization_id=p_org;
 if found then
   if (private.is_internal(p_org) or private.trial_active(p_org)) then return jsonb_build_object('state','trial','ends',expiry);end if;
   return jsonb_build_object('state','ended');
 end if;
 if not private.has_org_role(p_org,array['owner']::public.organization_role[])
 or not exists(select from auth.users where id=uid and email_confirmed_at is not null)
 or exists(select from private.office_trials where started_by=uid)
 or exists(select from public.billing_subscriptions where organization_id=p_org)
 then return jsonb_build_object('state','unavailable');end if;
 if p_start is not true then return jsonb_build_object('state','eligible');end if;
 insert into private.office_trials(organization_id,started_by) values(p_org,uid)
 on conflict do nothing returning ends_at into expiry;
 if not found then return jsonb_build_object('state','refresh');end if;
 return jsonb_build_object('state','trial','ends',expiry);
end $$;
revoke all on function public.office_trial(uuid,boolean) from public,anon;
grant execute on function public.office_trial(uuid,boolean) to authenticated;

CREATE OR REPLACE FUNCTION private.organization_member_limit(p_organization_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce((SELECT e.max_members
  FROM (
    SELECT s.plan_code
    FROM public.billing_subscriptions AS s
    WHERE s.organization_id = p_organization_id
      AND (
        s.status IN ('active', 'past_due')
        OR (s.status = 'canceled' AND s.cancel_at_period_end = true)
      )
      AND s.current_period_start IS NOT NULL
      AND s.current_period_end IS NOT NULL
      AND s.current_period_start <= pg_catalog.now()
      AND s.current_period_end > pg_catalog.now()
    ORDER BY s.current_period_start DESC, s.created_at DESC
    LIMIT 1
  ) AS current_subscription
  JOIN private.billing_plan_entitlements AS e
    ON e.plan_code = current_subscription.plan_code),case when (private.is_internal(p_organization_id) or private.trial_active(p_organization_id)) then 5 end);
$function$;
create or replace function public.claim_djen() returns table(watch_id uuid,token uuid,number_cnj text,bar_number text,bar_state text,start_day date,end_day date)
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
      and ((private.is_internal(v.organization_id) or private.trial_active(v.organization_id)) or exists (select 1 from public.billing_subscriptions s
        where s.organization_id=v.organization_id
        and (s.status in ('active','past_due') or (s.status='canceled' and s.cancel_at_period_end))
        and s.current_period_start <= now() and s.current_period_end > now()))
    order by v.due_at,v.id limit 1 for update of v skip locked;
  if not found then return; end if;
  update private.djen_gate set available_at = now()+interval '45 seconds';
  first_day := coalesce(w.through_day - 6,(w.created_at at time zone 'America/Sao_Paulo')::date - 13);
  token := gen_random_uuid();
  update public.djen_watches set lease=token,due_at=now()+interval '3 minutes' where id=w.id;
  return query select w.id, token, w.npu,w.oab,w.uf,first_day,least(today,first_day+13);
end $$;
create or replace function public.prepare_personal_deadlines() returns integer language plpgsql security definer set search_path='' as $$
declare total int;
begin
 insert into public.personal_judicial_alerts(organization_id,user_id,case_id,category,item)
 select t.organization_id,p.user_id,t.case_id,'deadline',t.id::text||'/'||t.due_date::text
 from public.tasks t join public.judicial_preferences p using(organization_id)
 left join public.djen_notices n on n.task_id=t.id and n.organization_id=t.organization_id
 where private.allowed_sections(t.organization_id,p.user_id) @> array['intimacoes','tarefas'] and p.notify_deadlines and (p.follow_all or t.case_id=any(p.case_ids))
 and (t.case_id is not null or n.task_id is not null) and not coalesce(n.canceled,false)
 and t.status in ('pending','in_progress') and t.due_date=(now() at time zone 'America/Sao_Paulo')::date+1
 and ((private.is_internal(t.organization_id) or private.trial_active(t.organization_id)) or exists(select from public.billing_subscriptions b where b.organization_id=t.organization_id
  and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
  and b.current_period_start<=now() and b.current_period_end>now()))
 on conflict do nothing;
 get diagnostics total=row_count;
 return total;
end $$;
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
  where 'intimacoes'=any(private.allowed_sections(o.organization_id,o.user_id))
   and (o.category<>'deadline' or 'tarefas'=any(private.allowed_sections(o.organization_id,o.user_id)))
   and o.state='pending' and o.channel=any(p_channels)
   and ((o.channel='email' and p.email_enabled) or (o.channel='whatsapp' and p.whatsapp_enabled))
   and ((private.is_internal(o.organization_id) or private.trial_active(o.organization_id)) or exists(select from public.billing_subscriptions b where b.organization_id=o.organization_id
    and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end))
    and b.current_period_start<=now() and b.current_period_end>now()))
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
