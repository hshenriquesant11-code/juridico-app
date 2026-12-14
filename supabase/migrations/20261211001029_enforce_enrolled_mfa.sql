-- Enrolled factors require AAL2 at the data boundary. Never read user_metadata.
CREATE OR REPLACE FUNCTION private.session_has_required_aal()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT auth.uid() IS NOT NULL AND (
   COALESCE(auth.jwt()->>'aal', '') = 'aal2'
   OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified')
 );
$$;
REVOKE ALL ON FUNCTION private.session_has_required_aal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.session_has_required_aal() TO authenticated;
CREATE OR REPLACE FUNCTION private.is_org_member(
  p_organization_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.session_has_required_aal() AND EXISTS (
    SELECT 1
    FROM public.organization_members AS m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = (SELECT auth.uid())
  );
$function$;

-- 7. Security helper: check organization role.
CREATE OR REPLACE FUNCTION private.has_org_role(
  p_organization_id uuid,
  p_roles public.organization_role[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.session_has_required_aal() AND EXISTS (
    SELECT 1
    FROM public.organization_members AS m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.role = ANY (p_roles)
  );
$function$;

