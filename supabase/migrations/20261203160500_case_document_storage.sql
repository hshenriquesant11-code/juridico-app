-- ============================================================
-- NEKA | Private case document storage (STAGING review)
-- Tenant-aware metadata, private Storage bucket and guarded lifecycle RPCs.
-- This migration does not change existing client/case/task/billing records.
-- ============================================================

-- Composite reference: a document's case must belong to the same client
-- and organization as the document itself.
DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'cases_id_client_organization_key'
      AND conrelid = 'public.cases'::regclass
  ) THEN
    ALTER TABLE public.cases
      ADD CONSTRAINT cases_id_client_organization_key
      UNIQUE (id, client_id, organization_id);
  END IF;
END;
$block$;

CREATE TABLE public.case_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  case_id uuid,
  storage_path text NOT NULL UNIQUE,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  uploaded_by uuid NOT NULL DEFAULT auth.uid()
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT case_documents_client_organization_fkey
    FOREIGN KEY (client_id, organization_id)
    REFERENCES public.clients(id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT case_documents_case_client_organization_fkey
    FOREIGN KEY (case_id, client_id, organization_id)
    REFERENCES public.cases(id, client_id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT case_documents_name_length
    CHECK (char_length(btrim(original_name)) BETWEEN 1 AND 180),
  CONSTRAINT case_documents_mime_type_check
    CHECK (mime_type IN (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg',
      'image/png'
    )),
  CONSTRAINT case_documents_size_check
    CHECK (size_bytes BETWEEN 1 AND 20971520),
  CONSTRAINT case_documents_status_check
    CHECK (status IN ('pending', 'available')),
  CONSTRAINT case_documents_storage_path_check
    CHECK (
      storage_path = organization_id::text || '/' || client_id::text || '/' || id::text || '.' ||
        CASE mime_type
          WHEN 'application/pdf' THEN 'pdf'
          WHEN 'application/msword' THEN 'doc'
          WHEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' THEN 'docx'
          WHEN 'application/vnd.ms-excel' THEN 'xls'
          WHEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' THEN 'xlsx'
          WHEN 'image/jpeg' THEN 'jpg'
          WHEN 'image/png' THEN 'png'
        END
    )
);

CREATE INDEX case_documents_org_created_idx
  ON public.case_documents (organization_id, created_at DESC);
CREATE INDEX case_documents_org_client_idx
  ON public.case_documents (organization_id, client_id);
CREATE INDEX case_documents_org_case_idx
  ON public.case_documents (organization_id, case_id)
  WHERE case_id IS NOT NULL;

ALTER TABLE public.case_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.case_documents FROM PUBLIC, anon, authenticated;
-- Authenticated clients may read metadata and create their own pending row.
-- Status publication and row deletion are exclusively controlled by RPCs.
GRANT SELECT, INSERT ON TABLE public.case_documents TO authenticated;

CREATE POLICY case_documents_select_members
  ON public.case_documents
  FOR SELECT TO authenticated
  USING (private.is_org_member(organization_id));

CREATE POLICY case_documents_insert_members_pending
  ON public.case_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_org_member(organization_id)
    AND uploaded_by = (SELECT auth.uid())
    AND status = 'pending'
  );

-- Create/update the bucket as private. The Storage API also enforces these
-- size and content-type limits; browser validation below is an additional check.
INSERT INTO storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
VALUES (
  'neka-case-documents',
  'neka-case-documents',
  false,
  20971520,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- The browser cannot set a document to available directly. This RPC verifies
-- identity, tenant membership, uploader, object existence, MIME metadata and size.
CREATE OR REPLACE FUNCTION public.publish_case_document_upload(
  p_document_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_document public.case_documents%ROWTYPE;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_document
  FROM public.case_documents AS d
  WHERE d.id = p_document_id
    AND d.uploaded_by = (SELECT auth.uid())
    AND d.status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending document not found or not owned by current user'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_org_member(v_document.organization_id) THEN
    RAISE EXCEPTION 'Organization access denied' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'neka-case-documents'
      AND o.name = v_document.storage_path
      AND COALESCE(o.metadata ->> 'mimetype', '') = v_document.mime_type
      AND CASE
        WHEN COALESCE(o.metadata ->> 'size', '') ~ '^[0-9]+$'
          THEN (o.metadata ->> 'size')::bigint
        ELSE -1
      END = v_document.size_bytes
  ) THEN
    RAISE EXCEPTION 'Uploaded object is missing or its metadata does not match the document record'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.case_documents
  SET status = 'available'
  WHERE id = p_document_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.publish_case_document_upload(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_case_document_upload(uuid)
  TO authenticated;

-- Final deletion is allowed only after the Storage object is gone. Available
-- documents require owner/admin; pending uploads can be cleaned by their
-- uploader or an owner/admin. This also makes cleanup retryable.
CREATE OR REPLACE FUNCTION public.finalize_case_document_deletion(
  p_document_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_document public.case_documents%ROWTYPE;
  v_is_admin boolean;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_document
  FROM public.case_documents AS d
  WHERE d.id = p_document_id
  FOR UPDATE;

  -- Idempotent retry: a previously completed deletion is already finished.
  IF NOT FOUND THEN
    RETURN;
  END IF;

    v_is_admin := COALESCE(
    private.has_org_role(
      v_document.organization_id,
      ARRAY['owner', 'admin']::public.organization_role[]
    ),
    false
  );

  IF v_document.status = 'available' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Only organization owners or admins may delete available documents'
      USING ERRCODE = '42501';
  END IF;

  IF v_document.status = 'pending'
    AND NOT v_is_admin
    AND NOT (
      v_document.uploaded_by = (SELECT auth.uid())
      AND private.is_org_member(v_document.organization_id)
    ) THEN
    RAISE EXCEPTION 'Not authorized to clean up this pending upload'
      USING ERRCODE = '42501';
  END IF;

  IF v_document.status NOT IN ('pending', 'available') THEN
    RAISE EXCEPTION 'Invalid document state' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'neka-case-documents'
      AND o.name = v_document.storage_path
  ) THEN
    RAISE EXCEPTION 'Storage object still exists; remove the file before deleting its metadata'
      USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.case_documents
  WHERE id = p_document_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.finalize_case_document_deletion(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_case_document_deletion(uuid)
  TO authenticated;

-- Defense in depth: even privileged SQL/application paths cannot remove the
-- metadata row while the corresponding object remains in Storage.
CREATE OR REPLACE FUNCTION private.prevent_case_document_delete_with_object()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'neka-case-documents'
      AND o.name = OLD.storage_path
  ) THEN
    RAISE EXCEPTION 'Remove the Storage object before deleting document metadata'
      USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION private.prevent_case_document_delete_with_object()
  FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS case_documents_prevent_orphaned_object
  ON public.case_documents;
CREATE TRIGGER case_documents_prevent_orphaned_object
  BEFORE DELETE ON public.case_documents
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_case_document_delete_with_object();

-- Private-object access is tied to the metadata row and current organization.
CREATE POLICY neka_case_documents_select_members
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'neka-case-documents'
    AND EXISTS (
      SELECT 1
      FROM public.case_documents AS d
      WHERE d.storage_path = name
        AND d.organization_id::text = (storage.foldername(name))[1]
        AND d.status = 'available'
        AND private.is_org_member(d.organization_id)
    )
  );

CREATE POLICY neka_case_documents_insert_pending_uploads
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'neka-case-documents'
    AND EXISTS (
      SELECT 1
      FROM public.case_documents AS d
      WHERE d.storage_path = name
        AND d.organization_id::text = (storage.foldername(name))[1]
        AND d.status = 'pending'
        AND d.uploaded_by = (SELECT auth.uid())
        AND private.is_org_member(d.organization_id)
    )
  );

CREATE POLICY neka_case_documents_delete_authorized
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'neka-case-documents'
    AND EXISTS (
      SELECT 1
      FROM public.case_documents AS d
      WHERE d.storage_path = name
        AND d.organization_id::text = (storage.foldername(name))[1]
        AND (
          private.has_org_role(
            d.organization_id,
            ARRAY['owner', 'admin']::public.organization_role[]
          )
          OR (
            d.uploaded_by = (SELECT auth.uid())
            AND d.status = 'pending'
            AND private.is_org_member(d.organization_id)
          )
        )
    )
  );

COMMENT ON TABLE public.case_documents IS
  'Private document metadata. File bytes are stored only in the private neka-case-documents Storage bucket; tenant access is enforced by RLS.';
COMMENT ON COLUMN public.case_documents.storage_path IS
  'Opaque organization/client/document UUID path. Original filename is metadata only and is never used as a Storage path.';
COMMENT ON COLUMN public.case_documents.status IS
  'pending until an authenticated RPC verifies the uploaded Storage object; available after successful verification.';