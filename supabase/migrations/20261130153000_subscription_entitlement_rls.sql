-- NEKA | Subscription-based operational access
-- Additive and scoped to authenticated users. Existing organization membership
-- and role policies remain in place; these restrictive policies add the
-- subscription entitlement requirement as an additional AND condition.

CREATE OR REPLACE FUNCTION private.has_active_subscription(
  p_organization_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    private.is_org_member(p_organization_id)
    AND EXISTS (
      SELECT 1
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
    );
$function$;

COMMENT ON FUNCTION private.has_active_subscription(uuid) IS
  'Returns true only for a member of an organization with an active, grace-period, or canceled-but-paid-through subscription period.';

REVOKE ALL ON FUNCTION private.has_active_subscription(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.has_active_subscription(uuid) FROM anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_active_subscription(uuid) TO authenticated;

-- Safe, minimal RPC for the frontend route guard. It returns only a boolean
-- and the underlying function verifies that the caller belongs to the org.
CREATE OR REPLACE FUNCTION public.has_active_organization_subscription(
  p_organization_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.has_active_subscription(p_organization_id);
$function$;

COMMENT ON FUNCTION public.has_active_organization_subscription(uuid) IS
  'Returns only the current caller organization subscription entitlement; non-members always receive false.';

REVOKE ALL ON FUNCTION public.has_active_organization_subscription(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_active_organization_subscription(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_active_organization_subscription(uuid) TO authenticated;

-- Preserve the existing permissive membership/role policies and require a
-- valid paid period in addition. A canceled subscription retains access only
-- through its already-paid current_period_end. Suspended/expired/pending rows
-- do not grant operational access.

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS leads_active_subscription_required ON public.leads;
CREATE POLICY leads_active_subscription_required
  ON public.leads
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.has_active_subscription(organization_id))
  WITH CHECK (private.has_active_subscription(organization_id));

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS clients_active_subscription_required ON public.clients;
CREATE POLICY clients_active_subscription_required
  ON public.clients
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.has_active_subscription(organization_id))
  WITH CHECK (private.has_active_subscription(organization_id));

ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cases_active_subscription_required ON public.cases;
CREATE POLICY cases_active_subscription_required
  ON public.cases
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.has_active_subscription(organization_id))
  WITH CHECK (private.has_active_subscription(organization_id));

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tasks_active_subscription_required ON public.tasks;
CREATE POLICY tasks_active_subscription_required
  ON public.tasks
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.has_active_subscription(organization_id))
  WITH CHECK (private.has_active_subscription(organization_id));

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS activity_logs_active_subscription_required ON public.activity_logs;
CREATE POLICY activity_logs_active_subscription_required
  ON public.activity_logs
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.has_active_subscription(organization_id))
  WITH CHECK (private.has_active_subscription(organization_id));