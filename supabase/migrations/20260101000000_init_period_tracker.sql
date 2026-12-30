-- ============================================================================
-- Period Tracker — Core Supabase PostgreSQL Migration
-- Tables, Constraints, Partial & GIN Indexes, Strict RLS, and Atomic RPCs
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Domain Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'life_stage_mode' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.life_stage_mode AS ENUM (
      'tracking',
      'trying_to_conceive',
      'pregnant',
      'postpartum',
      'perimenopause'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'flow_level' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.flow_level AS ENUM (
      'none',
      'spotting',
      'light',
      'medium',
      'heavy'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'lh_result' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.lh_result AS ENUM (
      'negative',
      'positive',
      'peak'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'confidence_level' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.confidence_level AS ENUM (
      'low',
      'medium',
      'high'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'push_platform' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.push_platform AS ENUM (
      'ios',
      'android',
      'web'
    );
  END IF;
END
$$;

-- 3. Utility Trigger Function for updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- 4. Tables

-- 4.1 profiles: user preferences, life-stage mode, cold-start defaults
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) BETWEEN 1 AND 64),
  mode public.life_stage_mode NOT NULL DEFAULT 'tracking',
  baseline_cycle_len SMALLINT NOT NULL DEFAULT 28 CHECK (baseline_cycle_len BETWEEN 15 AND 90),
  baseline_period_len SMALLINT NOT NULL DEFAULT 5 CHECK (baseline_period_len BETWEEN 1 AND 15),
  luteal_len SMALLINT NOT NULL DEFAULT 14 CHECK (luteal_len BETWEEN 8 AND 20),
  notification_hour SMALLINT NOT NULL DEFAULT 9 CHECK (notification_hour BETWEEN 0 AND 23),
  discreet_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.2 daily_logs: event-sourced single source of truth (timezone-naive DATE)
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  flow_level public.flow_level NOT NULL DEFAULT 'none',
  symptoms JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(symptoms) = 'array'),
  mood TEXT CHECK (mood IS NULL OR char_length(mood) <= 64),
  bbt_c NUMERIC(4, 2) CHECK (bbt_c IS NULL OR (bbt_c >= 34.00 AND bbt_c <= 42.00)),
  lh_result public.lh_result,
  notes_encrypted TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT daily_logs_user_date_unique UNIQUE (user_id, log_date)
);

-- 4.3 cycles: deterministically derived cycle intervals stitched from daily_logs
CREATE TABLE IF NOT EXISTS public.cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  period_end_date DATE NOT NULL,
  cycle_length SMALLINT CHECK (cycle_length IS NULL OR cycle_length BETWEEN 1 AND 365),
  period_length SMALLINT NOT NULL CHECK (period_length BETWEEN 1 AND 60),
  is_outlier BOOLEAN NOT NULL DEFAULT FALSE,
  is_excluded BOOLEAN NOT NULL DEFAULT FALSE,
  intermenstrual_bleeding_dates DATE[] NOT NULL DEFAULT '{}',
  detected_ovulation_date DATE,
  detected_luteal_length SMALLINT CHECK (detected_luteal_length IS NULL OR detected_luteal_length BETWEEN 8 AND 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cycles_user_start_unique UNIQUE (user_id, start_date),
  CONSTRAINT cycles_period_bounds_chk CHECK (period_end_date >= start_date)
);

-- 4.4 predictions: cached adaptive WMA forecast for O(1) home-screen reads
CREATE TABLE IF NOT EXISTS public.predictions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  next_period_start DATE,
  next_period_end DATE,
  ovulation_date DATE,
  fertile_start DATE,
  fertile_end DATE,
  predicted_cycle_len SMALLINT CHECK (predicted_cycle_len IS NULL OR predicted_cycle_len BETWEEN 15 AND 90),
  predicted_period_len SMALLINT CHECK (predicted_period_len IS NULL OR predicted_period_len BETWEEN 1 AND 15),
  effective_luteal_len SMALLINT CHECK (effective_luteal_len IS NULL OR effective_luteal_len BETWEEN 8 AND 20),
  confidence_level public.confidence_level NOT NULL DEFAULT 'low',
  cycle_std_dev NUMERIC(5, 2),
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  pause_reason TEXT,
  medical_disclaimer TEXT NOT NULL DEFAULT 'Fertility windows and cycle predictions are statistical estimates only and must not be used as medical contraception or diagnosis.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT predictions_period_bounds_chk CHECK (
    next_period_start IS NULL OR next_period_end IS NULL OR next_period_end >= next_period_start
  ),
  CONSTRAINT predictions_fertile_bounds_chk CHECK (
    fertile_start IS NULL OR fertile_end IS NULL OR fertile_end >= fertile_start
  )
);

-- 4.5 push_tokens: device registration and discreet reminder lead times
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL CHECK (char_length(token) BETWEEN 10 AND 4096),
  platform public.push_platform NOT NULL,
  reminder_days_before SMALLINT NOT NULL DEFAULT 2 CHECK (reminder_days_before BETWEEN 0 AND 14),
  custom_message TEXT CHECK (custom_message IS NULL OR char_length(custom_message) <= 160),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_notified_for_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT push_tokens_user_token_unique UNIQUE (user_id, token)
);

-- 5. Triggers for updated_at
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_daily_logs_updated_at ON public.daily_logs;
CREATE TRIGGER trg_daily_logs_updated_at
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cycles_updated_at ON public.cycles;
CREATE TRIGGER trg_cycles_updated_at
  BEFORE UPDATE ON public.cycles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_predictions_updated_at ON public.predictions;
CREATE TRIGGER trg_predictions_updated_at
  BEFORE UPDATE ON public.predictions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_push_tokens_updated_at ON public.push_tokens;
CREATE TRIGGER trg_push_tokens_updated_at
  BEFORE UPDATE ON public.push_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile when a new Supabase Auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. High-Performance Indexes

-- Timeline lookups (DESC)
CREATE INDEX IF NOT EXISTS idx_daily_logs_user_date_desc
  ON public.daily_logs (user_id, log_date DESC);

-- Partial index for ultra-fast period stitching (ignores dry & spotting days)
CREATE INDEX IF NOT EXISTS idx_daily_logs_flow_partial
  ON public.daily_logs (user_id, log_date ASC)
  WHERE flow_level IN ('light', 'medium', 'heavy');

-- Partial index for biomarker calibration (BBT / LH)
CREATE INDEX IF NOT EXISTS idx_daily_logs_biomarkers_partial
  ON public.daily_logs (user_id, log_date ASC)
  WHERE bbt_c IS NOT NULL OR lh_result IS NOT NULL;

-- GIN index for fast symptom correlation queries
CREATE INDEX IF NOT EXISTS idx_daily_logs_symptoms_gin
  ON public.daily_logs USING GIN (symptoms jsonb_path_ops);

-- Latest cycles & valid completed cycles for WMA
CREATE INDEX IF NOT EXISTS idx_cycles_user_start_desc
  ON public.cycles (user_id, start_date DESC);

CREATE INDEX IF NOT EXISTS idx_cycles_valid_completed
  ON public.cycles (user_id, start_date DESC)
  WHERE cycle_length IS NOT NULL AND is_excluded = FALSE;

-- Scheduled reminder worker scan (only active unpaused predictions)
CREATE INDEX IF NOT EXISTS idx_predictions_due_reminders
  ON public.predictions (next_period_start)
  WHERE next_period_start IS NOT NULL AND is_paused = FALSE;

-- Enabled push tokens per user
CREATE INDEX IF NOT EXISTS idx_push_tokens_user_enabled
  ON public.push_tokens (user_id, reminder_days_before)
  WHERE enabled = TRUE;

-- 7. Strict Row-Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cycles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.predictions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens FORCE ROW LEVEL SECURITY;

-- Restrict anon role from accessing private health tables
REVOKE ALL ON public.profiles, public.daily_logs, public.cycles, public.predictions, public.push_tokens FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.daily_logs, public.cycles, public.predictions, public.push_tokens TO authenticated;
GRANT ALL ON public.profiles, public.daily_logs, public.cycles, public.predictions, public.push_tokens TO service_role;

-- Policies for profiles (wrapped in SELECT for PostgreSQL initPlan caching)
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for daily_logs
DROP POLICY IF EXISTS daily_logs_select_own ON public.daily_logs;
CREATE POLICY daily_logs_select_own ON public.daily_logs
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_logs_insert_own ON public.daily_logs;
CREATE POLICY daily_logs_insert_own ON public.daily_logs
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_logs_update_own ON public.daily_logs;
CREATE POLICY daily_logs_update_own ON public.daily_logs
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_logs_delete_own ON public.daily_logs;
CREATE POLICY daily_logs_delete_own ON public.daily_logs
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for cycles
DROP POLICY IF EXISTS cycles_select_own ON public.cycles;
CREATE POLICY cycles_select_own ON public.cycles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS cycles_insert_own ON public.cycles;
CREATE POLICY cycles_insert_own ON public.cycles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS cycles_update_own ON public.cycles;
CREATE POLICY cycles_update_own ON public.cycles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS cycles_delete_own ON public.cycles;
CREATE POLICY cycles_delete_own ON public.cycles
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for predictions
DROP POLICY IF EXISTS predictions_select_own ON public.predictions;
CREATE POLICY predictions_select_own ON public.predictions
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS predictions_insert_own ON public.predictions;
CREATE POLICY predictions_insert_own ON public.predictions
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS predictions_update_own ON public.predictions;
CREATE POLICY predictions_update_own ON public.predictions
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS predictions_delete_own ON public.predictions;
CREATE POLICY predictions_delete_own ON public.predictions
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for push_tokens
DROP POLICY IF EXISTS push_tokens_select_own ON public.push_tokens;
CREATE POLICY push_tokens_select_own ON public.push_tokens
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS push_tokens_insert_own ON public.push_tokens;
CREATE POLICY push_tokens_insert_own ON public.push_tokens
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS push_tokens_update_own ON public.push_tokens;
CREATE POLICY push_tokens_update_own ON public.push_tokens
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS push_tokens_delete_own ON public.push_tokens;
CREATE POLICY push_tokens_delete_own ON public.push_tokens
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 8. Atomic High-Performance RPC Functions

-- 8.1 Fetch lightweight snapshot for Cycle & Prediction Engine (SECURITY INVOKER -> RLS enforced)
CREATE OR REPLACE FUNCTION public.get_cycle_engine_snapshot()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile JSONB;
  v_logs JSONB;
  v_cycles JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  -- Ensure profile row exists
  INSERT INTO public.profiles (user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT to_jsonb(p.*)
    INTO v_profile
    FROM public.profiles p
   WHERE p.user_id = v_user_id;

  -- Only retrieve logs relevant to period stitching and ovulation biomarker detection
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'log_date', dl.log_date,
        'flow_level', dl.flow_level,
        'bbt_c', dl.bbt_c,
        'lh_result', dl.lh_result
      )
      ORDER BY dl.log_date ASC
    ),
    '[]'::jsonb
  )
    INTO v_logs
    FROM public.daily_logs dl
   WHERE dl.user_id = v_user_id
     AND (
       dl.flow_level IN ('light', 'medium', 'heavy')
       OR dl.bbt_c IS NOT NULL
       OR dl.lh_result IS NOT NULL
     );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'start_date', c.start_date,
        'is_excluded', c.is_excluded
      )
      ORDER BY c.start_date ASC
    ),
    '[]'::jsonb
  )
    INTO v_cycles
    FROM public.cycles c
   WHERE c.user_id = v_user_id;

  RETURN jsonb_build_object(
    'profile', v_profile,
    'logs', v_logs,
    'existing_cycles', v_cycles
  );
END;
$$;

-- 8.2 Upsert daily_log and return snapshot in 1 round-trip (SECURITY INVOKER -> RLS enforced)
CREATE OR REPLACE FUNCTION public.upsert_daily_log_and_snapshot(
  p_log_date DATE,
  p_flow_level public.flow_level DEFAULT 'none',
  p_symptoms JSONB DEFAULT '[]'::jsonb,
  p_mood TEXT DEFAULT NULL,
  p_bbt_c NUMERIC DEFAULT NULL,
  p_lh_result public.lh_result DEFAULT NULL,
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

  -- Serialize concurrent writes for the same user to avoid race conditions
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
    COALESCE(p_flow_level, 'none'),
    COALESCE(p_symptoms, '[]'::jsonb),
    p_mood,
    p_bbt_c,
    p_lh_result,
    CASE WHEN p_update_notes THEN p_notes_encrypted ELSE NULL END
  )
  ON CONFLICT (user_id, log_date)
  DO UPDATE SET
    flow_level = EXCLUDED.flow_level,
    symptoms = EXCLUDED.symptoms,
    mood = EXCLUDED.mood,
    bbt_c = EXCLUDED.bbt_c,
    lh_result = EXCLUDED.lh_result,
    notes_encrypted = CASE
      WHEN p_update_notes THEN EXCLUDED.notes_encrypted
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

-- 8.3 Delete daily_log and return snapshot in 1 round-trip (SECURITY INVOKER -> RLS enforced)
CREATE OR REPLACE FUNCTION public.delete_daily_log_and_snapshot(
  p_log_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_deleted BOOLEAN := FALSE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text));

  DELETE FROM public.daily_logs
   WHERE user_id = v_user_id
     AND log_date = p_log_date;

  v_deleted := FOUND;

  RETURN jsonb_build_object(
    'deleted', v_deleted,
    'snapshot', public.get_cycle_engine_snapshot()
  );
END;
$$;

-- 8.4 Atomically commit derived cycles + cached prediction in a single DB transaction
CREATE OR REPLACE FUNCTION public.commit_cycle_engine_state(
  p_cycles JSONB,
  p_prediction JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_persisted_cycles JSONB;
  v_persisted_prediction JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text));

  -- Remove cycles whose start_date no longer exists after re-stitching
  DELETE FROM public.cycles c
   WHERE c.user_id = v_user_id
     AND NOT EXISTS (
       SELECT 1
         FROM jsonb_array_elements(COALESCE(p_cycles, '[]'::jsonb)) AS elem
        WHERE (elem->>'start_date')::DATE = c.start_date
     );

  -- Upsert derived cycles while preserving stable UUIDs on matching start_date
  INSERT INTO public.cycles (
    user_id,
    start_date,
    period_end_date,
    cycle_length,
    period_length,
    is_outlier,
    is_excluded,
    intermenstrual_bleeding_dates,
    detected_ovulation_date,
    detected_luteal_length
  )
  SELECT
    v_user_id,
    (elem->>'start_date')::DATE,
    (elem->>'period_end_date')::DATE,
    NULLIF(elem->>'cycle_length', '')::SMALLINT,
    (elem->>'period_length')::SMALLINT,
    COALESCE((elem->>'is_outlier')::BOOLEAN, FALSE),
    COALESCE((elem->>'is_excluded')::BOOLEAN, FALSE),
    COALESCE(
      ARRAY(
        SELECT (d)::DATE
          FROM jsonb_array_elements_text(COALESCE(elem->'intermenstrual_bleeding_dates', '[]'::jsonb)) AS d
      ),
      '{}'::DATE[]
    ),
    NULLIF(elem->>'detected_ovulation_date', '')::DATE,
    NULLIF(elem->>'detected_luteal_length', '')::SMALLINT
  FROM jsonb_array_elements(COALESCE(p_cycles, '[]'::jsonb)) AS elem
  ON CONFLICT (user_id, start_date)
  DO UPDATE SET
    period_end_date = EXCLUDED.period_end_date,
    cycle_length = EXCLUDED.cycle_length,
    period_length = EXCLUDED.period_length,
    is_outlier = EXCLUDED.is_outlier,
    is_excluded = EXCLUDED.is_excluded,
    intermenstrual_bleeding_dates = EXCLUDED.intermenstrual_bleeding_dates,
    detected_ovulation_date = EXCLUDED.detected_ovulation_date,
    detected_luteal_length = EXCLUDED.detected_luteal_length,
    updated_at = NOW();

  -- Upsert cached prediction row
  INSERT INTO public.predictions (
    user_id,
    next_period_start,
    next_period_end,
    ovulation_date,
    fertile_start,
    fertile_end,
    predicted_cycle_len,
    predicted_period_len,
    effective_luteal_len,
    confidence_level,
    cycle_std_dev,
    is_paused,
    pause_reason,
    updated_at
  )
  VALUES (
    v_user_id,
    NULLIF(p_prediction->>'next_period_start', '')::DATE,
    NULLIF(p_prediction->>'next_period_end', '')::DATE,
    NULLIF(p_prediction->>'ovulation_date', '')::DATE,
    NULLIF(p_prediction->>'fertile_start', '')::DATE,
    NULLIF(p_prediction->>'fertile_end', '')::DATE,
    NULLIF(p_prediction->>'predicted_cycle_len', '')::SMALLINT,
    NULLIF(p_prediction->>'predicted_period_len', '')::SMALLINT,
    NULLIF(p_prediction->>'effective_luteal_len', '')::SMALLINT,
    COALESCE(NULLIF(p_prediction->>'confidence_level', '')::public.confidence_level, 'low'),
    NULLIF(p_prediction->>'cycle_std_dev', '')::NUMERIC(5, 2),
    COALESCE((p_prediction->>'is_paused')::BOOLEAN, FALSE),
    NULLIF(p_prediction->>'pause_reason', ''),
    NOW()
  )
  ON CONFLICT (user_id)
  DO UPDATE SET
    next_period_start = EXCLUDED.next_period_start,
    next_period_end = EXCLUDED.next_period_end,
    ovulation_date = EXCLUDED.ovulation_date,
    fertile_start = EXCLUDED.fertile_start,
    fertile_end = EXCLUDED.fertile_end,
    predicted_cycle_len = EXCLUDED.predicted_cycle_len,
    predicted_period_len = EXCLUDED.predicted_period_len,
    effective_luteal_len = EXCLUDED.effective_luteal_len,
    confidence_level = EXCLUDED.confidence_level,
    cycle_std_dev = EXCLUDED.cycle_std_dev,
    is_paused = EXCLUDED.is_paused,
    pause_reason = EXCLUDED.pause_reason,
    updated_at = NOW();

  SELECT COALESCE(jsonb_agg(to_jsonb(c.*) ORDER BY c.start_date DESC), '[]'::jsonb)
    INTO v_persisted_cycles
    FROM public.cycles c
   WHERE c.user_id = v_user_id;

  SELECT to_jsonb(p.*)
    INTO v_persisted_prediction
    FROM public.predictions p
   WHERE p.user_id = v_user_id;

  RETURN jsonb_build_object(
    'cycles', v_persisted_cycles,
    'prediction', v_persisted_prediction
  );
END;
$$;

-- 8.5 SQL-Aggregated Symptom & Mood Correlation Insights (SECURITY INVOKER -> RLS enforced)
CREATE OR REPLACE FUNCTION public.get_symptom_insights(
  p_lookback_cycles INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_limit INT := GREATEST(1, LEAST(COALESCE(p_lookback_cycles, 12), 36));
  v_result JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  WITH user_profile AS (
    SELECT
      COALESCE(p.baseline_cycle_len, 28) AS baseline_cycle_len,
      COALESCE(p.luteal_len, 14) AS luteal_len
    FROM public.profiles p
    WHERE p.user_id = v_user_id
    UNION ALL
    SELECT 28, 14
    LIMIT 1
  ),
  ordered_cycles AS (
    SELECT
      c.id,
      c.start_date,
      c.period_end_date,
      c.cycle_length,
      c.period_length,
      c.is_outlier,
      c.is_excluded,
      c.detected_ovulation_date,
      cardinality(c.intermenstrual_bleeding_dates) AS imb_count,
      LEAD(c.start_date) OVER (ORDER BY c.start_date ASC) - 1 AS next_cycle_boundary
    FROM public.cycles c
    WHERE c.user_id = v_user_id
      AND c.is_excluded = FALSE
  ),
  recent_cycles AS (
    SELECT
      oc.*,
      COALESCE(
        oc.detected_ovulation_date,
        oc.start_date + (COALESCE(oc.cycle_length, up.baseline_cycle_len) - up.luteal_len)
      ) AS est_ovulation_date,
      COALESCE(oc.next_cycle_boundary, CURRENT_DATE + 14) AS effective_end_date
    FROM ordered_cycles oc
    CROSS JOIN user_profile up
    ORDER BY oc.start_date DESC
    LIMIT v_limit
  ),
  tagged_logs AS (
    SELECT
      rc.id AS cycle_id,
      dl.log_date,
      (dl.log_date - rc.start_date) + 1 AS cycle_day,
      dl.symptoms,
      dl.mood,
      CASE
        WHEN dl.log_date BETWEEN rc.start_date AND rc.period_end_date THEN 'menstrual'
        WHEN dl.log_date BETWEEN (rc.est_ovulation_date - 5) AND (rc.est_ovulation_date + 1) THEN 'ovulatory'
        WHEN dl.log_date < (rc.est_ovulation_date - 5) THEN 'follicular'
        ELSE 'luteal'
      END AS phase
    FROM recent_cycles rc
    JOIN public.daily_logs dl
      ON dl.user_id = v_user_id
     AND dl.log_date >= rc.start_date
     AND dl.log_date <= rc.effective_end_date
  ),
  total_analyzed AS (
    SELECT GREATEST(COUNT(*), 1) AS total_cycles, COUNT(*) AS raw_cycle_count
    FROM recent_cycles
  ),
  symptom_events AS (
    SELECT
      tl.cycle_id,
      tl.cycle_day,
      tl.phase,
      lower(trim(sym)) AS symptom
    FROM tagged_logs tl
    CROSS JOIN LATERAL jsonb_array_elements_text(tl.symptoms) AS sym
    WHERE trim(sym) <> ''
  ),
  by_phase AS (
    SELECT
      se.phase,
      se.symptom,
      COUNT(*)::INT AS occurrences,
      COUNT(DISTINCT se.cycle_id)::INT AS cycles_present,
      ROUND((COUNT(DISTINCT se.cycle_id)::NUMERIC / ta.total_cycles) * 100, 1) AS pct_of_cycles
    FROM symptom_events se
    CROSS JOIN total_analyzed ta
    GROUP BY se.phase, se.symptom, ta.total_cycles
    ORDER BY occurrences DESC, se.symptom ASC
    LIMIT 40
  ),
  by_cycle_day AS (
    SELECT
      se.cycle_day,
      se.symptom,
      COUNT(*)::INT AS occurrences,
      COUNT(DISTINCT se.cycle_id)::INT AS cycles_present,
      ROUND((COUNT(DISTINCT se.cycle_id)::NUMERIC / ta.total_cycles) * 100, 1) AS pct_of_cycles
    FROM symptom_events se
    CROSS JOIN total_analyzed ta
    GROUP BY se.cycle_day, se.symptom, ta.total_cycles
    ORDER BY occurrences DESC, se.cycle_day ASC
    LIMIT 40
  ),
  moods_by_phase AS (
    SELECT
      tl.phase,
      lower(trim(tl.mood)) AS mood,
      COUNT(*)::INT AS occurrences
    FROM tagged_logs tl
    WHERE tl.mood IS NOT NULL AND trim(tl.mood) <> ''
    GROUP BY tl.phase, lower(trim(tl.mood))
    ORDER BY occurrences DESC
    LIMIT 30
  ),
  summary AS (
    SELECT
      COUNT(*)::INT AS cycles_analyzed,
      COUNT(*) FILTER (WHERE cycle_length IS NOT NULL AND NOT is_outlier)::INT AS valid_completed_cycles,
      ROUND(AVG(cycle_length) FILTER (WHERE cycle_length IS NOT NULL AND NOT is_outlier), 1) AS avg_cycle_length,
      MIN(cycle_length) FILTER (WHERE cycle_length IS NOT NULL AND NOT is_outlier) AS min_cycle_length,
      MAX(cycle_length) FILTER (WHERE cycle_length IS NOT NULL AND NOT is_outlier) AS max_cycle_length,
      ROUND(AVG(period_length), 1) AS avg_period_length,
      COALESCE(SUM(imb_count), 0)::INT AS intermenstrual_bleeding_days
    FROM recent_cycles
  )
  SELECT jsonb_build_object(
    'summary', (SELECT to_jsonb(s.*) FROM summary s),
    'symptoms_by_phase', COALESCE((SELECT jsonb_agg(to_jsonb(bp.*)) FROM by_phase bp), '[]'::jsonb),
    'symptoms_by_cycle_day', COALESCE((SELECT jsonb_agg(to_jsonb(bcd.*)) FROM by_cycle_day bcd), '[]'::jsonb),
    'moods_by_phase', COALESCE((SELECT jsonb_agg(to_jsonb(mbp.*)) FROM moods_by_phase mbp), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- 8.6 Safe Timezone Evaluation Helper for Scheduled Worker
CREATE OR REPLACE FUNCTION public.safe_local_timestamp(
  p_utc_ts TIMESTAMPTZ,
  p_tz TEXT
)
RETURNS TIMESTAMP
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  RETURN p_utc_ts AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'UTC');
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN p_utc_ts AT TIME ZONE 'UTC';
END;
$$;

-- 8.7 Scheduled Worker Query: Due Period Reminders (service_role ONLY)
CREATE OR REPLACE FUNCTION public.get_due_period_reminders(
  p_utc_now TIMESTAMPTZ DEFAULT NOW()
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
    AND pt.last_notified_for_date IS DISTINCT FROM pred.next_period_start;
$$;

-- 8.8 Batch Mark Reminders Sent (service_role ONLY, prevents duplicate sends)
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
         updated_at = NOW()
    FROM updates u
   WHERE pt.id = u.token_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- Explicit RPC Execution Grants
REVOKE ALL ON FUNCTION public.get_cycle_engine_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cycle_engine_snapshot() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.upsert_daily_log_and_snapshot(DATE, public.flow_level, JSONB, TEXT, NUMERIC, public.lh_result, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_daily_log_and_snapshot(DATE, public.flow_level, JSONB, TEXT, NUMERIC, public.lh_result, TEXT, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_daily_log_and_snapshot(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_daily_log_and_snapshot(DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.commit_cycle_engine_state(JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_cycle_engine_state(JSONB, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_symptom_insights(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_symptom_insights(INT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_due_period_reminders(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_due_period_reminders(TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.mark_reminders_sent(UUID[], DATE[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_reminders_sent(UUID[], DATE[]) TO service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.safe_local_timestamp(TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.safe_local_timestamp(TIMESTAMPTZ, TEXT) TO service_role;
