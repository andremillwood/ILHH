-- Emergency stop after approved activation: never delete/reduce guests or paid priority rows.
-- Keep dual-cap schema and paid priority admission available. Event 51 only.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
do $$
begin
 perform 1 from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.nye_primary_rsvp_window where event_id=51 and primary_limit=100 and people_limit=150 and cutoff=timestamptz '2026-12-31 20:00:00+00')
 then raise exception 'Exact approved NYE allocation not found';end if;
 update public.event_admission_settings set guest_list_enabled=false where event_id=51;
end;
$$;
commit;
