-- Apply only after explicit approval, exact deployed schema verification, and before 3pm Jamaica.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
do $$
declare setup public.event_admission_settings%rowtype; direct_count bigint; headcount bigint;
begin
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or setup.guest_limit<>100 or clock_timestamp()>=timestamptz '2026-12-31 20:00:00+00'
 or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31')
 or not exists(select 1 from public.nye_paid_priority_settings where event_id=51 and enabled and people_limit=100)
 or exists(select 1 from public.nye_primary_rsvp_window where event_id=51)
 then raise exception 'NYE current allocation, paid inventory or approved activation window does not match';end if;
 select count(*),coalesce(sum(party_size),0) into direct_count,headcount from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if direct_count>=100 or headcount>=150 then raise exception 'No remaining approved complimentary capacity';end if;
 insert into public.nye_primary_rsvp_window values(51,100,150,timestamptz '2026-12-31 20:00:00+00');
 update public.event_admission_settings set guest_limit=150,guest_list_enabled=true,guest_list_closes_at=timestamptz '2026-12-31 20:00:00+00' where event_id=51;
end;
$$;
commit;
