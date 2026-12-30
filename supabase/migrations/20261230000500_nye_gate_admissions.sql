-- NYE-only immutable door admissions; no payment processing or member/profile creation.
BEGIN;
CREATE TABLE public.nye_gate_entries (
  request_id uuid PRIMARY KEY,
  event_id integer NOT NULL DEFAULT 51 REFERENCES public.events(id) ON DELETE RESTRICT CHECK(event_id=51),
  guest_id uuid REFERENCES public.event_guest_list_entries(id) ON DELETE RESTRICT,
  headcount integer NOT NULL CHECK(headcount BETWEEN 1 AND 20),
  admission_kind text NOT NULL CHECK(admission_kind IN ('complimentary','paid')),
  amount_jmd integer NOT NULL,
  payment_method text,
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  email_opt_in boolean NOT NULL DEFAULT false,
  CHECK(guest_id IS NULL OR headcount<=6),
  CHECK((admission_kind='complimentary' AND guest_id IS NOT NULL AND amount_jmd=0 AND payment_method IS NULL)
     OR (admission_kind='paid' AND amount_jmd=headcount*2000 AND payment_method IS NOT NULL AND payment_method IN ('cash','card','transfer','other')))
);
CREATE INDEX nye_gate_entries_guest_idx ON public.nye_gate_entries(guest_id) WHERE guest_id IS NOT NULL;
CREATE TABLE public.nye_gate_email_optins (
  email text NOT NULL CHECK(char_length(email) BETWEEN 3 AND 254 AND email=lower(trim(email))),
  request_id uuid PRIMARY KEY REFERENCES public.nye_gate_entries(request_id) ON DELETE RESTRICT,
  consent_version text NOT NULL CHECK(consent_version='ilhh-newsletter-v1'),
  consented_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.nye_gate_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nye_gate_email_optins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nye_gate_entries,public.nye_gate_email_optins FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nye_gate_entries, public.nye_gate_email_optins TO service_role;

-- Event/guest lock order matches reservation cancellation and party booking.
-- An identical retry is answered using the immutable receipt, even after the cutoff.
CREATE FUNCTION public.record_nye_gate_entry(
  p_request_id uuid,p_guest_id uuid,p_headcount integer,p_expected_amount integer,
  p_payment_method text,p_actor_id uuid,p_opt_in_email text
) RETURNS TABLE(outcome text,entry_id uuid,admission_kind text,headcount integer,amount_jmd integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.nye_gate_entries%ROWTYPE; guest public.event_guest_list_entries%ROWTYPE;
  now_at timestamptz; due integer; used_count bigint; paid_kind text; clean_email text;
BEGIN
  clean_email := nullif(lower(trim(p_opt_in_email)),'');
  IF p_request_id IS NULL OR p_actor_id IS NULL OR p_headcount IS NULL OR p_headcount NOT BETWEEN 1 AND 20
     OR (p_guest_id IS NOT NULL AND p_headcount>6) OR p_expected_amount IS NULL OR p_expected_amount<0
     OR (clean_email IS NOT NULL AND (char_length(clean_email) NOT BETWEEN 3 AND 254 OR clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')) THEN
    RETURN QUERY SELECT 'invalid'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
  END IF;
  PERFORM 1 FROM public.event_admission_settings WHERE event_id=51 FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.events WHERE id=51 AND event_date=date '2026-12-31') THEN
    RETURN QUERY SELECT 'closed'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
  END IF;
  SELECT * INTO prior FROM public.nye_gate_entries g WHERE g.request_id=p_request_id;
  IF FOUND THEN
    IF prior.actor_id=p_actor_id AND prior.guest_id IS NOT DISTINCT FROM p_guest_id AND prior.headcount=p_headcount
      AND prior.amount_jmd=p_expected_amount AND prior.payment_method IS NOT DISTINCT FROM p_payment_method
      AND prior.email_opt_in=(clean_email IS NOT NULL)
      AND (clean_email IS NULL OR EXISTS(SELECT 1 FROM public.nye_gate_email_optins o WHERE o.request_id=p_request_id AND o.email=clean_email)) THEN
      RETURN QUERY SELECT 'already_recorded'::text,prior.request_id,prior.admission_kind,prior.headcount,prior.amount_jmd; RETURN;
    END IF;
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
  END IF;
  now_at:=clock_timestamp();
  IF now_at<timestamptz '2027-01-01 02:00:00+00' OR now_at>=timestamptz '2027-01-01 07:00:00+00' THEN
    RETURN QUERY SELECT 'closed'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
  END IF;
  IF p_guest_id IS NOT NULL THEN
    SELECT g.* INTO guest FROM public.event_guest_list_entries g WHERE g.id=p_guest_id AND g.event_id=51 FOR UPDATE;
    IF NOT FOUND OR guest.cancelled_at IS NOT NULL THEN
      RETURN QUERY SELECT 'not_found'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
    END IF;
    SELECT coalesce(sum(g.headcount),0) INTO used_count FROM public.nye_gate_entries g WHERE g.guest_id=p_guest_id;
    IF used_count+p_headcount>guest.party_size THEN
      RETURN QUERY SELECT 'party_limit'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
    END IF;
  END IF;
  due:=CASE WHEN p_guest_id IS NOT NULL AND now_at<timestamptz '2027-01-01 03:00:00+00' THEN 0 ELSE p_headcount*2000 END;
  paid_kind:=CASE WHEN due=0 THEN 'complimentary' ELSE 'paid' END;
  IF due<>p_expected_amount THEN
    RETURN QUERY SELECT 'price_changed'::text,NULL::uuid,paid_kind,p_headcount,due; RETURN;
  END IF;
  IF (due=0 AND p_payment_method IS NOT NULL) OR (due>0 AND (p_payment_method IS NULL OR p_payment_method NOT IN ('cash','card','transfer','other'))) THEN
    RETURN QUERY SELECT 'invalid'::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer; RETURN;
  END IF;
  INSERT INTO public.nye_gate_entries(request_id,guest_id,headcount,admission_kind,amount_jmd,payment_method,actor_id,recorded_at,email_opt_in)
    VALUES(p_request_id,p_guest_id,p_headcount,paid_kind,due,p_payment_method,p_actor_id,now_at,clean_email IS NOT NULL);
  IF clean_email IS NOT NULL THEN
    INSERT INTO public.nye_gate_email_optins(email,request_id,consent_version,consented_at)
      VALUES(clean_email,p_request_id,'ilhh-newsletter-v1',now_at);
  END IF;
  RETURN QUERY SELECT 'recorded'::text,p_request_id,paid_kind,p_headcount,due;
END;
$$;
REVOKE ALL ON FUNCTION public.record_nye_gate_entry(uuid,uuid,integer,integer,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_nye_gate_entry(uuid,uuid,integer,integer,text,uuid,text) TO service_role;

CREATE FUNCTION public.nye_gate_summary()
RETURNS TABLE(admitted bigint,complimentary bigint,paid bigint,total_jmd bigint,cash_jmd bigint,card_jmd bigint,transfer_jmd bigint,other_jmd bigint,opt_ins bigint,gate_open boolean,complimentary_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(g.headcount),0),coalesce(sum(g.headcount) FILTER(WHERE g.admission_kind='complimentary'),0),
 coalesce(sum(g.headcount) FILTER(WHERE g.admission_kind='paid'),0),coalesce(sum(g.amount_jmd),0),
 coalesce(sum(g.amount_jmd) FILTER(WHERE g.payment_method='cash'),0),coalesce(sum(g.amount_jmd) FILTER(WHERE g.payment_method='card'),0),
 coalesce(sum(g.amount_jmd) FILTER(WHERE g.payment_method='transfer'),0),coalesce(sum(g.amount_jmd) FILTER(WHERE g.payment_method='other'),0),
 (SELECT count(DISTINCT email) FROM public.nye_gate_email_optins),
 statement_timestamp()>=timestamptz '2027-01-01 02:00:00+00' AND statement_timestamp()<timestamptz '2027-01-01 07:00:00+00',
 statement_timestamp()>=timestamptz '2027-01-01 02:00:00+00' AND statement_timestamp()<timestamptz '2027-01-01 03:00:00+00'
 FROM public.nye_gate_entries g;
$$;
REVOKE ALL ON FUNCTION public.nye_gate_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nye_gate_summary() TO service_role;
COMMIT;
