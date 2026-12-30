-- Assertions verifying auto-profile trigger, RLS isolation, RPCs, insights, reminders, and cascades
\set ON_ERROR_STOP on

-- 1. Seed two auth users and verify auto-profile creation trigger
INSERT INTO auth.users (id, email)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'user-a@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'user-b@example.com');

DO $$
DECLARE
  v_count INT;
BEGIN
  SELECT COUNT(*) INTO v_count FROM public.profiles;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Expected 2 auto-created profiles, got %', v_count;
  END IF;
END
$$;

-- 2. Act as authenticated User A: update profile, upsert 3 cycles of daily logs, commit derived cycles + prediction, query insights
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

UPDATE public.profiles
   SET timezone = 'Asia/Yangon',
       notification_hour = 9
 WHERE user_id = auth.uid();

DO $$
DECLARE
  v_start DATE;
  v_offset INT;
  v_payload JSONB;
  v_committed JSONB;
  v_insights JSONB;
BEGIN
  FOREACH v_start IN ARRAY ARRAY[DATE '2025-11-01', DATE '2025-11-29', DATE '2025-12-27'] LOOP
    FOR v_offset IN 0..3 LOOP
      v_payload := public.upsert_daily_log_and_snapshot(
        v_start + v_offset,
        CASE WHEN v_offset = 0 THEN 'heavy'::public.flow_level ELSE 'medium'::public.flow_level END,
        CASE WHEN v_offset = 0 THEN '["cramps", "fatigue"]'::jsonb ELSE '["bloating"]'::jsonb END,
        CASE WHEN v_offset = 0 THEN 'irritable' ELSE 'calm' END,
        NULL,
        NULL,
        'v1:dummyiv:dummytag:dummycipher',
        TRUE
      );
    END LOOP;
  END LOOP;

  IF jsonb_array_length(v_payload->'snapshot'->'logs') <> 12 THEN
    RAISE EXCEPTION 'Expected 12 flow logs in snapshot, got %', jsonb_array_length(v_payload->'snapshot'->'logs');
  END IF;

  -- Commit derived cycles & prediction atomically
  v_committed := public.commit_cycle_engine_state(
    '[
      {"start_date":"2025-11-01","period_end_date":"2025-11-04","cycle_length":28,"period_length":4,"is_outlier":false,"is_excluded":false,"intermenstrual_bleeding_dates":[],"detected_ovulation_date":null,"detected_luteal_length":null},
      {"start_date":"2025-11-29","period_end_date":"2025-12-02","cycle_length":28,"period_length":4,"is_outlier":false,"is_excluded":false,"intermenstrual_bleeding_dates":[],"detected_ovulation_date":null,"detected_luteal_length":null},
      {"start_date":"2025-12-27","period_end_date":"2025-12-30","cycle_length":null,"period_length":4,"is_outlier":false,"is_excluded":false,"intermenstrual_bleeding_dates":[],"detected_ovulation_date":null,"detected_luteal_length":null}
    ]'::jsonb,
    '{
      "next_period_start":"2026-01-24",
      "next_period_end":"2026-01-27",
      "ovulation_date":"2026-01-10",
      "fertile_start":"2026-01-05",
      "fertile_end":"2026-01-11",
      "predicted_cycle_len":28,
      "predicted_period_len":4,
      "effective_luteal_len":14,
      "confidence_level":"low",
      "cycle_std_dev":0,
      "is_paused":false,
      "pause_reason":null
    }'::jsonb
  );

  IF jsonb_array_length(v_committed->'cycles') <> 3 THEN
    RAISE EXCEPTION 'Expected 3 persisted cycles, got %', jsonb_array_length(v_committed->'cycles');
  END IF;

  IF (v_committed->'prediction'->>'next_period_start') <> '2026-01-24' THEN
    RAISE EXCEPTION 'Unexpected predicted next_period_start: %', v_committed->'prediction'->>'next_period_start';
  END IF;

  -- Verify SQL symptom insights aggregation RPC
  v_insights := public.get_symptom_insights(12);
  IF (v_insights->'summary'->>'cycles_analyzed')::INT <> 3 THEN
    RAISE EXCEPTION 'Expected 3 analyzed cycles in insights, got %', v_insights->'summary';
  END IF;
  IF (v_insights->'summary'->>'avg_cycle_length')::NUMERIC <> 28 THEN
    RAISE EXCEPTION 'Expected avg_cycle_length 28, got %', v_insights->'summary';
  END IF;
  IF jsonb_array_length(v_insights->'symptoms_by_cycle_day') = 0 THEN
    RAISE EXCEPTION 'Expected non-empty symptoms_by_cycle_day';
  END IF;

  -- Register a push token for User A
  INSERT INTO public.push_tokens (user_id, token, platform, reminder_days_before)
  VALUES (auth.uid(), 'fcm-device-token-user-a-0001', 'android', 2);
END
$$;
COMMIT;

-- 3. Act as authenticated User B: prove strict RLS blocks ALL cross-user reads, writes, and service_role RPCs
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);

DO $$
DECLARE
  v_logs INT;
  v_cycles INT;
  v_preds INT;
  v_tokens INT;
  v_blocked BOOLEAN := FALSE;
BEGIN
  SELECT COUNT(*) INTO v_logs FROM public.daily_logs;
  SELECT COUNT(*) INTO v_cycles FROM public.cycles;
  SELECT COUNT(*) INTO v_preds FROM public.predictions;
  SELECT COUNT(*) INTO v_tokens FROM public.push_tokens;

  IF v_logs <> 0 OR v_cycles <> 0 OR v_preds <> 0 OR v_tokens <> 0 THEN
    RAISE EXCEPTION 'RLS BREACH: User B saw rows (logs=%, cycles=%, preds=%, tokens=%)', v_logs, v_cycles, v_preds, v_tokens;
  END IF;

  -- Cross-user INSERT must be rejected by RLS WITH CHECK
  BEGIN
    INSERT INTO public.daily_logs (user_id, log_date, flow_level)
    VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', DATE '2026-01-05', 'heavy');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RLS BREACH: User B inserted a row for User A!';
  END IF;

  -- service_role-only reminder function must be blocked for authenticated users
  v_blocked := FALSE;
  BEGIN
    PERFORM * FROM public.get_due_period_reminders(NOW());
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY BREACH: authenticated user called get_due_period_reminders!';
  END IF;
END
$$;
COMMIT;

-- 4. Act as anon: prove zero access to health tables
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_blocked BOOLEAN := FALSE;
BEGIN
  BEGIN
    PERFORM * FROM public.daily_logs;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY BREACH: anon role read public.daily_logs!';
  END IF;
END
$$;
COMMIT;

-- 5. Act as service_role: verify timezone-aware reminder worker RPC + idempotency
-- User A: Asia/Yangon (UTC+06:30), notification_hour=9, next_period_start=2026-01-24, reminder_days_before=2
-- => Due on local 2026-01-22 09:00 Asia/Yangon = 2026-01-22T02:30:00Z
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_row RECORD;
  v_due_count INT;
  v_marked INT;
BEGIN
  SELECT COUNT(*) INTO v_due_count
    FROM public.get_due_period_reminders('2026-01-22T02:30:00Z'::TIMESTAMPTZ);
  IF v_due_count <> 1 THEN
    RAISE EXCEPTION 'Expected 1 due reminder at 09:00 Asia/Yangon, got %', v_due_count;
  END IF;

  SELECT * INTO v_row
    FROM public.get_due_period_reminders('2026-01-22T02:30:00Z'::TIMESTAMPTZ)
   LIMIT 1;

  v_marked := public.mark_reminders_sent(ARRAY[v_row.push_token_id], ARRAY[v_row.next_period_start]);
  IF v_marked <> 1 THEN
    RAISE EXCEPTION 'Expected 1 reminder marked sent, got %', v_marked;
  END IF;

  -- Second check in the same hour must return 0 (idempotency!)
  SELECT COUNT(*) INTO v_due_count
    FROM public.get_due_period_reminders('2026-01-22T02:45:00Z'::TIMESTAMPTZ);
  IF v_due_count <> 0 THEN
    RAISE EXCEPTION 'Idempotency breach: reminder returned twice (% rows)', v_due_count;
  END IF;
END
$$;
COMMIT;

-- 6. Verify delete_daily_log_and_snapshot RPC as User A
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
DO $$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public.delete_daily_log_and_snapshot(DATE '2025-12-30');
  IF NOT (v_res->>'deleted')::BOOLEAN THEN
    RAISE EXCEPTION 'Expected deleted=true from delete_daily_log_and_snapshot';
  END IF;
  IF jsonb_array_length(v_res->'snapshot'->'logs') <> 11 THEN
    RAISE EXCEPTION 'Expected 11 remaining flow logs after delete, got %', jsonb_array_length(v_res->'snapshot'->'logs');
  END IF;
END
$$;
COMMIT;

-- 7. Verify hard-delete cascade across ALL 5 tables when auth.users row is deleted
DELETE FROM auth.users WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

DO $$
DECLARE
  v_tbl TEXT;
  v_cnt INT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['profiles', 'daily_logs', 'cycles', 'predictions', 'push_tokens'] LOOP
    EXECUTE format('SELECT COUNT(*) FROM public.%I WHERE user_id = $1', v_tbl)
      INTO v_cnt
      USING 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::UUID;
    IF v_cnt <> 0 THEN
      RAISE EXCEPTION 'Cascade delete failed on table %: % rows remain', v_tbl, v_cnt;
    END IF;
  END LOOP;
END
$$;

SELECT 'ALL POSTGRESQL 16 MIGRATION, RLS, RPC, INSIGHTS, WORKER & CASCADE CHECKS PASSED!' AS status;
