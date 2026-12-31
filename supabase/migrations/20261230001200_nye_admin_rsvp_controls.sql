-- Standalone event-51 operations, intentionally independent of future-event admission.
-- No existing settings, guests, eligibility, gate or mail records are changed.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';
create table public.nye_admission_settings_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  old_limit integer not null, new_limit integer not null,
  old_enabled boolean not null, new_enabled boolean not null,
  old_cutoff timestamptz, new_cutoff timestamptz not null
);
create table public.nye_manual_rsvp_audit (
  guest_id uuid primary key references public.event_guest_list_entries(id) on delete restrict,
  actor_id uuid not null,
  added_at timestamptz not null default clock_timestamp()
);
alter table public.nye_admission_settings_audit enable row level security;
alter table public.nye_manual_rsvp_audit enable row level security;
revoke all on public.nye_admission_settings_audit,public.nye_manual_rsvp_audit from public,anon,authenticated,service_role;
grant select on public.nye_admission_settings_audit,public.nye_manual_rsvp_audit to service_role;

create function public.nye_rsvp_admin_snapshot(p_include_print boolean default false)
returns table(guest_limit integer,guest_list_enabled boolean,guest_list_closes_at timestamptz,attendees bigint,reservations bigint,as_of timestamptz,print_rows jsonb)
language sql stable security definer set search_path='' as $$
 select s.guest_limit,s.guest_list_enabled,s.guest_list_closes_at,g.attendees,g.reservations,statement_timestamp(),
   case when p_include_print then coalesce(g.print_rows,'[]'::jsonb) else null end
 from public.event_admission_settings s join public.events e on e.id=s.event_id and e.event_date=date '2026-12-31'
 cross join lateral (
   select coalesce(sum(r.party_size),0) attendees,count(*) reservations,
     case when p_include_print then jsonb_agg(jsonb_build_object('name',r.name,'partySize',r.party_size) order by lower(r.name),r.id) else null end print_rows
   from public.event_guest_list_entries r where r.event_id=51 and r.cancelled_at is null
 ) g where s.event_id=51;
$$;
revoke all on function public.nye_rsvp_admin_snapshot(boolean) from public,anon,authenticated,service_role;
grant execute on function public.nye_rsvp_admin_snapshot(boolean) to service_role;

create function public.nye_admin_configure_rsvp(
 p_actor_id uuid,p_expected_limit integer,p_expected_enabled boolean,p_expected_cutoff timestamptz,
 p_limit integer,p_enabled boolean,p_cutoff timestamptz
) returns table(outcome text)
language plpgsql security definer set search_path='' as $$
declare setup public.event_admission_settings%rowtype; booked bigint;
begin
 if p_actor_id is null or p_expected_limit is null or p_expected_enabled is null
    or p_limit is null or p_limit not between 1 and 5000 or p_enabled is null or p_cutoff is null
    or p_cutoff>timestamptz '2027-01-01 03:00:00+00'
    or p_cutoff<timestamptz '2026-12-31 05:00:00+00'
   then return query select 'invalid'::text; return; end if;
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31')
    or clock_timestamp()>=timestamptz '2027-01-01 03:00:00+00'
   then return query select 'closed'::text; return; end if;
 if setup.guest_limit=p_limit and setup.guest_list_enabled=p_enabled and setup.guest_list_closes_at=p_cutoff
   then return query select 'already_current'::text; return; end if;
 if setup.guest_limit is distinct from p_expected_limit or setup.guest_list_enabled is distinct from p_expected_enabled or setup.guest_list_closes_at is distinct from p_expected_cutoff
   then return query select 'stale'::text; return; end if;
 if p_enabled and p_cutoff<=clock_timestamp() then return query select 'invalid_cutoff'::text; return; end if;
 select coalesce(sum(party_size),0) into booked from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if p_limit<booked then return query select 'below_booked'::text; return; end if;
 update public.event_admission_settings set guest_limit=p_limit,guest_list_enabled=p_enabled,guest_list_closes_at=p_cutoff where event_id=51;
 insert into public.nye_admission_settings_audit(actor_id,old_limit,new_limit,old_enabled,new_enabled,old_cutoff,new_cutoff)
  values(p_actor_id,setup.guest_limit,p_limit,setup.guest_list_enabled,p_enabled,setup.guest_list_closes_at,p_cutoff);
 return query select 'changed'::text;
end;
$$;
revoke all on function public.nye_admin_configure_rsvp(uuid,integer,boolean,timestamptz,integer,boolean,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.nye_admin_configure_rsvp(uuid,integer,boolean,timestamptz,integer,boolean,timestamptz) to service_role;

create function public.nye_admin_add_rsvp(p_actor_id uuid,p_request_key uuid,p_name text,p_email text,p_party_size integer)
returns table(outcome text,confirmation_code uuid,confirmed_party_size integer)
language plpgsql security definer set search_path='' as $$
declare setup public.event_admission_settings%rowtype; prior public.event_guest_list_entries%rowtype; booked bigint; receipt uuid; stamp timestamptz;
begin
 if p_actor_id is null or p_request_key is null or p_name is null or char_length(trim(p_name)) not between 2 and 100
  or p_name~'[[:cntrl:]]' or p_email is null or char_length(trim(p_email)) not between 3 and 254
  or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  or p_party_size is null or p_party_size not between 1 and 6
 then return query select 'invalid'::text,null::uuid,null::integer; return; end if;
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31')
 then return query select 'closed'::text,null::uuid,null::integer; return; end if;
 select * into prior from public.event_guest_list_entries where request_key=p_request_key;
 if found then
  if prior.event_id=51 and prior.cancelled_at is null and prior.name=trim(p_name) and prior.email=lower(trim(p_email)) and prior.party_size=p_party_size
     and exists(select 1 from public.nye_manual_rsvp_audit a where a.guest_id=prior.id and a.actor_id=p_actor_id)
  then return query select 'confirmed'::text,prior.id,prior.party_size; return; end if;
  return query select 'duplicate'::text,null::uuid,null::integer; return;
 end if;
 stamp:=clock_timestamp();
 if stamp>=timestamptz '2027-01-01 03:00:00+00' then return query select 'closed'::text,null::uuid,null::integer; return; end if;
 if exists(select 1 from public.event_guest_list_entries where event_id=51 and email=lower(trim(p_email)))
 then return query select 'duplicate'::text,null::uuid,null::integer; return; end if;
 select coalesce(sum(party_size),0) into booked from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if booked+p_party_size>setup.guest_limit then return query select 'full'::text,null::uuid,null::integer; return; end if;
 -- Staff-entered record requires manual notification. edited_at intentionally suppresses the
 -- existing automatic mail/recovery paths, including if the previous deployment is restored.
 insert into public.event_guest_list_entries(event_id,request_key,name,email,party_size,created_at,edited_at)
 values(51,p_request_key,trim(p_name),lower(trim(p_email)),p_party_size,stamp,stamp) returning id into receipt;
 insert into public.nye_manual_rsvp_audit(guest_id,actor_id) values(receipt,p_actor_id);
 return query select 'confirmed'::text,receipt,p_party_size;
end;
$$;
revoke all on function public.nye_admin_add_rsvp(uuid,uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.nye_admin_add_rsvp(uuid,uuid,text,text,integer) to service_role;
commit;
