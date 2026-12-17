begin;
do $$
declare uid uuid:=gen_random_uuid(); org uuid; bid uuid; expires timestamptz;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values(uid,uid::text||'@example.test',now(),'{}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 org:=public.create_organization('QA installment');
 if has_function_privilege('authenticated','public.apply_annual_card(uuid,text,text)','execute') then raise exception 'privileges';end if;
 insert into public.billing_subscriptions(organization_id,provider,status,plan_code,checkout_stage,checkout_billing_type,amount_minor,card_parts,card_first_id,card_group_id)
 values(org,'asaas','pending','neka_annual','provider_linked','CREDIT_CARD',99700,12,'pay_qa','group_qa') returning id into bid;
 perform public.apply_annual_card(bid,'pay_qa','pending');
 if public.has_active_organization_subscription(org) then raise exception 'unpaid';end if;
 perform public.apply_annual_card(bid,'pay_qa','paid');
 if not public.has_active_organization_subscription(org) then raise exception 'missing';end if;
 select current_period_end into expires from public.billing_subscriptions where id=bid;
 if expires is distinct from now()+interval '1 year' then raise exception 'period';end if;
 update public.billing_subscriptions set current_period_end=expires-interval '1 day' where id=bid;
 perform public.apply_annual_card(bid,'pay_qa','paid');
 if (select current_period_end from public.billing_subscriptions where id=bid)<>expires-interval '1 day' then raise exception 'duplicate';end if;
 perform public.apply_annual_card(bid,'pay_qa','review');
 perform public.apply_annual_card(bid,'pay_qa','paid');
 if public.has_active_organization_subscription(org) then raise exception 'stale';end if;
end $$;
do $$
declare uid uuid:=gen_random_uuid(); org uuid; bid uuid; slot smallint;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values(uid,uid::text||'@example.test',now(),'{}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 org:=public.create_organization('QA founder card');
 insert into public.billing_subscriptions(organization_id,provider,status,plan_code,checkout_stage,checkout_billing_type,amount_minor,card_parts,card_first_id,card_group_id)
 values(org,'asaas','pending','neka_founder_annual','provider_linked','CREDIT_CARD',59700,12,'pay_qa_founder','group_qa_founder') returning id into bid;
 begin
  perform public.apply_annual_card(bid,'pay_qa_founder','paid');
  raise exception 'accepted unreserved founder';
 exception when raise_exception then
  if sqlerrm<>'Missing founder reservation' then raise;end if;
 end;
 slot:=public.reserve_neka_founder_slot(bid,org);
 if slot is null then raise exception 'no test slot';end if;
 perform public.apply_annual_card(bid,'pay_qa_founder','paid');
 if not public.has_active_organization_subscription(org) or not exists(
  select from public.billing_subscriptions where id=bid and founder_slot=slot and founder_slot_reserved_until is null
   and provider_subscription_id is null and current_period_end=now()+interval '1 year'
 ) then raise exception 'founder grant';end if;
 update public.billing_subscriptions set current_period_start=now()-interval '1 year',current_period_end=now() where id=bid;
 perform public.apply_annual_card(bid,'pay_qa_founder','paid');
 if public.has_active_organization_subscription(org) then raise exception 'unwanted renewal';end if;
end $$;
select true as card_tests;
rollback;
