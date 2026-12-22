create table private.nia_usage (
 kind text not null check(kind in ('user','office')),
 subject uuid not null, day_key date not null, calls integer not null,
 last_call timestamptz not null, primary key(kind,subject)
);
alter table private.nia_usage enable row level security;
revoke all on private.nia_usage from public,anon,authenticated,service_role;

create function neka_guard.nia_help(p_org uuid,p_topic text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 answer text;
 used integer;
begin
 if u is null or p_org is null or octet_length(p_topic)>32 then raise insufficient_privilege; end if;
 answer:=case p_topic
 when 'tarefas' then 'Em Tarefas, selecione Nova tarefa, informe o título e confira a data antes de salvar.'
 when 'documentos' then 'Abra Documentos e procure o arquivo pelo nome. Confira o caso relacionado antes de abrir.'
 when 'clientes' then 'Em Clientes, procure o cadastro existente antes de incluir uma nova pessoa.'
 when 'leads' then 'Em Leads, abra Novo lead. Registre a origem do contato e confira os dados antes de salvar.'
 when 'casos' then 'Em Casos, localize o caso e confira o cliente vinculado e a etapa atual.'
 when 'intimacoes' then 'Abra Intimações e confira a publicação na fonte oficial antes de registrar um prazo.'
 when 'financeiro' then 'Abra Financeiro e confira o período selecionado antes de revisar as entradas e saídas.'
 end;
 if answer is null or private.has_active_subscription(p_org) is not true
 or private.section_ok(p_org,p_topic) is not true then raise insufficient_privilege; end if;
 -- Updates lock rows in a fixed order. A blocked office rolls back the user counter.
 begin
 insert into private.nia_usage as t values('user',u,today,1,statement_timestamp())
 on conflict(kind,subject) do update set day_key=today,
 calls=case when t.day_key=today then t.calls+1 else 1 end,last_call=statement_timestamp()
 where (t.day_key<today or (t.day_key=today and t.calls<10))
 and t.last_call<=statement_timestamp()-interval '15 seconds'
 returning calls into used;
 if not found then return jsonb_build_object('limit','user');end if;
 insert into private.nia_usage as t values('office',p_org,today,1,statement_timestamp())
 on conflict(kind,subject) do update set day_key=today,
 calls=case when t.day_key=today then t.calls+1 else 1 end,last_call=statement_timestamp()
 where t.day_key<today or (t.day_key=today and t.calls<50);
 if not found then raise sqlstate 'NIA01';end if;
 exception when sqlstate 'NIA01' then return jsonb_build_object('limit','office');
 end;
 return jsonb_build_object('answer',answer,'remaining',10-used);
end $$;
create function public.nia_help(p_org uuid,p_topic text) returns jsonb
language sql security invoker set search_path='' return neka_guard.nia_help($1,$2);
revoke all on function neka_guard.nia_help(uuid,text) from public,anon,service_role;
grant execute on function neka_guard.nia_help(uuid,text) to authenticated;
revoke all on function public.nia_help(uuid,text) from public,anon,service_role;
grant execute on function public.nia_help(uuid,text) to authenticated;
