-- Contact is scoped to a membership and never visible to other users, even within the office.
create table private.wa_contacts(
 organization_id uuid not null,user_id uuid not null,
 phone text check(phone ~ '^55[1-9][0-9]{9,10}$'),
 challenge bytea unique,expected bytea, expires_at timestamptz,
 verified_at timestamptz,
 primary key(organization_id,user_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
alter table private.wa_contacts enable row level security;
revoke all on private.wa_contacts from public,anon,authenticated;
create index wa_stop on private.wa_contacts(phone) where phone is not null;

create function public.start_wa_pair(p_org uuid,p_phone text) returns uuid
language plpgsql security definer set search_path='' as $$
declare token uuid:=gen_random_uuid(); uid uuid:=auth.uid();
begin
 if uid is null or private.has_active_subscription(p_org) is not true then raise insufficient_privilege;end if;
 if p_phone is null or p_phone !~ '^55[1-9][0-9]9[0-9]{8}$' then raise exception 'invalid phone';end if;
 insert into private.wa_contacts as w(organization_id,user_id,challenge,expected,expires_at)
 values(p_org,uid,sha256(convert_to(token::text,'UTF8')),sha256(convert_to(token::text||p_phone,'UTF8')),now()+interval '10 minutes')
 on conflict(organization_id,user_id) do update set challenge=excluded.challenge,expected=excluded.expected,expires_at=excluded.expires_at
 where w.phone is null and (w.expires_at is null or w.expires_at<now()+interval '9 minutes 30 seconds');
 if not found then raise exception 'pairing unavailable';end if;
 return token;
end $$;
create function public.wa_suffix(p_org uuid) returns text language sql stable security definer set search_path='' as $$
 select right(phone,4) from private.wa_contacts where organization_id=p_org and user_id=auth.uid() and private.has_active_subscription(p_org);
$$;

create function public.finish_wa_pair(p_code uuid,p_sender text) returns boolean language plpgsql security definer set search_path='' as $$
declare normalized text;
begin
 if p_sender is null or p_sender !~ '^55[1-9][0-9]{9,10}$' or p_code is null then return false;end if;
 normalized:=case when length(p_sender)=12 then left(p_sender,4)||'9'||right(p_sender,8) else p_sender end;
 update private.wa_contacts set phone=p_sender,verified_at=now(),challenge=null,expected=null,expires_at=null
 where challenge=sha256(convert_to(p_code::text,'UTF8')) and expires_at>now() and phone is null
 and expected=sha256(convert_to(p_code::text||normalized,'UTF8'));
 return found;
end $$;

create function public.disconnect_wa(p_org uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if private.has_active_subscription(p_org) is not true then raise insufficient_privilege;end if;
 update public.judicial_preferences set whatsapp_enabled=false where organization_id=p_org and user_id=auth.uid();
 delete from private.wa_contacts where organization_id=p_org and user_id=auth.uid();
end $$;
create function public.stop_wa(p_sender text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_sender is null or p_sender !~ '^55[1-9][0-9]{9,10}$' then return;end if;
 update public.judicial_preferences p set whatsapp_enabled=false from private.wa_contacts w
 where w.phone=p_sender and w.organization_id=p.organization_id and w.user_id=p.user_id;
 delete from private.wa_contacts where phone=p_sender;
end $$;
revoke all on function public.start_wa_pair(uuid,text),public.wa_suffix(uuid),public.disconnect_wa(uuid),public.finish_wa_pair(uuid,text),public.stop_wa(text) from public,anon,authenticated;
grant execute on function public.start_wa_pair(uuid,text),public.wa_suffix(uuid),public.disconnect_wa(uuid) to authenticated;
grant execute on function public.finish_wa_pair(uuid,text),public.stop_wa(text) to service_role;

-- Do not activate a stale opt-in on migration or on a later contact change.
alter table public.judicial_preferences add column email_consent_at timestamptz,add column wa_consent_at timestamptz;
create function private.check_contact_consent() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.whatsapp_enabled and (tg_op='INSERT' or not old.whatsapp_enabled) then
   if not exists(select from private.wa_contacts where user_id=new.user_id and organization_id=new.organization_id and verified_at is not null) then
     raise exception 'verify WhatsApp first';end if;
   new.wa_consent_at:=now();
 elsif not new.whatsapp_enabled then new.wa_consent_at:=null;end if;
 if new.email_enabled and (tg_op='INSERT' or not old.email_enabled) then
   if not exists(select from auth.users where id=new.user_id and email_confirmed_at is not null) then raise exception 'verify email first';end if;
   new.email_consent_at:=now();
 elsif not new.email_enabled then new.email_consent_at:=null;end if;
 return new;
end $$;
revoke all on function private.check_contact_consent() from public,anon,authenticated;
create trigger check_contact before insert or update of email_enabled,whatsapp_enabled on public.judicial_preferences for each row execute function private.check_contact_consent();

-- Recheck consent after the queue claim and Auth lookup, immediately before the provider request.
create function public.alert_destination(p_id uuid,p_account uuid,p_channel text) returns text
language sql security definer set search_path='' as $$
 select case when o.channel='email' and p.email_enabled and p.email_consent_at<=o.created_at and u.email_confirmed_at<=p.email_consent_at then u.email
 when o.channel='whatsapp' and p.whatsapp_enabled and w.verified_at<=p.wa_consent_at and p.wa_consent_at<=o.created_at then w.phone end
 from private.judicial_outbox o join public.judicial_preferences p using(organization_id,user_id)
 join auth.users u on u.id=o.user_id
 left join private.wa_contacts w on w.organization_id=o.organization_id and w.user_id=o.user_id
 where o.id=p_id and o.user_id=p_account and o.state='sending' and o.channel=p_channel and o.created_at>now()-interval '24 hours'
$$;
revoke all on function public.alert_destination(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.alert_destination(uuid,uuid,text) to service_role;
