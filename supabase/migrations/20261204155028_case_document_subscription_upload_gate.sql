BEGIN;

-- Require an active subscription to create document metadata.
-- Existing documents remain readable and deletable according to their roles.

DROP POLICY IF EXISTS case_documents_active_subscription_required
  ON public.case_documents;

CREATE POLICY case_documents_active_subscription_required
  ON public.case_documents
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.has_active_subscription(organization_id)
  );

-- Require an active subscription to upload objects into NEKA's document
-- bucket. Other Storage buckets are not affected by this policy.

DROP POLICY IF EXISTS neka_case_documents_active_subscription_upload_required
  ON storage.objects;

CREATE POLICY neka_case_documents_active_subscription_upload_required
  ON storage.objects
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id <> 'neka-case-documents'
    OR EXISTS (
      SELECT 1
      FROM public.case_documents AS d
      WHERE d.storage_path = name
        AND d.organization_id::text = (storage.foldername(name))[1]
        AND d.status = 'pending'
        AND d.uploaded_by = (SELECT auth.uid())
        AND private.has_active_subscription(d.organization_id)
    )
  );

COMMIT;
