-- NEKA | Introductory prices, recurring price reconciliation and founder reservation expiry
-- Additive migration. Preserves existing billing history and subscription records.

BEGIN;

ALTER TABLE public.billing_subscriptions
  ADD COLUMN IF NOT EXISTS intro_payment_id text,
  ADD COLUMN IF NOT EXISTS founder_slot_reserved_until timestamptz;

-- A payment can only be the introductory invoice for one NEKA subscription.
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_intro_payment_uidx
  ON public.billing_subscriptions (provider, intro_payment_id)
  WHERE intro_payment_id IS NOT NULL;

-- Give any founder checkouts created by the earlier migration a 24-hour
-- reservation window. Successfully paid founder subscriptions are not changed.
UPDATE public.billing_subscriptions
SET founder_slot = NULL,
    offer_code = NULL,
    founder_slot_reserved_until = NULL,
    updated_at = pg_catalog.now()
WHERE founder_slot IS NOT NULL
  AND offer_code = 'founder_annual'
  AND status IN ('canceled', 'expired')
  AND intro_price_applied_at IS NULL;

UPDATE public.billing_subscriptions
SET founder_slot_reserved_until = pg_catalog.now() + interval '24 hours',
    updated_at = pg_catalog.now()
WHERE founder_slot IS NOT NULL
  AND offer_code = 'founder_annual'
  AND status = 'pending'
  AND intro_price_applied_at IS NULL
  AND founder_slot_reserved_until IS NULL;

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
      founder_slot_reserved_until = pg_catalog.now() + interval '24 hours',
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

COMMENT ON COLUMN public.billing_subscriptions.intro_payment_id IS
  'Asaas payment ID that successfully settled the introductory price; used to make webhook retries idempotent.';
COMMENT ON COLUMN public.billing_subscriptions.founder_slot_reserved_until IS
  '24-hour expiry for an unpaid founder checkout reservation. Cleared after first payment confirmation.';

NOTIFY pgrst, 'reload schema';

COMMIT;
