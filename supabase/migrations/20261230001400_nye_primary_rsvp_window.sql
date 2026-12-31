-- NYE event 51 only, explicit dual-cap allocation remains inactive until separate activation.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
create table public.nye_primary_rsvp_window (
 event_id integer primary key references public.events(id) on delete restrict check(event_id=51),
 primary_limit integer not null check(primary_limit=100),
 people_limit integer not null check(people_limit=150),
 cutoff timestamptz not null check(cutoff=timestamptz '2026-12-31 20:00:00+00')
);
alter table public.nye_primary_rsvp_window enable row level security;
revoke all on public.nye_primary_rsvp_window from public,anon,authenticated,service_role;
grant select on public.nye_primary_rsvp_window to service_role;
create function public.nye_primary_rsvp_limits()
returns table(primary_limit integer,people_limit integer,cutoff timestamptz)
language sql stable security definer set search_path='' as $$
 select w.primary_limit,w.people_limit,w.cutoff from public.nye_primary_rsvp_window w
 where w.event_id=51 and exists(select 1 from public.events where id=51 and event_date=date '2026-12-31');
$$;
revoke all on function public.nye_primary_rsvp_limits() from public,anon,authenticated,service_role;
grant execute on function public.nye_primary_rsvp_limits() to service_role;


create or replace function public.nye_guest_capacity()
RETURNS TABLE(reservations bigint,attendees bigint,available_party_size integer,guest_list_state text)
LANGUAGE sql SECURITY DEFINER SET search_path='' STABLE AS $$
 SELECT g.reservations,g.attendees,
   CASE WHEN e.event_date=date '2026-12-31' AND s.guest_list_enabled AND s.guest_list_closes_at>statement_timestamp() AND (w.event_id is null OR (w.cutoff>statement_timestamp() AND g.reservations<w.primary_limit))
    THEN greatest(0,least(6,s.guest_limit-g.attendees))::integer ELSE 0 END,
   CASE WHEN e.event_date IS DISTINCT FROM date '2026-12-31' OR s.guest_list_enabled IS NOT TRUE
    OR s.guest_list_closes_at IS NULL OR s.guest_list_closes_at<=statement_timestamp() THEN 'closed'
    WHEN w.event_id is not null AND w.cutoff<=statement_timestamp() THEN 'closed'
    WHEN g.attendees>=s.guest_limit OR (w.event_id is not null AND g.reservations>=w.primary_limit) THEN 'full' ELSE 'open' END
 FROM (SELECT count(*) reservations,coalesce(sum(party_size),0) attendees FROM public.event_guest_list_entries WHERE event_id=51 AND cancelled_at IS NULL) g
 LEFT JOIN public.event_admission_settings s ON s.event_id=51
 LEFT JOIN public.events e ON e.id=51
 LEFT JOIN public.nye_primary_rsvp_window w ON w.event_id=51;
$$;

create or replace function public.join_event_guest_list(p_event_id integer,p_name text,p_email text,p_request_key uuid,p_party_size integer)
RETURNS TABLE(outcome text,confirmation_code uuid,confirmed_party_size integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE setup public.event_admission_settings%ROWTYPE; receipt uuid; cancellation timestamptz; actual_size integer; booked bigint; direct_count bigint; window_setup public.nye_primary_rsvp_window%rowtype;
BEGIN
  IF p_party_size IS NULL OR p_party_size NOT BETWEEN 1 AND 6 OR (p_event_id<>51 AND p_party_size<>1) THEN
     RETURN QUERY SELECT 'invalid'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  SELECT * INTO setup FROM public.event_admission_settings WHERE event_id=p_event_id FOR UPDATE;
  IF NOT FOUND OR (p_event_id=51 AND NOT EXISTS(SELECT 1 FROM public.events WHERE id=51 AND event_date=date '2026-12-31')) THEN
     RETURN QUERY SELECT 'closed'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  SELECT id,cancelled_at,party_size INTO receipt,cancellation,actual_size FROM public.event_guest_list_entries
     WHERE event_id=p_event_id AND request_key=p_request_key AND email=lower(trim(p_email));
  IF FOUND THEN
     RETURN QUERY SELECT CASE WHEN cancellation IS NULL THEN 'confirmed' ELSE 'unconfirmed' END,
      CASE WHEN cancellation IS NULL THEN receipt ELSE NULL::uuid END,CASE WHEN cancellation IS NULL THEN actual_size ELSE NULL::integer END; RETURN;
  END IF;
  SELECT * INTO window_setup FROM public.nye_primary_rsvp_window WHERE event_id=p_event_id;
  IF NOT setup.guest_list_enabled OR setup.guest_list_closes_at<=clock_timestamp() OR (window_setup.event_id IS NOT NULL AND window_setup.cutoff<=clock_timestamp()) THEN
     RETURN QUERY SELECT 'closed'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM public.event_guest_list_entries WHERE event_id=p_event_id AND email=lower(trim(p_email)))
     OR EXISTS(SELECT 1 FROM public.event_guest_list_entries WHERE request_key=p_request_key) THEN
     RETURN QUERY SELECT 'unconfirmed'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  SELECT coalesce(sum(party_size),0),count(*) INTO booked,direct_count FROM public.event_guest_list_entries WHERE event_id=p_event_id AND cancelled_at IS NULL;
  IF booked>=setup.guest_limit OR (window_setup.event_id IS NOT NULL AND direct_count>=window_setup.primary_limit) THEN RETURN QUERY SELECT 'full'::text,NULL::uuid,NULL::integer; RETURN; END IF;
  IF booked+p_party_size>setup.guest_limit THEN RETURN QUERY SELECT 'party_too_large'::text,NULL::uuid,NULL::integer; RETURN; END IF;
  INSERT INTO public.event_guest_list_entries(event_id,request_key,name,email,party_size)
    VALUES(p_event_id,p_request_key,trim(p_name),lower(trim(p_email)),p_party_size) RETURNING id INTO receipt;
  RETURN QUERY SELECT 'confirmed'::text,receipt,p_party_size;
END;
$$;

create or replace function public.nye_admin_add_rsvp(p_actor_id uuid,p_request_key uuid,p_name text,p_email text,p_party_size integer)
returns table(outcome text,confirmation_code uuid,confirmed_party_size integer)
language plpgsql security definer set search_path='' as $$
declare setup public.event_admission_settings%rowtype; prior public.event_guest_list_entries%rowtype; booked bigint; direct_count bigint; window_setup public.nye_primary_rsvp_window%rowtype; receipt uuid; stamp timestamptz;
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
 select * into window_setup from public.nye_primary_rsvp_window where event_id=51;
 if window_setup.event_id is not null and (stamp>=window_setup.cutoff or setup.guest_list_enabled is not true or setup.guest_list_closes_at<=stamp) then return query select 'closed'::text,null::uuid,null::integer;return;end if;
 if stamp>=timestamptz '2027-01-01 03:00:00+00' then return query select 'closed'::text,null::uuid,null::integer; return; end if;
 if exists(select 1 from public.event_guest_list_entries where event_id=51 and email=lower(trim(p_email)))
 then return query select 'duplicate'::text,null::uuid,null::integer; return; end if;
 select coalesce(sum(party_size),0),count(*) into booked,direct_count from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if booked+p_party_size>setup.guest_limit or (window_setup.event_id is not null and direct_count>=window_setup.primary_limit) then return query select 'full'::text,null::uuid,null::integer; return; end if;
 -- Staff-entered record requires manual notification. edited_at intentionally suppresses the
 -- existing automatic mail/recovery paths, including if the previous deployment is restored.
 insert into public.event_guest_list_entries(event_id,request_key,name,email,party_size,created_at,edited_at)
 values(51,p_request_key,trim(p_name),lower(trim(p_email)),p_party_size,stamp,stamp) returning id into receipt;
 insert into public.nye_manual_rsvp_audit(guest_id,actor_id) values(receipt,p_actor_id);
 return query select 'confirmed'::text,receipt,p_party_size;
end;
$$;

create or replace function public.nye_paid_priority_capacity()
returns table(state text,max_party_size integer,reserved_people bigint,reservations bigint,priority_open boolean)
language sql stable security definer set search_path='' as $$
 select case when p.enabled is not true or e.event_date is distinct from date '2026-12-31'
      or not exists(select 1 from public.event_admission_settings a where a.event_id=51 and (a.guest_limit<=100 or exists(select 1 from public.nye_primary_rsvp_window w where w.event_id=51 and w.people_limit=a.guest_limit and a.guest_list_closes_at<=w.cutoff)))
      or statement_timestamp()>=timestamptz '2027-01-01 04:59:00+00' then 'closed'
    when c.guest_list_state='open' then 'waiting'
    when g.reserved_people>=p.people_limit then 'full' else 'open' end,
  case when p.enabled and e.event_date=date '2026-12-31'
      and statement_timestamp()<timestamptz '2027-01-01 04:59:00+00'
      and exists(select 1 from public.event_admission_settings a where a.event_id=51 and (a.guest_limit<=100 or exists(select 1 from public.nye_primary_rsvp_window w where w.event_id=51 and w.people_limit=a.guest_limit and a.guest_list_closes_at<=w.cutoff)))
      and c.guest_list_state in ('full','closed')
    then greatest(0,least(6,p.people_limit-g.reserved_people))::integer else 0 end,
  g.reserved_people,g.reservations,
  statement_timestamp()>=timestamptz '2027-01-01 02:00:00+00' and statement_timestamp()<timestamptz '2027-01-01 04:59:00+00'
 from (select coalesce(sum(party_size),0) reserved_people,count(*) reservations from public.nye_paid_priority_reservations where event_id=51) g
 left join public.nye_paid_priority_settings p on p.event_id=51
 left join public.events e on e.id=51
 cross join public.nye_guest_capacity() c;
$$;

create or replace function public.join_nye_paid_priority(p_name text,p_email text,p_request_key uuid,p_party_size integer)
returns table(outcome text,confirmation_code uuid,confirmed_party_size integer)
language plpgsql security definer set search_path='' as $$
declare setup public.event_admission_settings%rowtype; paid_setup public.nye_paid_priority_settings%rowtype;
 prior public.nye_paid_priority_reservations%rowtype; comp_people bigint; comp_direct bigint; window_setup public.nye_primary_rsvp_window%rowtype; paid_people bigint; receipt uuid;
 now_at timestamptz; clean_email text:=lower(trim(p_email));
begin
 if p_request_key is null or p_name is null or char_length(trim(p_name)) not between 2 and 100 or p_name~'[[:cntrl:]]'
  or clean_email is null or char_length(clean_email) not between 3 and 254
  or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  or p_party_size is null or p_party_size not between 1 and 6 then
  return query select 'invalid'::text,null::uuid,null::integer;return;end if;
 -- Same event lock used for complimentary booking, manual entry, cancellations and door admission.
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31') then
  return query select 'closed'::text,null::uuid,null::integer;return;end if;
 select * into prior from public.nye_paid_priority_reservations where request_key=p_request_key;
 if found then
  if prior.event_id=51 and prior.name=trim(p_name) and prior.email=clean_email and prior.party_size=p_party_size then
    return query select 'confirmed'::text,prior.id,prior.party_size;return;end if;
  return query select 'unconfirmed'::text,null::uuid,null::integer;return;end if;
 select * into paid_setup from public.nye_paid_priority_settings where event_id=51;
 if not found then return query select 'closed'::text,null::uuid,null::integer;return;end if;
 select * into window_setup from public.nye_primary_rsvp_window where event_id=51;
 now_at:=clock_timestamp();
 if paid_setup.enabled is not true or (setup.guest_limit>100 and (window_setup.event_id is null or setup.guest_limit<>window_setup.people_limit or setup.guest_list_closes_at>window_setup.cutoff)) or now_at>=timestamptz '2027-01-01 04:59:00+00' then
  return query select 'closed'::text,null::uuid,null::integer;return;end if;
 select coalesce(sum(party_size),0),count(*) into comp_people,comp_direct from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if setup.guest_list_enabled and setup.guest_list_closes_at>now_at and comp_people<setup.guest_limit and (window_setup.event_id is null or (now_at<window_setup.cutoff and comp_direct<window_setup.primary_limit)) then
  return query select 'waiting'::text,null::uuid,null::integer;return;end if;
 if exists(select 1 from public.event_guest_list_entries where event_id=51 and email=clean_email and cancelled_at is null)
   or exists(select 1 from public.nye_paid_priority_reservations where event_id=51 and email=clean_email) then
  return query select 'unconfirmed'::text,null::uuid,null::integer;return;end if;
 select coalesce(sum(party_size),0) into paid_people from public.nye_paid_priority_reservations where event_id=51;
 if paid_people>=paid_setup.people_limit then return query select 'full'::text,null::uuid,null::integer;return;end if;
 if paid_people+p_party_size>paid_setup.people_limit then return query select 'party_too_large'::text,null::uuid,null::integer;return;end if;
 insert into public.nye_paid_priority_reservations(request_key,name,email,party_size) values(p_request_key,trim(p_name),clean_email,p_party_size) returning id into receipt;
 return query select 'confirmed'::text,receipt,p_party_size;
end;
$$;

-- Existing generic 100+100 protection remains unless a precisely configured event-51
-- override is present. The override cannot be used to increase limits or reopen after 3pm.
create or replace function public.guard_nye_combined_reservation_cap()
returns trigger language plpgsql security definer set search_path='' as $$
declare w public.nye_primary_rsvp_window%rowtype;
begin
 if new.event_id<>51 then return new; end if;
 select * into w from public.nye_primary_rsvp_window where event_id=51;
 if found then
  if new.guest_limit is distinct from w.people_limit or new.guest_list_closes_at is null
    or new.guest_list_closes_at>w.cutoff
    or (new.guest_list_enabled and clock_timestamp()>=w.cutoff)
  then raise exception using errcode='23514',message='NYE approved dual capacity or 3pm cutoff cannot be exceeded';end if;
 elsif new.guest_limit>100 and
   ((exists(select 1 from public.nye_paid_priority_settings p where p.event_id=51 and p.enabled))
     or exists(select 1 from public.nye_paid_priority_reservations r where r.event_id=51)) then
  raise exception using errcode='23514',message='NYE complimentary allocation cannot exceed 100 while paid priority inventory is enabled or reserved';
 end if;
 return new;
end;
$$;
drop trigger nye_priority_combined_cap_guard on public.event_admission_settings;
create trigger nye_priority_combined_cap_guard before update of guest_limit,guest_list_enabled,guest_list_closes_at on public.event_admission_settings
 for each row execute function public.guard_nye_combined_reservation_cap();
commit;
