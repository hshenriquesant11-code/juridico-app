-- Quem já ativou a verificação em duas etapas deve concluí-la também no primeiro acesso.
CREATE OR REPLACE FUNCTION public.create_organization(p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_name text := pg_catalog.btrim(COALESCE(p_name, ''));
  v_organization_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  IF private.session_has_required_aal() IS NOT TRUE THEN
    RAISE EXCEPTION 'Conclua a verificação em duas etapas antes de continuar.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_name) < 2
     OR pg_catalog.char_length(v_name) > 160 THEN
    RAISE EXCEPTION 'Organization name must contain 2 to 160 characters'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.organizations (name, created_by)
  VALUES (v_name, v_user_id)
  RETURNING id INTO v_organization_id;

  INSERT INTO public.organization_members (
    organization_id,
    user_id,
    role
  )
  VALUES (
    v_organization_id,
    v_user_id,
    'owner'::public.organization_role
  );

  RETURN v_organization_id;
END;
$function$
;
