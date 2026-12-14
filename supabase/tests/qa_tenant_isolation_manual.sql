-- Executar somente em staging isolado, por administrador.
-- Simula claims SQL; nao substitui testes HTTP de Auth.
BEGIN;
DO $test$
DECLARE
 ua uuid:=gen_random_uuid(); ub uuid:=gen_random_uuid();
 oa uuid:=gen_random_uuid(); ob uuid:=gen_random_uuid();
 ca uuid:=gen_random_uuid(); cb uuid:=gen_random_uuid();
 plan text; n integer; blocked boolean:=false;
BEGIN
 INSERT INTO auth.users(id,aud,role,email) VALUES (ua,'authenticated','authenticated',ua::text||'@example.invalid'),(ub,'authenticated','authenticated',ub::text||'@example.invalid');
 INSERT INTO public.organizations(id,name,created_by) VALUES (oa,'NEKA QA transient A',ua),(ob,'NEKA QA transient B',ub);
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES (oa,ua,'owner'),(ob,ub,'owner');
 INSERT INTO public.clients(id,organization_id,full_name) VALUES(ca,oa,'Synthetic A'),(cb,ob,'Synthetic B');
 SELECT plan_code INTO plan FROM private.billing_plan_entitlements ORDER BY plan_code LIMIT 1;
 IF plan IS NULL THEN RAISE EXCEPTION 'QA missing plan'; END IF;
 INSERT INTO public.billing_subscriptions(organization_id,provider,plan_code,status,current_period_start,current_period_end) VALUES(oa,'manual',plan,'active',now()-interval '1 hour',now()+interval '1 day'),(ob,'manual',plan,'active',now()-interval '1 hour',now()+interval '1 day');
 PERFORM set_config('request.jwt.claim.sub',ua::text,true);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',ua,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 SELECT count(*) INTO n FROM public.clients WHERE id=ca; IF n<>1 THEN RAISE EXCEPTION 'QA own read failed'; END IF;
 SELECT count(*) INTO n FROM public.clients WHERE id=cb; IF n<>0 THEN RAISE EXCEPTION 'QA foreign read exposed'; END IF;
 UPDATE public.clients SET full_name='Unauthorized' WHERE id=cb;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'QA foreign update exposed'; END IF;
 BEGIN
 INSERT INTO public.clients(organization_id,full_name) VALUES(ob,'Unauthorized insert');
 EXCEPTION WHEN insufficient_privilege THEN blocked:=true;
 END;
 IF NOT blocked THEN RAISE EXCEPTION 'QA foreign insert exposed'; END IF;
 RESET ROLE;
 UPDATE public.billing_subscriptions SET status='expired' WHERE organization_id=oa;
 SET LOCAL ROLE authenticated;
 SELECT count(*) INTO n FROM public.clients WHERE id=ca; IF n<>0 THEN RAISE EXCEPTION 'QA expired access exposed'; END IF;
 RESET ROLE;
 RAISE NOTICE 'PASS own read, cross-tenant read/update/insert denied, expired subscription denied; synthetic fixtures rolled back';
END $test$;
ROLLBACK;