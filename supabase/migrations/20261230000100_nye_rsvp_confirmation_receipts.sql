-- Optional, separately approved persistence for existing NYE RSVP email acceptance.
-- The existing receipt_key is SHA-256 of an event-scoped private RSVP reference.
-- Never copy email addresses, RSVP codes, or guest names to this ledger.
BEGIN;
create table public.nye_rsvp_confirmation_receipts (
  receipt_key text primary key check (receipt_key ~ '^[0-9a-f]{64}$'),
  event_id integer not null references public.events(id) on delete restrict check (event_id = 51),
  accepted_at timestamptz not null default clock_timestamp(),
  provider_message_id text not null unique check (char_length(provider_message_id) between 1 and 200)
);
alter table public.nye_rsvp_confirmation_receipts enable row level security;
revoke all on public.nye_rsvp_confirmation_receipts from public, anon, authenticated, service_role;
grant select, insert on public.nye_rsvp_confirmation_receipts to service_role;
-- API migration/reconciliation is a separate prerequisite: preserve any existing accepted
-- analytics evidence, use the same idempotency key, never blindly resend expired/unknown outcomes.
COMMIT;
