-- Read-only regression check for tables reserved for backend operations.
do $$
declare
  rel regclass;
  role_name text;
begin
  foreach rel in array array[
    'public.billing_customers'::regclass, 'public.billing_webhook_events',
    'public.organization_invitations', 'neka_guard.team_invitation_emails',
    'neka_metrics.visits', 'neka_metrics.report_owners',
    'private.section_access', 'private.billing_plan_entitlements',
    'private.office_trials', 'private.judicial_search_quota',
    'private.internal_offices', 'private.wa_contacts',
    'private.client_identity', 'private.nia_usage'
  ] loop
    if not (select relrowsecurity from pg_class where oid=rel) then
      raise exception 'Missing RLS on %',rel;
    end if;
    foreach role_name in array array['anon','authenticated'] loop
      if has_table_privilege(role_name,rel,'select,insert,update,delete,truncate,references,trigger')
        or has_any_column_privilege(role_name,rel,'select,insert,update,references') then
        raise exception 'Unexpected grant for % on %',role_name,rel;
      end if;
    end loop;
  end loop;
end $$;
