-- Internal, append-only table reservation revisions for NYE. Do not apply until approved.
-- RSVP admission remains separate; a table does not create more guest-list entries or payment.
BEGIN;
create table public.nye_table_reservations (
  guest_id uuid not null references public.event_guest_list_entries(id) on delete restrict,
  event_id integer not null references public.events(id) on delete restrict check (event_id = 51),
  revision integer not null check (revision between 1 and 100),
  party_size integer not null check (party_size between 1 and 100),
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default clock_timestamp(),
  first_attempt_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz,
  provider_message_id text check (provider_message_id is null or char_length(provider_message_id) between 1 and 200),
  check ((accepted_at is null) = (provider_message_id is null)),
  check (accepted_at is null or accepted_at >= first_attempt_at),
  primary key (guest_id, revision)
);
alter table public.nye_table_reservations enable row level security;
revoke all on public.nye_table_reservations from public, anon, authenticated, service_role;
grant select, insert on public.nye_table_reservations to service_role;
grant update (accepted_at, provider_message_id) on public.nye_table_reservations to service_role;
-- Only the server's service role may operate this ledger. No client policies.
create function public.prepare_nye_table_reservation(
  p_guest_id uuid, p_expected_revision integer, p_party_size integer,
  p_actor_id uuid, p_action text, p_availability_confirmed boolean
) returns table (
  outcome text, booking_revision integer, booking_party_size integer,
  booking_confirmed_at timestamptz, booking_first_attempt_at timestamptz,
  booking_accepted_at timestamptz
)
language plpgsql security invoker set search_path = ''
as $$
declare
  prior public.nye_table_reservations%rowtype;
  saved public.nye_table_reservations%rowtype;
  checked_at timestamptz;
begin
  if p_guest_id is null or p_expected_revision is null or p_expected_revision < 0
     or p_actor_id is null or p_action is null or p_action not in ('confirm', 'retry')
     or p_party_size is null or p_party_size < 1 or p_party_size > 100 then
    return query select 'invalid'::text, null::integer, null::integer, null::timestamptz, null::timestamptz, null::timestamptz;
    return;
  end if;
  -- Serialize all revisions for a single guest, without modifying/locking the read-only admission table.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_guest_id::text, 51));
  checked_at := clock_timestamp();
  if not exists (
    select 1 from public.event_guest_list_entries g
    join public.events e on e.id = g.event_id
    where g.id = p_guest_id and g.event_id = 51 and g.cancelled_at is null and e.event_date = date '2026-12-31'
  ) then
    return query select 'not_found'::text, null::integer, null::integer, null::timestamptz, null::timestamptz, null::timestamptz;
    return;
  end if;
  select r.* into prior from public.nye_table_reservations r
    where r.guest_id = p_guest_id order by r.revision desc limit 1;
  if checked_at >= timestamptz '2027-01-01 02:00:00+00' then
    return query select 'closed'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  elsif coalesce(prior.revision, 0) <> p_expected_revision then
    return query select 'stale'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  elsif p_action = 'retry' then
    if prior.revision is null or prior.party_size <> p_party_size then
      return query select 'stale'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
    elsif prior.accepted_at is not null then
      return query select 'already_accepted'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
    elsif checked_at - prior.first_attempt_at >= interval '23 hours' then
      return query select 'review'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
    else
      return query select 'send'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
    end if;
  elsif p_availability_confirmed is not true then
    return query select 'availability_required'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  elsif prior.revision is not null and prior.party_size = p_party_size then
    return query select (case when prior.accepted_at is not null then 'already_accepted' else 'pending_retry' end)::text,
      prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  elsif prior.revision is not null and prior.accepted_at is null then
    return query select 'pending_retry'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  elsif coalesce(prior.revision, 0) >= 100 then
    return query select 'review'::text, prior.revision, prior.party_size, prior.confirmed_at, prior.first_attempt_at, prior.accepted_at;
  else
    insert into public.nye_table_reservations (guest_id,event_id,revision,party_size,confirmed_by,confirmed_at,first_attempt_at)
      values (p_guest_id,51,coalesce(prior.revision,0)+1,p_party_size,p_actor_id,checked_at,checked_at)
      returning * into saved;
    return query select 'send'::text, saved.revision,saved.party_size,saved.confirmed_at,saved.first_attempt_at,saved.accepted_at;
  end if;
end
$$;
revoke all on function public.prepare_nye_table_reservation(uuid,integer,integer,uuid,text,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.prepare_nye_table_reservation(uuid,integer,integer,uuid,text,boolean) to service_role;

-- Record only a provider-accepted ID. Use the database clock, not a browser/server clock.
-- A concurrent same-key retry can read the already-recorded acceptance, without overwriting it.
create function public.accept_nye_table_reservation_email(
  p_guest_id uuid, p_revision integer, p_provider_message_id text
) returns table (receipt_accepted_at timestamptz)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_guest_id is null or p_revision is null or p_revision < 1
     or p_provider_message_id is null or char_length(p_provider_message_id) not between 1 and 200 then
    return;
  end if;
  update public.nye_table_reservations r
    set accepted_at = clock_timestamp(), provider_message_id = p_provider_message_id
    where r.event_id = 51 and r.guest_id = p_guest_id and r.revision = p_revision and r.accepted_at is null;
  return query select r.accepted_at from public.nye_table_reservations r
    where r.event_id = 51 and r.guest_id = p_guest_id and r.revision = p_revision
      and r.provider_message_id = p_provider_message_id;
end
$$;
revoke all on function public.accept_nye_table_reservation_email(uuid,integer,text) from public, anon, authenticated, service_role;
grant execute on function public.accept_nye_table_reservation_email(uuid,integer,text) to service_role;
COMMIT;
