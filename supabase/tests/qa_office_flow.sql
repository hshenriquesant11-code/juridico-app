begin;
do $$
declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); a uuid; b uuid;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select id,id::text||'@example.test',now(),'{}'::jsonb from unnest(array[u,v]) id;
 perform set_config('request.jwt.claim.sub',u::text,true);
 a:=public.create_organization('QA internal'); b:=public.create_organization('QA separate');
 insert into public.organization_members(organization_id,user_id,role) values(a,v,'collaborator');
 insert into private.internal_offices(organization_id,owner_id) values(a,u);
 perform set_config('qa.a',a::text,true);perform set_config('qa.b',b::text,true);
 perform set_config('qa.u',u::text,true);perform set_config('qa.v',v::text,true);
end $$;
set local role authenticated;
do $$
declare a uuid:=current_setting('qa.a')::uuid;b uuid:=current_setting('qa.b')::uuid;u uuid:=current_setting('qa.u')::uuid;v uuid:=current_setting('qa.v')::uuid;
 cid uuid; stamp timestamptz;
begin
 if public.office_trial(a,true)->>'state'<>'internal' or not public.has_active_organization_subscription(a) or public.has_active_organization_subscription(b) then raise exception 'internal scope';end if;
 begin perform public.save_client_profile(a,null,'{"full_name":"Invalid Profile","cpf":"11111111111"}');raise exception 'invalid cpf';exception when invalid_parameter_value then null;end;
 cid:=public.save_client_profile(a,null,'{"full_name":"QA Client","rg":"001X","street":"Rua fictícia, 1","cpf":"12345678909"}');
 if (public.client_identity(a,cid)->>'rg') is distinct from '001X' then raise exception 'rg';end if;
 if not public.reserve_judicial_search(a) or public.reserve_judicial_search(a) then raise exception 'rate';end if;
 perform set_config('request.jwt.claim.sub',v::text,true);
 if exists(select from public.clients where id=cid) then raise exception 'new access';end if;
 begin perform public.office_sections(a,v,array['clientes']);raise exception 'self';exception when insufficient_privilege then null;end;
 begin perform public.client_identity(a,cid);raise exception 'private';exception when insufficient_privilege then null;end;
 begin perform public.reserve_judicial_search(a);raise exception 'lookup';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.office_sections(a,v,array['clientes']);
 perform set_config('request.jwt.claim.sub',v::text,true);
 select updated_at into strict stamp from public.clients where id=cid;
 begin perform public.save_client_profile(a,cid,'{"full_name":"No Update","rg":"2"}',stamp);raise exception 'private write';exception when insufficient_privilege then null;end;
 perform public.save_client_profile(a,cid,'{"full_name":"Edited Profile"}',stamp);
 begin perform public.client_identity(a,cid);raise exception 'personal leak';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.office_sections(a,v,array['clientes','identidade']);
 perform set_config('request.jwt.claim.sub',v::text,true);
 if (public.client_identity(a,cid)->>'rg') is distinct from '001X' then raise exception 'lost';end if;
 begin perform public.client_identity(b,cid);raise exception 'cross';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.office_sections(a,v,'{}');
 perform set_config('request.jwt.claim.sub',v::text,true);
 if exists(select from public.clients where id=cid) then raise exception 'revoked';end if;
end $$;
reset role;
select true as office_checks_passed;
rollback;
