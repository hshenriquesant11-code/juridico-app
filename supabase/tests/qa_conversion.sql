-- Disposable database only. Includes both sides of sign-up, no sent messages.
begin;
select set_config('qa.visit',gen_random_uuid()::text,true);
select set_config('qa.user',gen_random_uuid()::text,true);
select set_config('qa.other',gen_random_uuid()::text,true);
set local role anon;
do $$
declare v uuid:=current_setting('qa.visit')::uuid;
begin
  if has_function_privilege('anon','public.link_site_signup(uuid)','execute')
     or has_table_privilege('neka_metrics.visits','SELECT')
     or has_table_privilege('neka_metrics.visits','INSERT')
  then raise exception 'Unexpected anonymous access';end if;
  perform public.record_site_event(gen_random_uuid(),'direto','visit');
  perform set_config('request.headers','{"origin":"https://nekajuridico.com.br"}',true);
  perform public.record_site_event(gen_random_uuid(),'not allowed','visit');
  perform public.record_site_event(gen_random_uuid(),'direto','paid');
  perform public.record_site_event(v,'instagram_direct','demo');
  perform public.record_site_event(v,'instagram_direct','visit');
  perform public.record_site_event(v,'instagram_direct','demo');
  perform public.record_site_event(v,'instagram_direct','signup_click');
  perform public.record_site_event(v,'instagram_direct','signup_click');
  perform public.record_site_event(v,'whatsapp','visit');
end $$;
reset role;
do $$
declare u uuid:=current_setting('qa.user')::uuid; old_user uuid:=current_setting('qa.other')::uuid;
begin
  if (select count(*) from neka_metrics.visits)<>1 then raise exception 'duplicate or invalid input';end if;
  insert into auth.users(id,email,email_confirmed_at,created_at,raw_user_meta_data)
  values (u,'synthetic@example.test',null,now(),'{}'),
         (old_user,'old@example.test',now()-interval '1 day',now()-interval '2 days','{}');
  perform set_config('request.jwt.claim.sub',u::text,true);
end $$;
set local role authenticated;
do $$
declare v uuid:=current_setting('qa.visit')::uuid;
begin
  if has_function_privilege('authenticated','public.record_site_event(uuid,text,text)','execute')
    or has_table_privilege('private.neka_conversoes','select')
    or has_table_privilege('neka_metrics.visits','update')
  then raise exception 'unexpected reporting access';end if;
  perform public.link_site_signup(v);
  perform set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
  perform public.link_site_signup(v);
end $$;
reset role;
do $$
begin
  if exists(select from neka_metrics.visits where signup_id is not null)
    then raise exception 'wrong account linked';end if;
  update auth.users set email_confirmed_at=now() where id=current_setting('qa.user')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('qa.user'),true);
end $$;
set local role authenticated;
do $$
declare v uuid:=current_setting('qa.visit')::uuid; org uuid;
begin
  perform public.link_site_signup(v);
  perform public.link_site_signup(v);
  org:=public.create_organization('QA Funil');
  perform set_config('qa.org',org::text,true);
  perform public.office_trial(org,true);
  insert into public.tasks(organization_id,title) values(org,'Retorno fictício'),(org,'Segunda tarefa');
end $$;
reset role;
do $$
declare f record; org uuid:=current_setting('qa.org')::uuid; bid uuid;
begin
  select * into strict f from private.neka_conversoes where origem='instagram_direct';
  if (f.visitas,f.demonstracoes,f.cliques_cadastro,f.cadastros,f.confirmados,f.escritorios_criados,
      f.testes_ativados,f.primeiro_uso,f.primeira_tarefa,f.assinaturas_pagas)
    is distinct from (1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,0::bigint)
    then raise exception 'cohort mismatch %',f;end if;
  insert into public.billing_subscriptions(organization_id,provider,status,plan_code,current_period_start,current_period_end)
    values(org,'asaas','active','neka_monthly',now(),now()+interval '1 month') returning id into bid;
  insert into public.billing_payments(organization_id,billing_subscription_id,provider_payment_id,status,amount_minor,provider_customer_id,last_event_type)
    values(org,bid,'qa-payment-A','PENDING',5990,'cus_qa','PAYMENT_CREATED'),(org,bid,'qa-payment-B','PENDING',5990,'cus_qa','PAYMENT_CREATED');
  if exists(select from private.neka_conversoes where assinaturas_pagas>0) then raise exception 'unpaid';end if;
  update public.billing_payments set status='CONFIRMED' where organization_id=org;
  if not exists(select from private.neka_conversoes where origem='instagram_direct' and assinaturas_pagas=1 and testes_convertidos=1)
    then raise exception 'two payments must count once';end if;
  update public.billing_subscriptions set current_period_start=now()-interval '5 days' where id=bid;
  if not exists(select from private.neka_conversoes where origem='instagram_direct' and assinaturas_pagas=1 and testes_convertidos=0)
    then raise exception 'direct sale';end if;
  update public.billing_payments set status='REFUNDED' where organization_id=org;
  if exists(select from private.neka_conversoes where assinaturas_pagas>0) then raise exception 'refunded';end if;
  if public.site_funnel(org) is not null then raise exception 'customer dashboard'; end if;
  insert into private.internal_offices(organization_id,owner_id) values(org,current_setting('qa.user')::uuid);
  if public.site_funnel(org) is not null then raise exception 'internal role alone'; end if;
  insert into neka_metrics.report_owners select organization_id,owner_id from private.internal_offices;
  if jsonb_typeof(public.site_funnel(org)) is distinct from 'array' then raise exception 'missing dashboard';end if;
  if public.site_funnel(gen_random_uuid()) is not null then raise exception 'wrong office';end if;
  perform set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
  if public.site_funnel(org) is not null then raise exception 'wrong owner';end if;
  if exists(select from private.neka_conversoes where origem='instagram_direct') then raise exception 'internal';end if;
end $$;
rollback;
