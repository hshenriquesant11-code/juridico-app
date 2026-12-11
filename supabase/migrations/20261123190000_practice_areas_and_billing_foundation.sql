-- ============================================================
-- NEKA | FOUNDATION UPDATE
-- Configurable legal practice areas + subscription entitlement
-- Additive migration: does not replace the existing foundation.
-- ============================================================

-- 1. Shared catalog of legal practice areas.
CREATE TABLE public.practice_area_catalog (
  code text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT practice_area_catalog_code_format
    CHECK (code ~ '^[a-z][a-z0-9_]{1,59}$'),
  CONSTRAINT practice_area_catalog_name_length
    CHECK (char_length(btrim(name)) BETWEEN 2 AND 80)
);

INSERT INTO public.practice_area_catalog (code, name, description, sort_order)
VALUES
  ('previdenciario', 'Previdenciário', 'Benefícios, revisões, planejamento e demandas previdenciárias.', 10),
  ('trabalhista', 'Trabalhista', 'Demandas individuais e consultoria em Direito do Trabalho.', 20),
  ('civil', 'Cível', 'Obrigações, contratos, responsabilidade civil e demandas cíveis.', 30),
  ('familia_sucessoes', 'Família e Sucessões', 'Família, inventários, partilhas e sucessões.', 40),
  ('consumidor', 'Consumidor', 'Relações de consumo e responsabilidade de fornecedores.', 50),
  ('empresarial', 'Empresarial', 'Societário, contratos empresariais e consultoria para empresas.', 60),
  ('tributario', 'Tributário', 'Consultoria e contencioso tributário.', 70),
  ('criminal', 'Criminal', 'Atuação consultiva e contenciosa em matéria criminal.', 80),
  ('imobiliario', 'Imobiliário', 'Contratos, regularização e conflitos imobiliários.', 90),
  ('administrativo', 'Administrativo', 'Relações com a Administração Pública e demandas administrativas.', 100),
  ('outros', 'Outras áreas', 'Área jurídica não listada no catálogo inicial.', 999)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    sort_order = EXCLUDED.sort_order;

REVOKE ALL ON TABLE public.practice_area_catalog
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.practice_area_catalog TO authenticated;
ALTER TABLE public.practice_area_catalog ENABLE ROW LEVEL SECURITY;

CREATE POLICY practice_area_catalog_select_active
  ON public.practice_area_catalog
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- 2. Areas enabled for each law firm/workspace.
CREATE TABLE public.organization_practice_areas (
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id)
    ON DELETE CASCADE,
  practice_area_code text NOT NULL
    REFERENCES public.practice_area_catalog(code)
    ON DELETE RESTRICT,
  enabled_by uuid
    REFERENCES auth.users(id)
    ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, practice_area_code)
);

CREATE INDEX organization_practice_areas_code_idx
  ON public.organization_practice_areas (practice_area_code, organization_id);
-- Automatically enable Previdenciário for every new organization.
CREATE OR REPLACE FUNCTION private.enable_default_practice_area()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.organization_practice_areas (
    organization_id,
    practice_area_code
  )
  VALUES (
    NEW.id,
    'previdenciario'
  )
  ON CONFLICT (organization_id, practice_area_code) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.enable_default_practice_area()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER organizations_enable_default_practice_area
  AFTER INSERT ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION private.enable_default_practice_area();

-- Enable Previdenciário for organizations that already exist.
INSERT INTO public.organization_practice_areas (
  organization_id,
  practice_area_code
)
SELECT
  id,
  'previdenciario'
FROM public.organizations
ON CONFLICT (organization_id, practice_area_code) DO NOTHING;
REVOKE ALL ON TABLE public.organization_practice_areas
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.organization_practice_areas
  TO authenticated;
ALTER TABLE public.organization_practice_areas ENABLE ROW LEVEL SECURITY;

CREATE POLICY organization_practice_areas_select_members
  ON public.organization_practice_areas
  FOR SELECT
  TO authenticated
  USING (private.is_org_member(organization_id));

CREATE POLICY organization_practice_areas_insert_admins
  ON public.organization_practice_areas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.has_org_role(
      organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    )
    AND enabled_by = (SELECT auth.uid())
  );

CREATE POLICY organization_practice_areas_delete_admins
  ON public.organization_practice_areas
  FOR DELETE
  TO authenticated
  USING (
    private.has_org_role(
      organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    )
  );

-- 3. Subscription state. Only trusted server-side billing code may write it.
-- Never accept payment status directly from the browser.
CREATE TABLE public.billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id)
    ON DELETE RESTRICT,
  provider text NOT NULL,
  provider_customer_id text,
  provider_subscription_id text,
  plan_code text NOT NULL,
  status text NOT NULL,
  currency text NOT NULL DEFAULT 'BRL',
  amount_minor bigint,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_subscriptions_provider_check
    CHECK (provider IN ('asaas', 'stripe', 'manual')),
  CONSTRAINT billing_subscriptions_status_check
    CHECK (status IN ('pending', 'active', 'past_due', 'canceled', 'expired', 'suspended')),
  CONSTRAINT billing_subscriptions_currency_check
    CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT billing_subscriptions_amount_check
    CHECK (amount_minor IS NULL OR amount_minor >= 0),
  CONSTRAINT billing_subscriptions_plan_code_check
    CHECK (char_length(btrim(plan_code)) BETWEEN 2 AND 80)
);

CREATE UNIQUE INDEX billing_subscriptions_provider_subscription_uidx
  ON public.billing_subscriptions (provider, provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;

CREATE INDEX billing_subscriptions_org_status_idx
  ON public.billing_subscriptions (organization_id, status, current_period_end DESC);

REVOKE ALL ON TABLE public.billing_subscriptions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.billing_subscriptions TO authenticated;
GRANT ALL ON TABLE public.billing_subscriptions TO service_role;
ALTER TABLE public.billing_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY billing_subscriptions_select_admins
  ON public.billing_subscriptions
  FOR SELECT
  TO authenticated
  USING (
    private.has_org_role(
      organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    )
  );

-- 4. Central entitlement check. A workspace is unlocked only while a
-- subscription is active and its paid period has not ended. No free trial
-- is granted by this function. Payment provider webhooks must update status.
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
        AND s.status = 'active'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > pg_catalog.now()
    );
$function$;

REVOKE ALL ON FUNCTION private.organization_has_paid_access(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.organization_has_paid_access(uuid)
  TO authenticated;

COMMENT ON TABLE public.organization_practice_areas IS
  'Áreas jurídicas habilitadas por escritório; casos futuros devem referenciar o catálogo.';
COMMENT ON TABLE public.billing_subscriptions IS
  'Estado de cobrança sincronizado exclusivamente por backend confiável/webhook; não escrever pelo frontend.';
COMMENT ON FUNCTION private.organization_has_paid_access(uuid) IS
  'Retorna true apenas para membro de organização com assinatura ativa e período vigente.';

-- IMPORTANT:
-- This migration establishes the data model and entitlement helper only.
-- It does NOT create checkout, payment-provider webhooks, login screens,
-- or operational CRUD. Do not advertise paid access enforcement until every
-- operational table has RLS policies using this helper and the provider
-- webhook has been deployed, authenticated, tested and monitored.
