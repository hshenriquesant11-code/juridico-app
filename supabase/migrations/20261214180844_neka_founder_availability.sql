-- Reservations count until the same slot becomes available to reserve_neka_founder_slot.
-- Only a scalar is shared. No client receives billing rows from other offices.
create function private.neka_founder_availability(p_organization_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select case when private.has_org_role(p_organization_id, array['owner','admin']::public.organization_role[])
    then (select greatest(0, 20 - count(*))::integer
          from public.billing_subscriptions where founder_slot is not null)
    else null end;
$$;
revoke all on function private.neka_founder_availability(uuid) from public, anon;
grant execute on function private.neka_founder_availability(uuid) to authenticated;

create function public.neka_founder_availability(p_organization_id uuid)
returns integer language sql stable security invoker set search_path = ''
as $$
  select private.neka_founder_availability(p_organization_id);
$$;
revoke all on function public.neka_founder_availability(uuid) from public, anon;
grant execute on function public.neka_founder_availability(uuid) to authenticated;
