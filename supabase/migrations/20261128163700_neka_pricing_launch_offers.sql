-- NEKA | Pricing metadata and limited founder offer
-- Additive migration: preserves existing subscription and payment records.

BEGIN;

ALTER TABLE public.billing_subscriptions
  ADD COLUMN IF NOT EXISTS renewal_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS intro_price_applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS offer_code text,
  ADD COLUMN IF NOT EXISTS founder_slot smallint;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'billing_subscriptions_renewal_amount_check'
      AND conrelid = 'public.billing_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.billing_subscriptions
      ADD CONSTRAINT billing_subscriptions_renewal_amount_check
      CHECK (renewal_amount_minor IS NULL OR renewal_amount_minor >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'billing_subscriptions_offer_code_check'
      AND conrelid = 'public.billing_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.billing_subscriptions
      ADD CONSTRAINT billing_subscriptions_offer_code_check
      CHECK (offer_code IS NULL OR offer_code IN ('monthly_launch', 'founder_annual'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'billing_subscriptions_founder_slot_check'
      AND conrelid = 'public.billing_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.billing_subscriptions
      ADD CONSTRAINT billing_subscriptions_founder_slot_check
      CHECK (founder_slot IS NULL OR founder_slot BETWEEN 1 AND 20);
  END IF;
END;
$constraints$;

-- A founder slot is unique and is not recycled after a paid founder plan.
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_founder_slot_uidx
  ON public.billing_subscriptions (founder_slot)
  WHERE founder_slot IS NOT NULL;

-- Atomically reserve one of the 20 founder slots for a pending subscription.
-- Only service_role can call this function. A slot remains reserved after the
-- Asaas subscription is created, preventing concurrent checkouts from overselling.
CREATE OR REPLACE FUNCTION public.reserve_neka_founder_slot(
  p_subscription_id uuid,
  p_organization_id uuid
)
RETURNS smallint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_slot smallint;
  v_updated integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('neka-founder-annual-v1', 0)
  );

  SELECT candidate.slot::smallint
    INTO v_slot
  FROM pg_catalog.generate_series(1, 20) AS candidate(slot)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.billing_subscriptions AS existing
    WHERE existing.founder_slot = candidate.slot
  )
  ORDER BY candidate.slot
  LIMIT 1;

  IF v_slot IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.billing_subscriptions
  SET founder_slot = v_slot,
      offer_code = 'founder_annual',
      updated_at = pg_catalog.now()
  WHERE id = p_subscription_id
    AND organization_id = p_organization_id
    AND provider = 'asaas'
    AND status = 'pending'
    AND founder_slot IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'Subscription is not eligible for founder reservation';
  END IF;

  RETURN v_slot;
END;
$function$;

REVOKE ALL ON FUNCTION public.reserve_neka_founder_slot(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_neka_founder_slot(uuid, uuid)
  TO service_role;

COMMENT ON COLUMN public.billing_subscriptions.amount_minor IS
  'Initial amount charged for this subscription; individual invoices are recorded in billing_payments.';
COMMENT ON COLUMN public.billing_subscriptions.renewal_amount_minor IS
  'Recurring amount after any introductory price has been successfully applied.';
COMMENT ON COLUMN public.billing_subscriptions.intro_price_applied_at IS
  'Timestamp when the provider recurrence was changed from introductory to renewal price.';
COMMENT ON COLUMN public.billing_subscriptions.offer_code IS
  'Server-assigned commercial offer: monthly_launch or founder_annual.';
COMMENT ON COLUMN public.billing_subscriptions.founder_slot IS
  'Unique NEKA founder offer reservation, limited to slots 1 through 20.';

COMMIT;
