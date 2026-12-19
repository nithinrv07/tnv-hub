ALTER TYPE public.app_status ADD VALUE IF NOT EXISTS 'rejected';

ALTER TABLE public.profiles
  ALTER COLUMN aadhaar_enc DROP NOT NULL,
  ALTER COLUMN aadhaar_last4 DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS tree_dedication jsonb,
  ADD COLUMN IF NOT EXISTS gateway_payment_status text,
  ADD COLUMN IF NOT EXISTS volunteering_district text,
  ADD COLUMN IF NOT EXISTS native_same_as_volunteering boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS native_state text,
  ADD COLUMN IF NOT EXISTS native_district text,
  ADD COLUMN IF NOT EXISTS motivation text,
  ADD COLUMN IF NOT EXISTS willing_to_lead boolean,
  ADD COLUMN IF NOT EXISTS leadership_experience text,
  ADD COLUMN IF NOT EXISTS leadership_areas text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS leadership_team_size text,
  ADD COLUMN IF NOT EXISTS leadership_initiative text,
  ADD COLUMN IF NOT EXISTS skills text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS skill_levels jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS verification_note text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_by_name text,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

UPDATE public.profiles
SET verification_status = CASE
  WHEN status = 'approved' THEN 'verified'
  WHEN status::text = 'rejected' THEN 'rejected'
  ELSE 'unverified'
END
WHERE verification_status = 'unverified' AND status::text IN ('approved', 'rejected');

UPDATE public.profiles p
SET approved_at = v.approved_at, verified_at = v.approved_at
FROM public.verifications v
WHERE v.profile_id = p.id AND p.approved_at IS NULL;

UPDATE public.profiles p
SET payment_confirmed_at = paid.paid_at
FROM (
  SELECT profile_id, max(paid_at) AS paid_at
  FROM public.payments
  WHERE status = 'paid'
  GROUP BY profile_id
) paid
WHERE paid.profile_id = p.id AND p.payment_confirmed_at IS NULL;

CREATE OR REPLACE FUNCTION public.protect_verification_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.role() = 'authenticated' AND NEW.role IS DISTINCT FROM OLD.role
    AND NEW.role IN ('dept_admin', 'master_admin') AND NOT public.is_master_admin()
  THEN RAISE EXCEPTION 'Only a Master Admin can assign admin roles'; END IF;
  IF auth.role() IN ('anon', 'authenticated') AND
    ROW(NEW.verification_status, NEW.verification_note, NEW.rejection_reason, NEW.verified_at,
        NEW.verified_by, NEW.verified_by_name, NEW.approved_at, NEW.sla_due_at, NEW.payment_confirmed_at,
        NEW.version, NEW.updated_at)
    IS DISTINCT FROM
    ROW(OLD.verification_status, OLD.verification_note, OLD.rejection_reason, OLD.verified_at,
        OLD.verified_by, OLD.verified_by_name, OLD.approved_at, OLD.sla_due_at, OLD.payment_confirmed_at,
        OLD.version, OLD.updated_at)
  THEN RAISE EXCEPTION 'Verification fields are set by the verification service'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_verification_columns ON public.profiles;
CREATE TRIGGER protect_verification_columns BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_verification_columns();

CREATE TABLE IF NOT EXISTS public.verification_audit_logs (
  id text PRIMARY KEY,
  actor_id uuid,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  target_user_id uuid NOT NULL,
  target_tnv_id text,
  target_name text NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  reason text,
  bulk boolean NOT NULL DEFAULT false,
  timestamp timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS verification_audit_logs_timestamp_idx
  ON public.verification_audit_logs (timestamp DESC);
CREATE INDEX IF NOT EXISTS verification_audit_logs_target_idx
  ON public.verification_audit_logs (target_user_id, timestamp DESC);

ALTER TABLE public.verification_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verification_audit_logs FROM public, anon, authenticated, service_role;
GRANT SELECT ON public.verification_audit_logs TO service_role;

CREATE TABLE IF NOT EXISTS public.verification_bulk_requests (
  idempotency_key text PRIMARY KEY,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.verification_bulk_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verification_bulk_requests FROM public, anon, authenticated, service_role;
GRANT SELECT ON public.verification_bulk_requests TO service_role;

CREATE OR REPLACE FUNCTION public.transition_member_verification(
  p_profile_id uuid, p_expected_version integer, p_fields jsonb, p_audit jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE updated_profile public.profiles%ROWTYPE;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  UPDATE public.profiles SET
    verification_status = p_fields->>'verification_status',
    version = p_expected_version + 1,
    updated_at = (p_fields->>'updated_at')::timestamptz,
    status = (p_fields->>'status')::app_status,
    tnv_id = CASE WHEN p_fields->>'verification_status' = 'verified'
      THEN coalesce(tnv_id, public.generate_tnv_id(district_id)) ELSE tnv_id END,
    role = (p_fields->>'role')::app_role,
    wing_id = CASE WHEN p_fields->>'verification_status' = 'verified' THEN coalesce(wing_id, 1) ELSE wing_id END,
    approved_at = nullif(p_fields->>'approved_at', '')::timestamptz,
    verified_at = nullif(p_fields->>'verified_at', '')::timestamptz,
    verified_by = nullif(p_fields->>'verified_by', '')::uuid,
    verified_by_name = p_fields->>'verified_by_name',
    verification_note = p_fields->>'verification_note',
    rejection_reason = p_fields->>'rejection_reason'
  WHERE id = p_profile_id AND version = p_expected_version
    AND role IS DISTINCT FROM 'master_admin'
    AND (CASE WHEN status = 'approved' THEN 'verified' WHEN status::text = 'rejected' THEN 'rejected'
         ELSE verification_status END) = p_audit->>'from_status'
  RETURNING * INTO updated_profile;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.verification_audit_logs (
    id, actor_id, actor_name, actor_role, target_user_id, target_tnv_id,
    target_name, from_status, to_status, reason, bulk, timestamp
  ) VALUES (
    p_audit->>'id', nullif(p_audit->>'actor_id', '')::uuid, p_audit->>'actor_name',
    p_audit->>'actor_role', (p_audit->>'target_user_id')::uuid,
    updated_profile.tnv_id, p_audit->>'target_name', p_audit->>'from_status',
    p_audit->>'to_status', p_audit->>'reason', coalesce((p_audit->>'bulk')::boolean, false),
    (p_audit->>'timestamp')::timestamptz
  );
  RETURN to_jsonb(updated_profile) - 'aadhaar_enc';
END;
$$;
REVOKE ALL ON FUNCTION public.transition_member_verification(uuid, integer, jsonb, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_member_verification(uuid, integer, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.transition_members_verification(p_updates jsonb, p_idempotency_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; updated_profile jsonb; results jsonb := '[]'::jsonb; audit_entries jsonb := '[]'::jsonb; prior jsonb; response jsonb;
BEGIN
  IF jsonb_typeof(p_updates) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid verification batch'; END IF;
  IF nullif(p_idempotency_key, '') IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key));
    SELECT result INTO prior FROM public.verification_bulk_requests WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN prior || '{"idempotent":true}'::jsonb; END IF;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_updates) ORDER BY value->>'profile_id' LOOP
    updated_profile := public.transition_member_verification(
      (item->>'profile_id')::uuid, (item->>'expected_version')::integer,
      item->'fields', item->'audit'
    );
    IF updated_profile IS NULL THEN RAISE SQLSTATE 'PT409' USING MESSAGE = 'Verification state changed; refresh and retry'; END IF;
    results := results || jsonb_build_array(updated_profile->>'id');
    audit_entries := audit_entries || jsonb_build_array((item->'audit') || jsonb_build_object('target_tnv_id', updated_profile->>'tnv_id'));
  END LOOP;
  response := jsonb_build_object('ok', true, 'count', jsonb_array_length(results), 'updated_ids', results, 'audit_entries', audit_entries);
  IF nullif(p_idempotency_key, '') IS NOT NULL THEN
    INSERT INTO public.verification_bulk_requests(idempotency_key, result) VALUES (p_idempotency_key, response);
  END IF;
  RETURN response;
END;
$$;
REVOKE ALL ON FUNCTION public.transition_members_verification(jsonb, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_members_verification(jsonb, text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_supporting_gateway_payment(member_id uuid, reference text, outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  member profiles%ROWTYPE;
  payment payments%ROWTYPE;
  stamp timestamptz := clock_timestamp();
  receipt text;
  serial_no text;
  plantation jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM pg_advisory_xact_lock(hashtext('payment_proofs'));
  SELECT * INTO member FROM profiles WHERE id = member_id AND participation_type = 'membership' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Supporting member not found.', 'status', 404); END IF;

  SELECT * INTO payment FROM payments WHERE gateway_ref = reference ORDER BY paid_at DESC LIMIT 1;
  IF FOUND AND payment.profile_id <> member_id THEN
    RETURN jsonb_build_object('error', 'Payment reference belongs to another member.', 'status', 409);
  END IF;
  IF outcome = 'failed' THEN
    UPDATE profiles SET gateway_payment_status = 'failed' WHERE id = member_id AND NOT membership_paid;
    RETURN jsonb_build_object('ok', true, 'status', 'failed');
  ELSIF outcome = 'refunded' THEN
    IF payment.id IS NULL THEN RETURN jsonb_build_object('error', 'Payment not found.', 'status', 404); END IF;
    UPDATE payments SET status = 'failed' WHERE id = payment.id;
    UPDATE profiles SET
      membership_paid = EXISTS (SELECT 1 FROM payments WHERE profile_id = member_id AND status = 'paid'),
      payment_confirmed_at = (SELECT max(paid_at) FROM payments WHERE profile_id = member_id AND status = 'paid'),
      gateway_payment_status = 'refunded'
    WHERE id = member_id;
    RETURN jsonb_build_object('ok', true, 'status', 'refunded');
  ELSIF outcome IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Invalid gateway payment outcome';
  END IF;
  IF payment.id IS NOT NULL THEN
    IF payment.status <> 'paid' THEN RETURN jsonb_build_object('error', 'Payment is no longer active.', 'status', 409); END IF;
    RETURN jsonb_build_object('ok', true, 'status', 'paid', 'idempotent', true, 'receipt_no', payment.receipt_no, 'tnv_id', member.tnv_id);
  END IF;

  serial_no := nextval('receipt_no_seq')::text;
  receipt := 'TNV-R-' || to_char(stamp AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || lpad(serial_no, greatest(4, length(serial_no)), '0');
  INSERT INTO payments(profile_id, amount_inr, status, gateway_ref, receipt_no, paid_at)
  VALUES(member_id, 365, 'paid', reference, receipt, stamp);
  UPDATE profiles SET membership_paid = true, gateway_payment_status = 'paid', payment_confirmed_at = stamp
  WHERE id = member_id;
  SELECT detail INTO plantation FROM audit_log WHERE action = 'supporting_tree_plantation' AND target = member_id
    AND detail->>'year' = to_char(stamp AT TIME ZONE 'Asia/Kolkata', 'YYYY') LIMIT 1;
  IF plantation IS NULL THEN
    plantation := coalesce(member.tree_dedication, '{}'::jsonb) || jsonb_build_object(
      'profile_id', member_id, 'member_name', member.full_name, 'receipt_no', receipt, 'status', 'queued',
      'honoree_name', coalesce(member.tree_dedication->>'honoree_name', member.full_name),
      'year', extract(year FROM stamp AT TIME ZONE 'Asia/Kolkata'), 'created_at', stamp);
    INSERT INTO audit_log(action, target, detail, at) VALUES ('supporting_tree_plantation', member_id, plantation, stamp);
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'paid', 'receipt_no', receipt, 'tnv_id', member.tnv_id,
    'paid_at', stamp, 'tree_plantation', plantation);
END;
$$;
REVOKE ALL ON FUNCTION public.record_supporting_gateway_payment(uuid, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_supporting_gateway_payment(uuid, text, text) TO service_role;
