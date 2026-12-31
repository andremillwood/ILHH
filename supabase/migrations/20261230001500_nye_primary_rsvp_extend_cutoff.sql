-- Owner-approved one-event extension: 3pm -> 5pm Jamaica; caps and bookings unchanged.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
do $$
declare setup public.event_admission_settings%rowtype; window_setup public.nye_primary_rsvp_window%rowtype;
begin
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31')
 then raise exception 'Exact NYE event not found';end if;
 select * into window_setup from public.nye_primary_rsvp_window where event_id=51;
 if found then
  if setup.guest_limit<>150 or setup.guest_list_enabled is not true
    or setup.guest_list_closes_at is distinct from timestamptz '2026-12-31 20:00:00+00'
    or window_setup.primary_limit<>100 or window_setup.people_limit<>150
    or window_setup.cutoff is distinct from timestamptz '2026-12-31 20:00:00+00'
    or clock_timestamp()>=timestamptz '2026-12-31 20:00:00+00'
    or not exists(select 1 from public.nye_paid_priority_settings where event_id=51 and enabled and people_limit=100)
  then raise exception 'Current NYE dual-cap window does not match the approved 3pm-to-5pm extension';end if;
 end if;
 alter table public.nye_primary_rsvp_window drop constraint nye_primary_rsvp_window_cutoff_check;
 update public.nye_primary_rsvp_window set cutoff=timestamptz '2026-12-31 22:00:00+00' where event_id=51;
 alter table public.nye_primary_rsvp_window add constraint nye_primary_rsvp_window_cutoff_check
  check(cutoff=timestamptz '2026-12-31 22:00:00+00');
 if window_setup.event_id=51 then
  update public.event_admission_settings set guest_list_closes_at=timestamptz '2026-12-31 22:00:00+00' where event_id=51;
 end if;
end;
$$;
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
  then raise exception using errcode='23514',message='NYE approved dual capacity or approved cutoff cannot be exceeded';end if;
 elsif new.guest_limit>100 and
   ((exists(select 1 from public.nye_paid_priority_settings p where p.event_id=51 and p.enabled))
     or exists(select 1 from public.nye_paid_priority_reservations r where r.event_id=51)) then
  raise exception using errcode='23514',message='NYE complimentary allocation cannot exceed 100 while paid priority inventory is enabled or reserved';
 end if;
 return new;
end;
$$;
commit;
