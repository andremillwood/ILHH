-- Standalone NYE-only unpaid priority reservations; CLOSED until separately enabled.
-- No existing event settings, complimentary guest rows, gate receipts or mail records are changed.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
create table public.nye_paid_priority_settings (
 event_id integer primary key references public.events(id) on delete restrict check(event_id=51),
 enabled boolean not null default false,
 people_limit integer not null default 100 check(people_limit=100)
);
create table public.nye_paid_priority_reservations (
 id uuid primary key default gen_random_uuid(),
 event_id integer not null default 51 references public.events(id) on delete restrict check(event_id=51),
 request_key uuid not null unique,
 name text not null check(char_length(name) between 2 and 100 and name !~ '[[:cntrl:]]'),
 email text not null check(char_length(email) between 3 and 254 and email=lower(trim(email))),
 party_size integer not null check(party_size between 1 and 6),
 created_at timestamptz not null default clock_timestamp(),
 unique(event_id,email)
);
create table public.nye_paid_priority_admissions (
 request_id uuid primary key references public.nye_gate_entries(request_id) on delete restrict,
 reservation_id uuid not null references public.nye_paid_priority_reservations(id) on delete restrict,
 priority_used boolean not null
);
create index nye_paid_priority_admissions_reservation_idx on public.nye_paid_priority_admissions(reservation_id);
alter table public.nye_paid_priority_settings enable row level security;
alter table public.nye_paid_priority_reservations enable row level security;
alter table public.nye_paid_priority_admissions enable row level security;
revoke all on public.nye_paid_priority_settings,public.nye_paid_priority_reservations,public.nye_paid_priority_admissions from public,anon,authenticated,service_role;
grant select on public.nye_paid_priority_settings,public.nye_paid_priority_reservations,public.nye_paid_priority_admissions to service_role;
-- No live enrollment by migration. A separate exact event-51 enable decision is required.

create function public.nye_paid_priority_capacity()
returns table(state text,max_party_size integer,reserved_people bigint,reservations bigint,priority_open boolean)
language sql stable security definer set search_path='' as $$
 select case when p.enabled is not true or e.event_date is distinct from date '2026-12-31'
      or not exists(select 1 from public.event_admission_settings a where a.event_id=51 and a.guest_limit<=100)
      or statement_timestamp()>=timestamptz '2027-01-01 04:59:00+00' then 'closed'
    when c.guest_list_state='open' then 'waiting'
    when g.reserved_people>=p.people_limit then 'full' else 'open' end,
  case when p.enabled and e.event_date=date '2026-12-31'
      and statement_timestamp()<timestamptz '2027-01-01 04:59:00+00'
      and exists(select 1 from public.event_admission_settings a where a.event_id=51 and a.guest_limit<=100)
      and c.guest_list_state in ('full','closed')
    then greatest(0,least(6,p.people_limit-g.reserved_people))::integer else 0 end,
  g.reserved_people,g.reservations,
  statement_timestamp()>=timestamptz '2027-01-01 02:00:00+00' and statement_timestamp()<timestamptz '2027-01-01 04:59:00+00'
 from (select coalesce(sum(party_size),0) reserved_people,count(*) reservations from public.nye_paid_priority_reservations where event_id=51) g
 left join public.nye_paid_priority_settings p on p.event_id=51
 left join public.events e on e.id=51
 cross join public.nye_guest_capacity() c;
$$;
revoke all on function public.nye_paid_priority_capacity() from public,anon,authenticated,service_role;
grant execute on function public.nye_paid_priority_capacity() to service_role;

-- Separate printable list projection, never contact or code, does not assert payment.
create function public.nye_paid_priority_print_snapshot()
returns table(as_of timestamptz,reservations bigint,attendees bigint,print_rows jsonb)
language sql stable security definer set search_path='' as $$
 select statement_timestamp(),count(*),coalesce(sum(party_size),0),
   coalesce(jsonb_agg(jsonb_build_object('name',name,'partySize',party_size) order by lower(name),id),'[]'::jsonb)
 from public.nye_paid_priority_reservations
 where event_id=51 and exists(select 1 from public.events e where e.id=51 and e.event_date=date '2026-12-31');
$$;
revoke all on function public.nye_paid_priority_print_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.nye_paid_priority_print_snapshot() to service_role;

-- Fail-closed atomic network quota; keyed hash supplied only by the verified server.
create function public.consume_nye_paid_priority_rate(p_key text)
returns boolean language plpgsql security definer set search_path='' as $$
declare accepted integer;
begin
 if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false;end if;
 insert into public.rate_limit_events(bucket,key,count,window_start)
 values('nye_paid_priority',p_key,1,date_trunc('hour',clock_timestamp()))
 on conflict(bucket,key,window_start) do update set count=public.rate_limit_events.count+1,updated_at=clock_timestamp()
 where public.rate_limit_events.count<6 returning count into accepted;
 return accepted is not null;
end;
$$;
revoke all on function public.consume_nye_paid_priority_rate(text) from public,anon,authenticated,service_role;
grant execute on function public.consume_nye_paid_priority_rate(text) to service_role;

create function public.join_nye_paid_priority(p_name text,p_email text,p_request_key uuid,p_party_size integer)
returns table(outcome text,confirmation_code uuid,confirmed_party_size integer)
language plpgsql security definer set search_path='' as $$
declare setup public.event_admission_settings%rowtype; paid_setup public.nye_paid_priority_settings%rowtype;
 prior public.nye_paid_priority_reservations%rowtype; comp_people bigint; paid_people bigint; receipt uuid;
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
 now_at:=clock_timestamp();
 if not found or paid_setup.enabled is not true or setup.guest_limit>100 or now_at>=timestamptz '2027-01-01 04:59:00+00' then
  return query select 'closed'::text,null::uuid,null::integer;return;end if;
 select coalesce(sum(party_size),0) into comp_people from public.event_guest_list_entries where event_id=51 and cancelled_at is null;
 if setup.guest_list_enabled and setup.guest_list_closes_at>now_at and comp_people<setup.guest_limit then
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
revoke all on function public.join_nye_paid_priority(text,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.join_nye_paid_priority(text,text,uuid,integer) to service_role;

-- Keep the separately approved allocation at 100 complimentary +100 paid, without
-- changing the current complimentary settings. A later capacity increase needs new review.
create function public.guard_nye_combined_reservation_cap()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.event_id=51 and new.guest_limit>100 and
   ((exists(select 1 from public.nye_paid_priority_settings p where p.event_id=51 and p.enabled))
     or exists(select 1 from public.nye_paid_priority_reservations r where r.event_id=51)) then
  raise exception using errcode='23514',message='NYE complimentary allocation cannot exceed 100 while paid priority inventory is enabled or reserved';
 end if;
 return new;
end;
$$;
revoke all on function public.guard_nye_combined_reservation_cap() from public,anon,authenticated,service_role;
create trigger nye_priority_combined_cap_guard before update of guest_limit on public.event_admission_settings
 for each row execute function public.guard_nye_combined_reservation_cap();

-- Prevent the same email getting a second active complimentary reservation after paid booking,
-- including old clients and owner-manual entry. Existing rows remain untouched.
create function public.guard_nye_priority_duplicate()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.event_id=51 and new.cancelled_at is null and
   (tg_op='INSERT' or new.email is distinct from old.email or new.cancelled_at is distinct from old.cancelled_at) and
   exists(select 1 from public.nye_paid_priority_reservations p where p.event_id=51 and p.email=lower(trim(new.email))) then
  raise exception using errcode='23505',message='An existing paid-priority RSVP uses these contact details';
 end if;
 return new;
end;
$$;
revoke all on function public.guard_nye_priority_duplicate() from public,anon,authenticated,service_role;
create trigger nye_priority_duplicate_guard before insert or update of email,cancelled_at on public.event_guest_list_entries
 for each row execute function public.guard_nye_priority_duplicate();

-- Link only a real gate receipt with exact collected payment to an unpaid paid-reservation.
-- The original gate ledger remains the single admission/revenue ledger. Same lock and idempotency.
create function public.record_nye_paid_priority_entry(p_request_id uuid,p_reservation_id uuid,p_headcount integer,p_expected_amount integer,p_payment_method text,p_actor_id uuid,p_opt_in_email text)
returns table(outcome text,entry_id uuid,admission_kind text,headcount integer,amount_jmd integer)
language plpgsql security definer set search_path='' as $$
declare prior public.nye_paid_priority_admissions%rowtype; reservation public.nye_paid_priority_reservations%rowtype;
 used_people bigint; result record; now_at timestamptz;
begin
 if p_request_id is null or p_reservation_id is null or p_actor_id is null or p_headcount is null or p_headcount not between 1 and 6
  or p_expected_amount is distinct from p_headcount*2000 or p_payment_method is null or p_payment_method not in ('cash','card','transfer','other') then
  return query select 'invalid'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
 perform 1 from public.event_admission_settings where event_id=51 for update;
 if not found or not exists(select 1 from public.events where id=51 and event_date=date '2026-12-31') then
  return query select 'closed'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
 select * into prior from public.nye_paid_priority_admissions where request_id=p_request_id;
 if found then
  if prior.reservation_id<>p_reservation_id then return query select 'conflict'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
  return query select * from public.record_nye_gate_entry(p_request_id,null,p_headcount,p_expected_amount,p_payment_method,p_actor_id,p_opt_in_email);return;
 end if;
 if exists(select 1 from public.nye_gate_entries where request_id=p_request_id) then
  return query select 'conflict'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
 select * into reservation from public.nye_paid_priority_reservations where id=p_reservation_id and event_id=51 for update;
 if not found then return query select 'not_found'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
 select coalesce(sum(g.headcount),0) into used_people from public.nye_paid_priority_admissions a join public.nye_gate_entries g on g.request_id=a.request_id where a.reservation_id=p_reservation_id;
 if used_people+p_headcount>reservation.party_size then return query select 'party_limit'::text,null::uuid,null::text,null::integer,null::integer;return;end if;
 now_at:=clock_timestamp();
 -- The gate RPC itself enforces gate opening/closing, price, consent and recorded payment method.
 select * into result from public.record_nye_gate_entry(p_request_id,null,p_headcount,p_expected_amount,p_payment_method,p_actor_id,p_opt_in_email);
 if result.outcome='recorded' then
  insert into public.nye_paid_priority_admissions(request_id,reservation_id,priority_used) values(p_request_id,p_reservation_id,now_at<timestamptz '2027-01-01 04:59:00+00');
 end if;
 return query select result.outcome,result.entry_id,result.admission_kind,result.headcount,result.amount_jmd;
end;
$$;
revoke all on function public.record_nye_paid_priority_entry(uuid,uuid,integer,integer,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.record_nye_paid_priority_entry(uuid,uuid,integer,integer,text,uuid,text) to service_role;
commit;
