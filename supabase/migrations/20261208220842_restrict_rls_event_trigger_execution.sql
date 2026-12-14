-- The platform installs this event-trigger function in hosted environments.
-- It only needs to run when invoked by its event trigger.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.rls_auto_enable()')
      AND prorettype = 'pg_catalog.event_trigger'::regtype
  ) THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable()
      FROM PUBLIC, anon, authenticated;
  END IF;
END;
$migration$;
