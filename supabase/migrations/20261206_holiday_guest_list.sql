-- Additive, closed-by-default RSVP controls for the separate holiday guest list.
BEGIN;

create table if not exists public.event_admission_settings (
  event_id integer primary key references public.events(id) on delete cascade,
  guest_limit integer not null default 0 check (guest_limit between 0 and 5000),
  guest_list_closes_at timestamptz,
  guest_list_enabled boolean not null default false,
  presold_checkout_url text,
  presold_closes_at timestamptz,
  presold_enabled boolean not null default false,
  check (not guest_list_enabled or (guest_limit > 0 and guest_list_closes_at is not null)),
  check (not presold_enabled or (presold_checkout_url like 'https://%' and presold_checkout_url is not null and presold_closes_at is not null))
);
alter table public.event_admission_settings enable row level security;
revoke all on public.event_admission_settings from public, anon, authenticated;
grant select, insert, update on public.event_admission_settings to service_role;

create table if not exists public.event_guest_list_entries (
  id uuid primary key default gen_random_uuid(),
  event_id integer not null references public.events(id) on delete cascade,
  request_key uuid not null unique,
  name text not null check (char_length(name) between 2 and 100),
  email text not null check (char_length(email) between 3 and 254),
  created_at timestamptz not null default now(),
  unique (event_id, email)
);
alter table public.event_guest_list_entries enable row level security;
revoke all on public.event_guest_list_entries from public, anon, authenticated;
grant select on public.event_guest_list_entries to service_role;

create or replace function public.join_event_guest_list(p_event_id integer, p_name text, p_email text, p_request_key uuid)
returns table(outcome text, confirmation_code uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  setup public.event_admission_settings%rowtype;
  receipt uuid;
begin
  -- Lock the event's control row before checking capacity and inserting.
  select * into setup from public.event_admission_settings
    where event_id = p_event_id for update;
  if not found then
    return query select 'closed'::text, null::uuid;
    return;
  end if;
  -- A retry with the same private request key can recover its own confirmation,
  -- but a fresh request cannot retrieve another guest's confirmation code.
  select id into receipt from public.event_guest_list_entries
    where event_id = p_event_id and request_key = p_request_key and email = lower(trim(p_email));
  if found then
    return query select 'confirmed'::text, receipt;
    return;
  end if;
  if not setup.guest_list_enabled or setup.guest_list_closes_at <= clock_timestamp() then
    return query select 'closed'::text, null::uuid;
    return;
  end if;
  if exists (select 1 from public.event_guest_list_entries
    where event_id = p_event_id and email = lower(trim(p_email))) then
    return query select 'unconfirmed'::text, null::uuid;
    return;
  end if;
  if (select count(*) from public.event_guest_list_entries where event_id = p_event_id) >= setup.guest_limit then
    return query select 'full'::text, null::uuid;
    return;
  end if;
  insert into public.event_guest_list_entries(event_id, request_key, name, email)
    values (p_event_id, p_request_key, trim(p_name), lower(trim(p_email)))
    returning id into receipt;
  return query select 'confirmed'::text, receipt;
end;
$$;
revoke execute on function public.join_event_guest_list(integer,text,text,uuid) from public, anon, authenticated;
grant execute on function public.join_event_guest_list(integer,text,text,uuid) to service_role;

COMMIT;
