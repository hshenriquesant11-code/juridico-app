-- ============================================================
-- NEKA | SPRINT 02 — Operational core
-- Leads, clients, cases, tasks and minimal audit trail.
-- Depends on:
--   20261122180210_foundation_multi_tenant.sql
--   20261123190000_practice_areas_and_billing_foundation.sql
--
-- This migration is additive. It does not enable paid-access gating,
-- Asaas checkout, document storage, or any sensitive identifiers.
-- ============================================================

-- 1. LEADS
CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text,
  email text,
  benefit_interest text,
  origin text NOT NULL DEFAULT 'Outro',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new',
  converted_client_id uuid,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leads_name_length CHECK (char_length(btrim(name)) BETWEEN 3 AND 120),
  CONSTRAINT leads_phone_length CHECK (phone IS NULL OR char_length(phone) <= 24),
  CONSTRAINT leads_email_length CHECK (email IS NULL OR char_length(email) <= 254),
  CONSTRAINT leads_benefit_length CHECK (benefit_interest IS NULL OR char_length(benefit_interest) <= 120),
  CONSTRAINT leads_origin_check CHECK (origin IN ('Indicação', 'Site', 'Instagram', 'Outro')),
  CONSTRAINT leads_notes_length CHECK (char_length(notes) <= 500),
  CONSTRAINT leads_status_check CHECK (status IN ('new', 'contacted', 'qualified', 'converted', 'lost')),
  CONSTRAINT leads_conversion_consistency CHECK ((status = 'converted' AND converted_client_id IS NOT NULL) OR (status <> 'converted' AND converted_client_id IS NULL)),
  CONSTRAINT leads_id_organization_key UNIQUE (id, organization_id)
);

CREATE INDEX leads_organization_status_created_idx
  ON public.leads (organization_id, status, created_at DESC);
CREATE INDEX leads_organization_name_idx
  ON public.leads (organization_id, lower(name));

-- 2. CLIENTS
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text,
  email text,
  city text,
  state char(2),
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clients_full_name_length CHECK (char_length(btrim(full_name)) BETWEEN 3 AND 120),
  CONSTRAINT clients_phone_length CHECK (phone IS NULL OR char_length(phone) <= 24),
  CONSTRAINT clients_email_length CHECK (email IS NULL OR char_length(email) <= 254),
  CONSTRAINT clients_city_length CHECK (city IS NULL OR char_length(city) <= 100),
  CONSTRAINT clients_state_format CHECK (state IS NULL OR state ~ '^[A-Z]{2}$'),
  CONSTRAINT clients_status_check CHECK (status IN ('active', 'inactive')),
  CONSTRAINT clients_id_organization_key UNIQUE (id, organization_id)
);

CREATE INDEX clients_organization_name_idx
  ON public.clients (organization_id, lower(full_name));
CREATE INDEX clients_organization_status_idx
  ON public.clients (organization_id, status, created_at DESC);

-- Resolve the lead -> client foreign key only after clients exists.
ALTER TABLE public.leads
  ADD CONSTRAINT leads_converted_client_organization_fkey
  FOREIGN KEY (converted_client_id, organization_id)
  REFERENCES public.clients (id, organization_id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX leads_converted_client_uidx
  ON public.leads (converted_client_id)
  WHERE converted_client_id IS NOT NULL;

-- 3. CASES
CREATE TABLE public.cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
practice_area_code text NOT NULL DEFAULT 'previdenciario',
  benefit_type text NOT NULL,
  stage text NOT NULL DEFAULT 'triage',
  status text NOT NULL DEFAULT 'active',
  protocol_reference text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cases_practice_area_organization_fkey
  FOREIGN KEY (organization_id, practice_area_code)
  REFERENCES public.organization_practice_areas (
    organization_id,
    practice_area_code
  )
  ON DELETE RESTRICT,
  CONSTRAINT cases_client_organization_fkey
    FOREIGN KEY (client_id, organization_id)
    REFERENCES public.clients (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT cases_benefit_length CHECK (char_length(btrim(benefit_type)) BETWEEN 2 AND 120),
  CONSTRAINT cases_stage_check CHECK (stage IN ('triage', 'documents', 'administrative', 'judicial', 'concluded', 'archived')),
  CONSTRAINT cases_status_check CHECK (status IN ('active', 'closed', 'archived')),
  CONSTRAINT cases_protocol_length CHECK (protocol_reference IS NULL OR char_length(protocol_reference) <= 120),
  CONSTRAINT cases_id_organization_key UNIQUE (id, organization_id)
);

CREATE INDEX cases_organization_status_stage_idx
  ON public.cases (organization_id, status, stage, updated_at DESC);
CREATE INDEX cases_client_idx
  ON public.cases (organization_id, client_id);

-- 4. TASKS
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  due_date date,
  priority text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'pending',
  client_id uuid,
  case_id uuid,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tasks_title_length CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  CONSTRAINT tasks_description_length CHECK (description IS NULL OR char_length(description) <= 500),
  CONSTRAINT tasks_priority_check CHECK (priority IN ('low', 'medium', 'high')),
  CONSTRAINT tasks_status_check CHECK (status IN ('pending', 'in_progress', 'completed', 'canceled')),
  CONSTRAINT tasks_client_organization_fkey
    FOREIGN KEY (client_id, organization_id)
    REFERENCES public.clients (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT tasks_case_organization_fkey
    FOREIGN KEY (case_id, organization_id)
    REFERENCES public.cases (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT tasks_id_organization_key UNIQUE (id, organization_id)
);

CREATE INDEX tasks_organization_status_due_idx
  ON public.tasks (organization_id, status, due_date ASC);
CREATE INDEX tasks_client_idx
  ON public.tasks (organization_id, client_id);
CREATE INDEX tasks_case_idx
  ON public.tasks (organization_id, case_id);

-- 5. Minimal audit events. No names, contact data, notes, documents or tokens.
CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_logs_entity_type_check
    CHECK (entity_type IN ('leads', 'clients', 'cases', 'tasks')),
  CONSTRAINT activity_logs_action_check
    CHECK (action IN ('insert', 'update', 'delete'))
);

CREATE INDEX activity_logs_org_created_idx
  ON public.activity_logs (organization_id, created_at DESC);

-- 6. Audit metadata and organization immutability.
CREATE OR REPLACE FUNCTION private.set_operational_audit_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'Organization cannot be changed for an existing record'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_by := (SELECT auth.uid());
    NEW.created_at := pg_catalog.now();
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Record id cannot be changed' USING ERRCODE = '42501';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;

  NEW.updated_by := (SELECT auth.uid());
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.set_operational_audit_columns()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.log_operational_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_record jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_record := pg_catalog.to_jsonb(OLD);
  ELSE
    v_record := pg_catalog.to_jsonb(NEW);
  END IF;

  INSERT INTO public.activity_logs (
    organization_id,
    actor_id,
    entity_type,
    entity_id,
    action
  )
  VALUES (
    (v_record ->> 'organization_id')::uuid,
    (SELECT auth.uid()),
    TG_TABLE_NAME,
    (v_record ->> 'id')::uuid,
    pg_catalog.lower(TG_OP)
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.log_operational_change()
  FROM PUBLIC, anon, authenticated;

DO $block$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['leads', 'clients', 'cases', 'tasks'] LOOP
    EXECUTE pg_catalog.format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.set_operational_audit_columns()',
      v_table || '_set_audit_columns', v_table
    );
    EXECUTE pg_catalog.format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.log_operational_change()',
      v_table || '_audit_change', v_table
    );
  END LOOP;
END;
$block$;

-- 7. Row Level Security and explicit grants.
DO $block$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['leads', 'clients', 'cases', 'tasks'] LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
    EXECUTE pg_catalog.format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', v_table);
  END LOOP;
END;
$block$;

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.activity_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.activity_logs TO authenticated;
GRANT ALL ON TABLE public.activity_logs TO service_role;

-- SELECT: all authenticated members of the organization.
CREATE POLICY leads_select_members ON public.leads
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));
CREATE POLICY clients_select_members ON public.clients
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));
CREATE POLICY cases_select_members ON public.cases
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));
CREATE POLICY tasks_select_members ON public.tasks
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));

-- INSERT / UPDATE: members may operate records only inside their organization.
CREATE POLICY leads_insert_members ON public.leads
  FOR INSERT TO authenticated
  WITH CHECK (private.is_org_member(organization_id));
CREATE POLICY leads_update_members ON public.leads
  FOR UPDATE TO authenticated
  USING (private.is_org_member(organization_id))
  WITH CHECK (private.is_org_member(organization_id));

CREATE POLICY clients_insert_members ON public.clients
  FOR INSERT TO authenticated
  WITH CHECK (private.is_org_member(organization_id));
CREATE POLICY clients_update_members ON public.clients
  FOR UPDATE TO authenticated
  USING (private.is_org_member(organization_id))
  WITH CHECK (private.is_org_member(organization_id));

CREATE POLICY cases_insert_members ON public.cases
  FOR INSERT TO authenticated
  WITH CHECK (private.is_org_member(organization_id));
CREATE POLICY cases_update_members ON public.cases
  FOR UPDATE TO authenticated
  USING (private.is_org_member(organization_id))
  WITH CHECK (private.is_org_member(organization_id));

CREATE POLICY tasks_insert_members ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (private.is_org_member(organization_id));
CREATE POLICY tasks_update_members ON public.tasks
  FOR UPDATE TO authenticated
  USING (private.is_org_member(organization_id))
  WITH CHECK (private.is_org_member(organization_id));

-- DELETE: owner/admin only. Foreign keys prevent deleting a parent with dependencies.
CREATE POLICY leads_delete_admins ON public.leads
  FOR DELETE TO authenticated
  USING (private.has_org_role(organization_id, ARRAY['owner', 'admin']::public.organization_role[]));
CREATE POLICY clients_delete_admins ON public.clients
  FOR DELETE TO authenticated
  USING (private.has_org_role(organization_id, ARRAY['owner', 'admin']::public.organization_role[]));
CREATE POLICY cases_delete_admins ON public.cases
  FOR DELETE TO authenticated
  USING (private.has_org_role(organization_id, ARRAY['owner', 'admin']::public.organization_role[]));
CREATE POLICY tasks_delete_admins ON public.tasks
  FOR DELETE TO authenticated
  USING (private.has_org_role(organization_id, ARRAY['owner', 'admin']::public.organization_role[]));

CREATE POLICY activity_logs_select_members ON public.activity_logs
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));

-- 8. Atomic, idempotent lead conversion. The browser cannot set membership or roles.
CREATE OR REPLACE FUNCTION public.convert_lead_to_client(p_lead_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_lead public.leads%ROWTYPE;
  v_client_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT *
  INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found or access denied' USING ERRCODE = 'P0002';
  END IF;

  IF v_lead.converted_client_id IS NOT NULL THEN
    RETURN v_lead.converted_client_id;
  END IF;

  INSERT INTO public.clients (
    organization_id,
    full_name,
    phone,
    email
  )
  VALUES (
    v_lead.organization_id,
    v_lead.name,
    v_lead.phone,
    v_lead.email
  )
  RETURNING id INTO v_client_id;

  UPDATE public.leads
  SET status = 'converted',
      converted_client_id = v_client_id
  WHERE id = p_lead_id;

  RETURN v_client_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.convert_lead_to_client(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_lead_to_client(uuid)
  TO authenticated;

COMMENT ON TABLE public.leads IS
  'Operational lead records. The notes field is administrative only; do not store sensitive personal, medical or benefit details.';
COMMENT ON TABLE public.clients IS
  'Operational client directory. Deliberately excludes CPF, NIT/PIS, gov.br credentials, bank and health data.';
COMMENT ON TABLE public.cases IS
  'Operational case tracker only; it does not calculate deadlines or determine legal entitlement.';
COMMENT ON TABLE public.tasks IS
  'Operational office tasks. Due dates are reminders and are not legal deadline calculations.';
COMMENT ON TABLE public.activity_logs IS
  'Minimal audit metadata only; no personal data or record content is stored.';
COMMENT ON FUNCTION public.convert_lead_to_client(uuid) IS
  'Atomically converts a lead to a client within the same organization; repeated calls return the existing client id.';

-- IMPORTANT: do not enable production access until the migration has been
-- applied in a separate development project and RLS has been tested with two
-- unrelated users/organizations. Billing enforcement is intentionally absent.
