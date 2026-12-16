-- Manual review only. The message body, sender, links and attachments never reach this function.
create function public.record_court_alert(p_org uuid,p_case uuid,p_npu text,p_day date,p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare affected integer; linked uuid[];
begin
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
end $$;
revoke all on function public.record_court_alert(uuid,uuid,text,date,text) from public, anon;
grant execute on function public.record_court_alert(uuid,uuid,text,date,text) to authenticated;
