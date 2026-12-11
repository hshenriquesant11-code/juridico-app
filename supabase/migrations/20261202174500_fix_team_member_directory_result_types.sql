BEGIN;

CREATE OR REPLACE FUNCTION public.list_organization_members(
  p_organization_id uuid
)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text,
  role public.organization_role,
  joined_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION
      'Você não tem acesso à equipe deste escritório.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.user_id::uuid,
    COALESCE(u.email::text, ''::text)::text,
    p.full_name::text,
    m.role::public.organization_role,
    m.created_at::timestamptz
  FROM public.organization_members AS m
  LEFT JOIN public.profiles AS p
    ON p.id = m.user_id
  LEFT JOIN auth.users AS u
    ON u.id = m.user_id
  WHERE m.organization_id = p_organization_id
  ORDER BY
    CASE m.role
      WHEN 'owner'::public.organization_role THEN 0
      WHEN 'admin'::public.organization_role THEN 1
      WHEN 'lawyer'::public.organization_role THEN 2
      ELSE 3
    END,
    lower(COALESCE(
      p.full_name::text,
      u.email::text,
      ''::text
    ));
END;
$function$;

COMMENT ON FUNCTION public.list_organization_members(uuid) IS
  'Lists organization members with explicit result type casts and membership verification.';

COMMIT;