-- Only enabled by the sandbox checkout handler. An installment is not an Asaas subscription.
alter table public.billing_subscriptions
 drop constraint billing_subscriptions_checkout_billing_type_check,
 add constraint billing_subscriptions_checkout_billing_type_check check(checkout_billing_type in ('UNDEFINED','PIX','BOLETO','CREDIT_CARD')),
 add column card_parts int,
 add column card_first_id text unique,
 add column card_group_id text unique,
 add constraint annual_card_consistency check (
   (card_parts is null and card_first_id is null and card_group_id is null) or
   (checkout_billing_type is not distinct from 'CREDIT_CARD' and card_parts is not null and card_parts between 1 and 12
   and plan_code in ('neka_annual','neka_founder_annual') and provider_subscription_id is null
   and ((card_first_id is null and card_group_id is null) or (card_first_id is not null and (card_parts=1)=(card_group_id is null))))
 );
-- Lock the order for all of its events. Never roll a paid year forward on a later payout.
create function public.apply_annual_card(p_id uuid,p_first text,p_state text)
 returns void language plpgsql security definer set search_path='' as $$
declare b public.billing_subscriptions;
begin
 select * into strict b from public.billing_subscriptions where id=p_id and card_parts is not null and card_first_id=p_first for update;
 if p_state='review' and b.status in ('active','pending') then
  update public.billing_subscriptions set status='suspended',checkout_stage='manual_review',cancel_at_period_end=false,updated_at=now() where id=p_id;
 elsif p_state='paid' and b.status='pending' and b.current_period_start is null and b.checkout_stage='provider_linked' then
  if b.plan_code='neka_founder_annual' and b.founder_slot is null then raise exception 'Missing founder reservation';end if;
  update public.billing_subscriptions set status='active',current_period_start=now(),
    current_period_end=((now() at time zone 'America/Sao_Paulo')+interval '1 year') at time zone 'America/Sao_Paulo',
    intro_price_applied_at=now(),intro_payment_id=p_first,founder_slot_reserved_until=null,updated_at=now()
   where id=p_id;
 elsif p_state not in ('review','paid','pending') then raise invalid_parameter_value;
 end if;
end $$;
revoke all on function public.apply_annual_card(uuid,text,text) from public,anon,authenticated;
grant execute on function public.apply_annual_card(uuid,text,text) to service_role;
