-- Separate activation, ONLY after exact founder approval and live source verification.
-- Existing complimentary settings and guest entries are never mutated.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
do $$
declare setup public.event_admission_settings%rowtype;
begin
 select * into setup from public.event_admission_settings where event_id=51 for update;
 if not found or setup.guest_limit<>100
  or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31')
  or clock_timestamp()>=timestamptz '2027-01-01 04:59:00+00'
 then raise exception 'NYE event, current 100-person complimentary allocation or priority window does not match';end if;
 if exists(select 1 from public.nye_paid_priority_settings where event_id=51)
 then raise exception 'Paid priority settings already exist; read back before further action';end if;
 insert into public.nye_paid_priority_settings(event_id,enabled,people_limit) values(51,true,100);
end;
$$;
commit;
