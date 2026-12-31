-- ============================================================================
-- P2 Fix #7: True Partial Daily Log Patch RPC (preserves omitted fields)
-- P2 Fix #10: Atomic Multi-Worker Reminder Claim (FOR UPDATE SKIP LOCKED + Lease)
-- P3 Fix #12: Partial Index for Claimable Push Tokens
-- ============================================================================

-- 1. Add atomic lease claim column to push_tokens
ALTER TABLE public.push_tokens
  ADD COLUMN IF NOT EXISTS notification_claimed_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_push_tokens_claimable
  ON public.push_tokens (user_id, notification_claimed_until)
  WHERE enabled = TRUE;

-- 2. True Partial Daily Log Update RPC (PATCH semantics: omitted fields NEVER wiped)
CREATE OR REPLACE FUNCTION public.patch_daily_log_and_snapshot(
  p_log_date DATE,
  p_flow_level public.flow_level DEFAULT 'none',
  p_update_flow BOOLEAN DEFAULT FALSE,
  p_symptoms JSONB DEFAULT '[]'::jsonb,
  p_update_symptoms BOOLEAN DEFAULT FALSE,
  p_mood TEXT DEFAULT NULL,
  p_update_mood BOOLEAN DEFAULT FALSE,
  p_bbt_c NUMERIC DEFAULT NULL,
  p_update_bbt BOOLEAN DEFAULT FALSE,
  p_lh_result public.lh_result DEFAULT NULL,
  p_update_lh BOOLEAN DEFAULT FALSE,
  p_notes_encrypted TEXT DEFAULT NULL,
  p_update_notes BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_saved public.daily_logs;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text));

  INSERT INTO public.daily_logs (
    user_id,
    log_date,
    flow_level,
    symptoms,
    mood,
    bbt_c,
    lh_result,
    notes_encrypted
  )
  VALUES (
    v_user_id,
    p_log_date,
    CASE WHEN p_update_flow THEN COALESCE(p_flow_level, 'none') ELSE 'none' END,
    CASE WHEN p_update_symptoms THEN COALESCE(p_symptoms, '[]'::jsonb) ELSE '[]'::jsonb END,
    CASE WHEN p_update_mood THEN p_mood ELSE NULL END,
    CASE WHEN p_update_bbt THEN p_bbt_c ELSE NULL END,
    CASE WHEN p_update_lh THEN p_lh_result ELSE NULL END,
    CASE WHEN p_update_notes THEN p_notes_encrypted ELSE NULL END
  )
  ON CONFLICT (user_id, log_date)
  DO UPDATE SET
    flow_level = CASE
      WHEN p_update_flow THEN COALESCE(p_flow_level, 'none')
      ELSE public.daily_logs.flow_level
    END,
    symptoms = CASE
      WHEN p_update_symptoms THEN COALESCE(p_symptoms, '[]'::jsonb)
      ELSE public.daily_logs.symptoms
    END,
    mood = CASE
      WHEN p_update_mood THEN p_mood
      ELSE public.daily_logs.mood
    END,
    bbt_c = CASE
      WHEN p_update_bbt THEN p_bbt_c
      ELSE public.daily_logs.bbt_c
    END,
    lh_result = CASE
      WHEN p_update_lh THEN p_lh_result
      ELSE public.daily_logs.lh_result
    END,
    notes_encrypted = CASE
      WHEN p_update_notes THEN p_notes_encrypted
      ELSE public.daily_logs.notes_encrypted
    END,
    updated_at = NOW()
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object(
    'saved_log', to_jsonb(v_saved),
    'snapshot', public.get_cycle_engine_snapshot()
  );
END;
$$;

-- 3. Atomic Reminder Claim RPC (prevents duplicate sends across concurrent workers)
CREATE OR REPLACE FUNCTION public.claim_due_period_reminders(
  p_utc_now TIMESTAMPTZ DEFAULT NOW(),
  p_lease_seconds INT DEFAULT 300,
  p_batch_limit INT DEFAULT 200
)
RETURNS TABLE (
  push_token_id UUID,
  user_id UUID,
  token TEXT,
  platform public.push_platform,
  reminder_days_before SMALLINT,
  custom_message TEXT,
  discreet_notifications BOOLEAN,
  next_period_start DATE,
  timezone TEXT,
  user_local_date DATE
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH candidates AS (
    SELECT
      pt.id AS push_token_id,
      pt.user_id,
      pt.token,
      pt.platform,
      pt.reminder_days_before,
      pt.custom_message,
      p.discreet_notifications,
      pred.next_period_start,
      p.timezone,
      (public.safe_local_timestamp(p_utc_now, p.timezone))::DATE AS user_local_date
    FROM public.predictions pred
    JOIN public.profiles p
      ON p.user_id = pred.user_id
    JOIN public.push_tokens pt
      ON pt.user_id = pred.user_id
     AND pt.enabled = TRUE
    WHERE pred.is_paused = FALSE
      AND pred.next_period_start IS NOT NULL
      AND EXTRACT(HOUR FROM public.safe_local_timestamp(p_utc_now, p.timezone))::INT = p.notification_hour
      AND (pred.next_period_start - pt.reminder_days_before) = (public.safe_local_timestamp(p_utc_now, p.timezone))::DATE
      AND pt.last_notified_for_date IS DISTINCT FROM pred.next_period_start
      AND (pt.notification_claimed_until IS NULL OR pt.notification_claimed_until < p_utc_now)
    ORDER BY pt.id
    LIMIT GREATEST(1, LEAST(COALESCE(p_batch_limit, 200), 1000))
    FOR UPDATE OF pt SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.push_tokens pt
       SET notification_claimed_until = p_utc_now + make_interval(secs => GREATEST(30, COALESCE(p_lease_seconds, 300))),
           updated_at = NOW()
      FROM candidates c
     WHERE pt.id = c.push_token_id
    RETURNING pt.id
  )
  SELECT c.*
    FROM candidates c
    JOIN claimed cl ON cl.id = c.push_token_id;
$$;

-- 4. Update mark_reminders_sent to also clear lease claim atomically
CREATE OR REPLACE FUNCTION public.mark_reminders_sent(
  p_token_ids UUID[],
  p_target_dates DATE[]
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated INT := 0;
BEGIN
  WITH updates AS (
    SELECT *
      FROM UNNEST(p_token_ids, p_target_dates) AS t(token_id, target_date)
  )
  UPDATE public.push_tokens pt
     SET last_notified_for_date = u.target_date,
         notification_claimed_until = NULL,
         updated_at = NOW()
    FROM updates u
   WHERE pt.id = u.token_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- 5. Release claims for failed dispatches so next tick can retry cleanly
CREATE OR REPLACE FUNCTION public.release_reminder_claims(
  p_token_ids UUID[]
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated INT := 0;
BEGIN
  UPDATE public.push_tokens pt
     SET notification_claimed_until = NULL,
         updated_at = NOW()
   WHERE pt.id = ANY(p_token_ids);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- Strict RPC Grants
REVOKE ALL ON FUNCTION public.patch_daily_log_and_snapshot(
  DATE, public.flow_level, BOOLEAN, JSONB, BOOLEAN, TEXT, BOOLEAN, NUMERIC, BOOLEAN, public.lh_result, BOOLEAN, TEXT, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.patch_daily_log_and_snapshot(
  DATE, public.flow_level, BOOLEAN, JSONB, BOOLEAN, TEXT, BOOLEAN, NUMERIC, BOOLEAN, public.lh_result, BOOLEAN, TEXT, BOOLEAN
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_due_period_reminders(TIMESTAMPTZ, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_period_reminders(TIMESTAMPTZ, INT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.release_reminder_claims(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_reminder_claims(UUID[]) TO service_role;
