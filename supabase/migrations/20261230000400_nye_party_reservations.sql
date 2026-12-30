-- Add guest-party headcount to NYE reservations only. Existing confirmations remain one person.
BEGIN;
ALTER TABLE public.event_guest_list_entries ADD COLUMN party_size integer NOT NULL DEFAULT 1 CHECK (party_size between 1 and 6);
ALTER TABLE public.event_guest_list_entries ADD CONSTRAINT nye_party_event_scope_ck CHECK(event_id=51 OR party_size=1);
CREATE FUNCTION public.nye_guest_capacity()
RETURNS TABLE(reservations bigint,attendees bigint,available_party_size integer,guest_list_state text)
LANGUAGE sql SECURITY DEFINER SET search_path='' STABLE AS $$
 SELECT g.reservations,g.attendees,
   CASE WHEN e.event_date=date '2026-12-31' AND s.guest_list_enabled AND s.guest_list_closes_at>statement_timestamp()
    THEN greatest(0,least(6,s.guest_limit-g.attendees))::integer ELSE 0 END,
   CASE WHEN e.event_date IS DISTINCT FROM date '2026-12-31' OR s.guest_list_enabled IS NOT TRUE
    OR s.guest_list_closes_at IS NULL OR s.guest_list_closes_at<=statement_timestamp() THEN 'closed'
    WHEN g.attendees>=s.guest_limit THEN 'full' ELSE 'open' END
 FROM (SELECT count(*) reservations,coalesce(sum(party_size),0) attendees FROM public.event_guest_list_entries WHERE event_id=51 AND cancelled_at IS NULL) g
 LEFT JOIN public.event_admission_settings s ON s.event_id=51
 LEFT JOIN public.events e ON e.id=51;
$$;
REVOKE ALL ON FUNCTION public.nye_guest_capacity() FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nye_guest_capacity() TO service_role;

-- Original private request key and event/email uniqueness remain unchanged. Lock capacity row first,
-- as cancellation/management already does. Retry returns persisted headcount, never expands it.
CREATE FUNCTION public.join_event_guest_list(p_event_id integer,p_name text,p_email text,p_request_key uuid,p_party_size integer)
RETURNS TABLE(outcome text,confirmation_code uuid,confirmed_party_size integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE setup public.event_admission_settings%ROWTYPE; receipt uuid; cancellation timestamptz; actual_size integer; booked bigint;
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
  IF NOT setup.guest_list_enabled OR setup.guest_list_closes_at<=clock_timestamp() THEN
     RETURN QUERY SELECT 'closed'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM public.event_guest_list_entries WHERE event_id=p_event_id AND email=lower(trim(p_email)))
     OR EXISTS(SELECT 1 FROM public.event_guest_list_entries WHERE request_key=p_request_key) THEN
     RETURN QUERY SELECT 'unconfirmed'::text,NULL::uuid,NULL::integer; RETURN;
  END IF;
  SELECT coalesce(sum(party_size),0) INTO booked FROM public.event_guest_list_entries WHERE event_id=p_event_id AND cancelled_at IS NULL;
  IF booked>=setup.guest_limit THEN RETURN QUERY SELECT 'full'::text,NULL::uuid,NULL::integer; RETURN; END IF;
  IF booked+p_party_size>setup.guest_limit THEN RETURN QUERY SELECT 'party_too_large'::text,NULL::uuid,NULL::integer; RETURN; END IF;
  INSERT INTO public.event_guest_list_entries(event_id,request_key,name,email,party_size)
    VALUES(p_event_id,p_request_key,trim(p_name),lower(trim(p_email)),p_party_size) RETURNING id INTO receipt;
  RETURN QUERY SELECT 'confirmed'::text,receipt,p_party_size;
END;
$$;
REVOKE ALL ON FUNCTION public.join_event_guest_list(integer,text,text,uuid,integer) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.join_event_guest_list(integer,text,text,uuid,integer) TO service_role;
-- Preserve the old API for cached clients/older deployment; it also counts actual people, not rows.
CREATE OR REPLACE FUNCTION public.join_event_guest_list(p_event_id integer,p_name text,p_email text,p_request_key uuid)
RETURNS TABLE(outcome text,confirmation_code uuid)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT r.outcome,r.confirmation_code FROM public.join_event_guest_list(p_event_id,p_name,p_email,p_request_key,1) r;
$$;
REVOKE ALL ON FUNCTION public.join_event_guest_list(integer,text,text,uuid) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.join_event_guest_list(integer,text,text,uuid) TO service_role;
COMMIT;
