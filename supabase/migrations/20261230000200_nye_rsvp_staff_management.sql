-- NYE RSVP corrections/cancellations. Additive; existing guest codes and receipts are preserved.
-- Apply only with approval, at production project verified by owner, before its corresponding web/API release.
begin;
alter table public.event_guest_list_entries add column if not exists revision integer not null default 1 check(revision > 0);
alter table public.event_guest_list_entries add column if not exists edited_at timestamptz;
alter table public.event_guest_list_entries add column if not exists cancelled_at timestamptz;
alter table public.event_guest_list_entries add column if not exists cancelled_by uuid;
alter table public.event_guest_list_entries add constraint event_guest_list_cancel_actor_ck
  check ((cancelled_at is null) = (cancelled_by is null));
create index if not exists nye_guest_list_active_idx on public.event_guest_list_entries(event_id,created_at)
  where cancelled_at is null;

create table public.nye_rsvp_audit (
  guest_id uuid not null references public.event_guest_list_entries(id) on delete restrict,
  revision integer not null check (revision > 1),
  action text not null check(action in ('edit','cancel')),
  actor_id uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  previous_name text not null, previous_email text not null,
  new_name text not null,new_email text not null,
  primary key(guest_id,revision)
);
alter table public.nye_rsvp_audit enable row level security;
revoke all on public.nye_rsvp_audit from public,anon,authenticated,service_role;
-- Audit only through service-owned security-definer procedure. No client access.
grant select on public.nye_rsvp_audit to service_role;

create function public.manage_nye_rsvp_revision(
  p_guest_id uuid,p_expected_revision integer,p_actor_id uuid,p_action text,p_name text,p_email text,
  p_table_reconciliation_confirmed boolean
) returns table(outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  prior public.event_guest_list_entries%rowtype;
  new_name text; new_email text; has_table boolean := false; changed_time timestamptz;
begin
  if p_guest_id is null or p_actor_id is null or p_expected_revision is null or p_expected_revision < 1
     or p_action is null or p_action not in ('edit','cancel') then
    return query select 'invalid'::text; return;
  end if;
  -- Serialize capacity changes with the original join RPC, then serialize with table prepares.
  perform 1 from public.event_admission_settings where event_id=51 for update;
  if not found then return query select 'not_found'::text; return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_guest_id::text,51));
  changed_time:=clock_timestamp();
  if changed_time>=timestamptz '2027-01-01 07:00:00+00' then return query select 'closed'::text; return; end if;
  select g.* into prior from public.event_guest_list_entries g
    join public.events e on e.id=g.event_id and e.event_date=date '2026-12-31'
    where g.id=p_guest_id and g.event_id=51 for update of g;
  if not found or prior.cancelled_at is not null then return query select 'not_found'::text; return; end if;
  if prior.revision<>p_expected_revision then return query select 'stale'::text; return; end if;
  if p_action='cancel' then
    if p_table_reconciliation_confirmed is not true then return query select 'invalid'::text; return; end if;
    -- Every associated table record stays in its ledger as history. Staff must separately
    -- reconcile any table/guest notification; this does not send a cancellation email.
    update public.event_guest_list_entries set cancelled_at=changed_time,cancelled_by=p_actor_id,revision=prior.revision+1
      where id=prior.id;
    insert into public.nye_rsvp_audit(guest_id,revision,action,actor_id,changed_at,previous_name,previous_email,new_name,new_email)
      values(prior.id,prior.revision+1,'cancel',p_actor_id,changed_time,prior.name,prior.email,prior.name,prior.email);
    return query select 'cancelled'::text; return;
  end if;
  new_name:=trim(p_name);
  new_email:=coalesce(lower(trim(p_email)),prior.email);
  if new_name is null or char_length(new_name) not between 2 and 100 or new_name ~ '[[:cntrl:]]'
     or char_length(new_email) not between 3 and 254 or new_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    return query select 'invalid'::text; return;
  end if;
  if new_name=prior.name and new_email=prior.email then return query select 'already_current'::text; return; end if;
  -- Immutable table email payload: no change to a guest with a table ledger until the owner reconciles it.
  if pg_catalog.to_regclass('public.nye_table_reservations') is not null then
    execute 'select exists(select 1 from public.nye_table_reservations where guest_id=$1)' into has_table using prior.id;
  end if;
  if has_table then return query select 'table_exists'::text; return; end if;
  if exists(select 1 from public.event_guest_list_entries g where g.event_id=51 and g.email=new_email and g.id<>prior.id)
    then return query select 'duplicate_email'::text; return; end if;
  update public.event_guest_list_entries set name=new_name,email=new_email,edited_at=changed_time,revision=prior.revision+1
    where id=prior.id;
  insert into public.nye_rsvp_audit(guest_id,revision,action,actor_id,changed_at,previous_name,previous_email,new_name,new_email)
    values(prior.id,prior.revision+1,'edit',p_actor_id,changed_time,prior.name,prior.email,new_name,new_email);
  return query select 'changed'::text;
end;
$$;
revoke all on function public.manage_nye_rsvp_revision(uuid,integer,uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.manage_nye_rsvp_revision(uuid,integer,uuid,text,text,text,boolean) to service_role;

-- Keep canceled rows and the original unique event/email and request-key constraints.
-- Cancel frees one capacity slot; a canceled address cannot silently recreate a reservation.
create or replace function public.join_event_guest_list(p_event_id integer,p_name text,p_email text,p_request_key uuid)
returns table(outcome text,confirmation_code uuid)
language plpgsql security definer set search_path = '' as $$
declare setup public.event_admission_settings%rowtype; receipt uuid; cancellation timestamptz;
begin
  select * into setup from public.event_admission_settings where event_id=p_event_id for update;
  if not found then return query select 'closed'::text,null::uuid; return; end if;
  select id,cancelled_at into receipt,cancellation from public.event_guest_list_entries
    where event_id=p_event_id and request_key=p_request_key and email=lower(trim(p_email));
  if found then
    return query select (case when cancellation is null then 'confirmed' else 'unconfirmed' end)::text,
      (case when cancellation is null then receipt else null::uuid end); return;
  end if;
  if not setup.guest_list_enabled or setup.guest_list_closes_at<=clock_timestamp() then
    return query select 'closed'::text,null::uuid; return;
  end if;
  if exists(select 1 from public.event_guest_list_entries where event_id=p_event_id and (email=lower(trim(p_email)) or request_key=p_request_key)) then
    return query select 'unconfirmed'::text,null::uuid; return;
  end if;
  if (select count(*) from public.event_guest_list_entries where event_id=p_event_id and cancelled_at is null)>=setup.guest_limit then
    return query select 'full'::text,null::uuid; return;
  end if;
  insert into public.event_guest_list_entries(event_id,request_key,name,email)
    values(p_event_id,p_request_key,trim(p_name),lower(trim(p_email))) returning id into receipt;
  return query select 'confirmed'::text,receipt;
end;
$$;
revoke execute on function public.join_event_guest_list(integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.join_event_guest_list(integer,text,text,uuid) to service_role;
commit;
