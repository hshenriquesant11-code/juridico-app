-- ============================================================
-- NEKA | Durable Asaas webhook queue + billing payment history
-- Additive migration. Does not alter existing subscriptions or customers.
-- Stores only minimum billing metadata; never stores full webhook payloads.
-- ============================================================

ALTER TABLE public.billing_webhook_events
  DROP CONSTRAINT IF EXISTS billing_webhook_events_status_check;

ALTER TABLE public.billing_webhook_events
  ADD CONSTRAINT billing_webhook_events_status_check
  CHECK (status IN ('pending', 'processing', 'processed', 'failed', 'ignored'));

ALTER TABLE public.billing_webhook_events
  ALTER COLUMN status SET DEFAULT 'pending';

ALTER TABLE public.billing_webhook_events
  DROP CONSTRAINT IF EXISTS billing_webhook_events_attempts_check;

ALTER TABLE public.billing_webhook_events
  ALTER COLUMN attempts SET DEFAULT 0;

ALTER TABLE public.billing_webhook_events
  ADD CONSTRAINT billing_webhook_events_attempts_check
  CHECK (attempts >= 0);

ALTER TABLE public.billing_webhook_events
  ADD COLUMN IF NOT EXISTS provider_subscription_id text,
  ADD COLUMN IF NOT EXISTS provider_payment_id text,
  ADD COLUMN IF NOT EXISTS external_reference text,
  ADD COLUMN IF NOT EXISTS provider_customer_id text,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

CREATE INDEX IF NOT EXISTS billing_webhook_events_queue_idx
  ON public.billing_webhook_events (next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed', 'processing');

-- The composite key guarantees that each payment's subscription belongs
-- to the same organization recorded on the payment.
ALTER TABLE public.billing_subscriptions
  ADD CONSTRAINT billing_subscriptions_id_organization_id_key
  UNIQUE (id, organization_id);

-- Private record of each Asaas invoice associated with a NEKA subscription.
CREATE TABLE public.billing_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE RESTRICT,
  billing_subscription_id uuid NOT NULL,
  provider text NOT NULL DEFAULT 'asaas'
    CHECK (provider = 'asaas'),
  provider_payment_id text NOT NULL,
  provider_customer_id text NOT NULL,
  status text NOT NULL,
  billing_type text,
  amount_minor bigint NOT NULL,
  net_amount_minor bigint,
  original_amount_minor bigint,
  due_date date,
  payment_date date,
  last_event_type text NOT NULL,
  chargeback_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_payments_provider_payment_key
    UNIQUE (provider, provider_payment_id),
  CONSTRAINT billing_payments_subscription_org_fk
    FOREIGN KEY (billing_subscription_id, organization_id)
    REFERENCES public.billing_subscriptions (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT billing_payments_status_length
    CHECK (char_length(btrim(status)) BETWEEN 2 AND 80),
  CONSTRAINT billing_payments_billing_type_length
    CHECK (billing_type IS NULL OR char_length(billing_type) <= 50),
  CONSTRAINT billing_payments_amount_check
    CHECK (amount_minor >= 0),
  CONSTRAINT billing_payments_net_amount_check
    CHECK (net_amount_minor IS NULL OR net_amount_minor >= 0),
  CONSTRAINT billing_payments_original_amount_check
    CHECK (original_amount_minor IS NULL OR original_amount_minor >= 0),
  CONSTRAINT billing_payments_event_type_length
    CHECK (char_length(last_event_type) BETWEEN 2 AND 120),
  CONSTRAINT billing_payments_chargeback_status_length
    CHECK (chargeback_status IS NULL OR char_length(chargeback_status) <= 60)
);

CREATE INDEX billing_payments_org_created_idx
  ON public.billing_payments (organization_id, created_at DESC);

CREATE INDEX billing_payments_subscription_due_idx
  ON public.billing_payments (billing_subscription_id, due_date DESC);

REVOKE ALL ON TABLE public.billing_payments
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.billing_payments TO authenticated;
GRANT ALL ON TABLE public.billing_payments TO service_role;
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY billing_payments_select_admins
  ON public.billing_payments
  FOR SELECT
  TO authenticated
  USING (
    private.has_org_role(
      organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    )
  );

COMMENT ON TABLE public.billing_payments IS
  'Histórico mínimo de cobranças de assinaturas NEKA. Escrita exclusiva do backend confiável.';

-- Claim events atomically. A ten-minute lease permits recovery after worker crashes.
-- The batch is capped at ten to keep execution comfortably below the lease.
CREATE OR REPLACE FUNCTION public.claim_asaas_webhook_events(
  p_limit integer DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  provider_event_id text,
  event_type text,
  provider_resource_id text,
  provider_subscription_id text,
  provider_payment_id text,
  external_reference text,
  provider_customer_id text,
  attempts integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Stop retrying stale jobs that exhausted all attempts before a worker crash.
  -- Keep them visible as failed instead of leaving them permanently processing.
  UPDATE public.billing_webhook_events AS e
  SET status = 'failed',
      locked_at = NULL,
      next_attempt_at = NULL,
      last_error = COALESCE(
        e.last_error,
        'Worker interrompido após esgotar as 12 tentativas.'
      )
  WHERE e.status = 'processing'
    AND e.attempts >= 12
    AND (
      e.locked_at IS NULL
      OR e.locked_at < pg_catalog.now() - interval '10 minutes'
    );

  RETURN QUERY
  WITH candidates AS (
    SELECT e.id
    FROM public.billing_webhook_events AS e
    WHERE e.attempts < 12
      AND (
        (
          e.status IN ('pending', 'failed')
          AND e.next_attempt_at IS NOT NULL
          AND e.next_attempt_at <= pg_catalog.now()
        )
        OR (
          e.status = 'processing'
          AND (
            e.locked_at IS NULL
            OR e.locked_at < pg_catalog.now() - interval '10 minutes'
          )
        )
      )
    ORDER BY e.next_attempt_at NULLS FIRST, e.created_at
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 10))
    FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.billing_webhook_events AS e
    SET status = 'processing',
        attempts = e.attempts + 1,
        locked_at = pg_catalog.now(),
        last_error = NULL
    FROM candidates AS c
    WHERE e.id = c.id
    RETURNING
      e.id,
      e.provider_event_id,
      e.event_type,
      e.provider_resource_id,
      e.provider_subscription_id,
      e.provider_payment_id,
      e.external_reference,
      e.provider_customer_id,
      e.attempts
  )
  SELECT
    claimed.id,
    claimed.provider_event_id,
    claimed.event_type,
    claimed.provider_resource_id,
    claimed.provider_subscription_id,
    claimed.provider_payment_id,
    claimed.external_reference,
    claimed.provider_customer_id,
    claimed.attempts
  FROM claimed;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_asaas_webhook_events(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_asaas_webhook_events(integer)
  TO service_role;

COMMENT ON TABLE public.billing_webhook_events IS
  'Fila durável de eventos Asaas. Armazena somente identificadores mínimos, sem payload completo.';
COMMENT ON FUNCTION public.claim_asaas_webhook_events(integer) IS
  'Reserva eventos Asaas pendentes/falhos de forma atômica para processamento exclusivo pela service_role.';
