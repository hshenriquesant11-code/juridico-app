-- ============================================================
-- NEKA | Asaas billing foundation (monthly + annual)
-- Additive migration. Does not alter existing auth or tenant data.
-- ============================================================

-- One provider customer per organization. This mapping is private to the
-- service role; customer identifiers are never writable from the browser.
CREATE TABLE public.billing_customers (
  organization_id uuid PRIMARY KEY
    REFERENCES public.organizations(id)
    ON DELETE RESTRICT,
  provider text NOT NULL DEFAULT 'asaas'
    CHECK (provider = 'asaas'),
  provider_customer_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE public.billing_customers
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.billing_customers TO service_role;
ALTER TABLE public.billing_customers ENABLE ROW LEVEL SECURITY;

-- Store only the minimum metadata needed to deduplicate and audit provider
-- notifications. Do not persist the complete Asaas payload (data minimization).
CREATE TABLE public.billing_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'asaas'
    CHECK (provider = 'asaas'),
  provider_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  provider_resource_id text,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'processed', 'failed')),
  attempts integer NOT NULL DEFAULT 1
    CHECK (attempts >= 1),
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_webhook_event_type_length
    CHECK (char_length(event_type) BETWEEN 2 AND 120),
  CONSTRAINT billing_webhook_last_error_length
    CHECK (last_error IS NULL OR char_length(last_error) <= 1000)
);

REVOKE ALL ON TABLE public.billing_webhook_events
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.billing_webhook_events TO service_role;
ALTER TABLE public.billing_webhook_events ENABLE ROW LEVEL SECURITY;

-- Prevent accidental duplicate active/pending subscriptions for one workspace.
-- A past_due subscription remains the single current subscription until it is
-- paid, canceled, expired or manually reconciled.
CREATE UNIQUE INDEX billing_subscriptions_one_current_per_org_uidx
  ON public.billing_subscriptions (organization_id)
  WHERE status IN ('pending', 'active', 'past_due');

-- Fail closed: a subscription with no known paid-through date must not unlock
-- the workspace indefinitely.
CREATE OR REPLACE FUNCTION private.organization_has_paid_access(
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
        AND s.provider = 'asaas'
        AND s.status = 'active'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > pg_catalog.now()
    );
$function$;

REVOKE ALL ON FUNCTION private.organization_has_paid_access(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.organization_has_paid_access(uuid)
  TO authenticated;

COMMENT ON TABLE public.billing_customers IS
  'Mapeamento privado entre organização NEKA e cliente Asaas; acesso somente via backend confiável.';
COMMENT ON TABLE public.billing_webhook_events IS
  'Metadados mínimos de webhooks Asaas para idempotência e auditoria; sem payload completo.';
COMMENT ON FUNCTION private.organization_has_paid_access(uuid) IS
  'Libera acesso somente a membro de organização com assinatura Asaas ativa e data de cobertura conhecida e vigente.';

-- IMPORTANTE: esta migration não ativa cobrança por si só. Checkout, webhook,
-- configuração de secrets, policies de todas as tabelas operacionais e testes
-- reais no Sandbox continuam obrigatórios antes de qualquer dado jurídico real.
