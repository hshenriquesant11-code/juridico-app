begin;
do $$
declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); a uuid; b uuid; c uuid;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select id,id::text||'@example.test',now(),'{}'::jsonb from unnest(array[u,v]) id;
 perform set_config('request.jwt.claim.sub',u::text,true);
 a:=public.create_organization('QA trial A'); b:=public.create_organization('QA trial B');
 perform set_config('request.jwt.claim.sub',v::text,true);
 c:=public.create_organization('QA trial C');
 insert into public.organization_members(organization_id,user_id,role) values(a,v,'collaborator');
 perform set_config('qa.a',a::text,true);perform set_config('qa.b',b::text,true);perform set_config('qa.c',c::text,true);perform set_config('qa.uid',u::text,true);
end $$;
set local role authenticated;
do $$
declare a uuid:=current_setting('qa.a')::uuid;b uuid:=current_setting('qa.b')::uuid;c uuid:=current_setting('qa.c')::uuid; e timestamptz;
begin
 if public.office_trial(a,true)->>'state'<>'unavailable' then raise exception 'collaborator';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qa.uid'),true);
 begin perform public.office_trial(c,true);raise exception 'cross office';exception when insufficient_privilege then null;end;
 if public.office_trial(a)->>'state'<>'eligible' or public.has_active_organization_subscription(a) then raise exception 'unexpected';end if;
 e:=(public.office_trial(a,true)->>'ends')::timestamptz;
 if e is distinct from now()+interval '168 hours' or not public.has_active_organization_subscription(a) or (public.office_trial(a,true)->>'ends')::timestamptz is distinct from e then raise exception 'period';end if;
 if public.office_trial(b,true)->>'state'<>'unavailable' or public.has_active_organization_subscription(b) then raise exception 'reuse';end if;
 insert into public.clients(organization_id,full_name) values(a,'QA trial');
end $$;
reset role;
do $$
declare a uuid:=current_setting('qa.a')::uuid;
begin
 if private.organization_member_limit(a) is distinct from 5 or exists(select from public.billing_subscriptions where organization_id=a) then raise exception 'billing';end if;
 update private.office_trials set started_at=now()-interval '168 hours' where organization_id=a;
 if public.has_active_organization_subscription(a) or public.office_trial(a,true)->>'state'<>'ended' then raise exception 'expiry';end if;
 insert into public.billing_subscriptions(organization_id,provider,status,plan_code,current_period_start,current_period_end) values(a,'asaas','active','neka_monthly',now(),now()+interval '1 day');
 if not public.has_active_organization_subscription(a) then raise exception 'conversion';end if;
end $$;
select true as trial_checks_passed;
rollback;
