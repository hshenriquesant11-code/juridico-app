-- ============================================================
-- NEKA | Durable Asaas checkout reconciliation
-- Preserve ambiguous provider operations and serialize retries.
-- Apply to STAGING before deploying create-asaas-subscription.
-- ============================================================

ALTER TABLE public.billing_subscriptions
  ADD COLUMN IF NOT EXISTS checkout_stage text,
  ADD COLUMN IF NOT EXISTS checkout_billing_type text,
  ADD COLUMN IF NOT EXISTS checkout_lease_token uuid,
  ADD COLUMN IF NOT EXISTS checkout_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS checkout_last_error text;

-- Older versions could cancel the local row when a provider POST timed out
-- before returning an ID. Pending and canceled rows without a provider link
-- are therefore quarantined until their stable externalReference is checked.
UPDATE public.billing_subscriptions
SET checkout_stage = CASE
  WHEN provider_subscription_id IS NOT NULL THEN 'provider_linked'
  WHEN status IN ('pending', 'canceled') THEN 'manual_review'
  ELSE 'created'
END
WHERE checkout_stage IS NULL;

ALTER TABLE public.billing_subscriptions
  ALTER COLUMN checkout_stage SET DEFAULT 'created',
  ALTER COLUMN checkout_stage SET NOT NULL;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'billing_subscriptions_checkout_stage_check'
      AND conrelid = 'public.billing_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.billing_subscriptions
      ADD CONSTRAINT billing_subscriptions_checkout_stage_check
      CHECK (checkout_stage IN (
        'created',
        'customer_create_started',
        'customer_linked',
        'subscription_create_started',
        'provider_linked',
        'manual_review'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'billing_subscriptions_checkout_billing_type_check'
      AND conrelid = 'public.billing_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.billing_subscriptions
      ADD CONSTRAINT billing_subscriptions_checkout_billing_type_check
      CHECK (
        checkout_billing_type IS NULL OR
        checkout_billing_type IN ('UNDEFINED', 'PIX', 'BOLETO')
      );
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS billing_subscriptions_checkout_recovery_idx
  ON public.billing_subscriptions (checkout_stage, checkout_lease_until)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS billing_subscriptions_manual_review_org_idx
  ON public.billing_subscriptions (organization_id, created_at DESC)
  WHERE checkout_stage = 'manual_review';

CREATE OR REPLACE FUNCTION public.claim_neka_billing_checkout_attempt(
  p_subscription_id uuid,
  p_lease_token uuid
)
RETURNS TABLE(id uuid, checkout_stage text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  UPDATE public.billing_subscriptions AS subscription
  SET
    checkout_lease_token = p_lease_token,
    checkout_lease_until = now() + interval '3 minutes',
    updated_at = now()
  WHERE subscription.id = p_subscription_id
    AND subscription.status = 'pending'
    AND (
      subscription.checkout_lease_until IS NULL OR
      subscription.checkout_lease_until <= now()
    )
  RETURNING subscription.id, subscription.checkout_stage;
$function$;

REVOKE ALL ON FUNCTION public.claim_neka_billing_checkout_attempt(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_neka_billing_checkout_attempt(uuid, uuid)
  TO service_role;

COMMENT ON COLUMN public.billing_subscriptions.checkout_stage IS
  'Durable Asaas checkout step. Ambiguous remote POST outcomes are reconciled before any retry.';

COMMENT ON COLUMN public.billing_subscriptions.checkout_lease_until IS
  'Short processing lease preventing concurrent checkout recovery attempts.';

COMMENT ON FUNCTION public.claim_neka_billing_checkout_attempt(uuid, uuid) IS
  'Atomically grants a service-role checkout recovery lease for an expired pending attempt.';
