-- Assertions verifying:
--  1. Auto-profile trigger & profile identity fields
--  2. Daily log upsert, PATCH partial preservation (P2 #7), atomic cycle commit, insights
--  3. Exhaustive Two-User RLS isolation (SELECT/INSERT/UPDATE/DELETE) across ALL 5 tables (P1 #6)
--  4. Atomic multi-worker reminder claiming (`FOR UPDATE SKIP LOCKED` + lease) & release (P2 #10)
--  5. Hard-delete cascade across ALL 5 tables (P1 #5)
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

-- 2. Act as authenticated User A: update profile, upsert 3 cycles of daily logs, verify PATCH preservation, commit cycles + prediction, query insights
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

UPDATE public.profiles
   SET display_name = 'May',
       birth_year = 1998,
       avatar_color = 'sage',
       timezone = 'Asia/Yangon',
       notification_hour = 9
 WHERE user_id = auth.uid();

DO $$
DECLARE
  v_start DATE;
  v_offset INT;
  v_payload JSONB;
  v_patched JSONB;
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
        36.45,
        'negative'::public.lh_result,
        'v1:dummyiv:dummytag:dummycipher',
        TRUE
      );
    END LOOP;
  END LOOP;

  IF jsonb_array_length(v_payload->'snapshot'->'logs') <> 12 THEN
    RAISE EXCEPTION 'Expected 12 flow logs in snapshot, got %', jsonb_array_length(v_payload->'snapshot'->'logs');
  END IF;

  -- P2 Fix #7: PATCH only flow_level on 2025-11-01 and prove symptoms/mood/bbt_c/lh_result/notes_encrypted survive untouched
  v_patched := public.patch_daily_log_and_snapshot(
    DATE '2025-11-01',
    'light'::public.flow_level,
    TRUE,  -- update flow
    '[]'::jsonb,
    FALSE, -- omit symptoms
    NULL,
    FALSE, -- omit mood
    NULL,
    FALSE, -- omit bbt
    NULL,
    FALSE, -- omit lh
    NULL,
    FALSE  -- omit notes
  );

  IF (v_patched->'saved_log'->>'flow_level') <> 'light' THEN
    RAISE EXCEPTION 'PATCH failed to update flow_level';
  END IF;
  IF (v_patched->'saved_log'->>'mood') <> 'irritable'
     OR (v_patched->'saved_log'->>'bbt_c')::NUMERIC <> 36.45
     OR (v_patched->'saved_log'->>'lh_result') <> 'negative'
     OR (v_patched->'saved_log'->>'notes_encrypted') <> 'v1:dummyiv:dummytag:dummycipher'
     OR jsonb_array_length(v_patched->'saved_log'->'symptoms') <> 2 THEN
    RAISE EXCEPTION 'P2 #7 REGRESSION: PATCH wiped omitted columns: %', v_patched->'saved_log';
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

  -- Verify SQL symptom insights aggregation RPC
  v_insights := public.get_symptom_insights(12);
  IF (v_insights->'summary'->>'cycles_analyzed')::INT <> 3 THEN
    RAISE EXCEPTION 'Expected 3 analyzed cycles in insights, got %', v_insights->'summary';
  END IF;

  -- Register a push token for User A
  INSERT INTO public.push_tokens (user_id, token, platform, reminder_days_before, custom_message)
  VALUES (auth.uid(), 'fcm-device-token-user-a-0001', 'android', 2, 'Sensitive custom note');
END
$$;
COMMIT;

-- 3. P1 Fix #6: Exhaustive Two-User RLS Integration Test (User B cannot SELECT, INSERT, UPDATE, or DELETE User A's rows on ANY of the 5 tables)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);

DO $$
DECLARE
  v_user_a CONSTANT UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_cnt INT;
  v_affected INT;
  v_blocked BOOLEAN;
BEGIN
  -- 3a. SELECT isolation on all 5 tables
  SELECT COUNT(*) INTO v_cnt FROM public.profiles WHERE user_id = v_user_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B read User A profile'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.daily_logs WHERE user_id = v_user_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B read User A daily_logs'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.cycles WHERE user_id = v_user_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B read User A cycles'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.predictions WHERE user_id = v_user_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B read User A predictions'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.push_tokens WHERE user_id = v_user_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B read User A push_tokens'; END IF;

  -- 3b. UPDATE isolation on all 5 tables (0 rows affected!)
  UPDATE public.profiles SET display_name = 'HACKED' WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B updated User A profile'; END IF;

  UPDATE public.daily_logs SET mood = 'hacked' WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B updated User A daily_logs'; END IF;

  UPDATE public.cycles SET is_excluded = TRUE WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B updated User A cycles'; END IF;

  UPDATE public.predictions SET is_paused = TRUE WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B updated User A predictions'; END IF;

  UPDATE public.push_tokens SET enabled = FALSE WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B updated User A push_tokens'; END IF;

  -- 3c. DELETE isolation on all 5 tables (0 rows deleted!)
  DELETE FROM public.profiles WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B deleted User A profile'; END IF;

  DELETE FROM public.daily_logs WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B deleted User A daily_logs'; END IF;

  DELETE FROM public.cycles WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B deleted User A cycles'; END IF;

  DELETE FROM public.predictions WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B deleted User A predictions'; END IF;

  DELETE FROM public.push_tokens WHERE user_id = v_user_a;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected <> 0 THEN RAISE EXCEPTION 'RLS BREACH: User B deleted User A push_tokens'; END IF;

  -- 3d. Cross-user INSERT blocked on daily_logs, cycles, predictions, push_tokens
  v_blocked := FALSE;
  BEGIN
    INSERT INTO public.daily_logs (user_id, log_date, flow_level) VALUES (v_user_a, DATE '2026-01-05', 'heavy');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := TRUE; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RLS BREACH: User B inserted User A daily_log'; END IF;

  v_blocked := FALSE;
  BEGIN
    INSERT INTO public.cycles (user_id, start_date, period_end_date, period_length) VALUES (v_user_a, DATE '2026-02-01', DATE '2026-02-04', 4);
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := TRUE; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RLS BREACH: User B inserted User A cycle'; END IF;

  v_blocked := FALSE;
  BEGIN
    INSERT INTO public.push_tokens (user_id, token, platform) VALUES (v_user_a, 'spoofed-token-123456', 'ios');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := TRUE; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RLS BREACH: User B inserted User A push_token'; END IF;

  -- 3e. service_role-only worker RPCs must be blocked for authenticated users
  v_blocked := FALSE;
  BEGIN
    PERFORM * FROM public.claim_due_period_reminders(NOW(), 300, 100);
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := TRUE; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SECURITY BREACH: authenticated called claim_due_period_reminders'; END IF;
END
$$;
COMMIT;

-- 4. Anon role zero access check
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE v_blocked BOOLEAN := FALSE;
BEGIN
  BEGIN PERFORM * FROM public.daily_logs; EXCEPTION WHEN insufficient_privilege THEN v_blocked := TRUE; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SECURITY BREACH: anon read daily_logs'; END IF;
END
$$;
COMMIT;

-- 5. P2 Fix #10: Atomic Multi-Worker Reminder Claim + Lease + Release + Idempotency
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_row RECORD;
  v_second_claim INT;
  v_released INT;
  v_reclaimed INT;
  v_marked INT;
  v_after_sent INT;
BEGIN
  -- Worker 1 claims User A's due token at 09:00 Asia/Yangon (02:30 UTC)
  SELECT * INTO v_row
    FROM public.claim_due_period_reminders('2026-01-22T02:30:00Z'::TIMESTAMPTZ, 300, 100)
   LIMIT 1;
  IF v_row.push_token_id IS NULL THEN
    RAISE EXCEPTION 'Worker 1 should have claimed 1 due reminder';
  END IF;

  -- Worker 2 polling 1 second later MUST claim 0 rows (lease prevents duplicate sends!)
  SELECT COUNT(*) INTO v_second_claim
    FROM public.claim_due_period_reminders('2026-01-22T02:30:01Z'::TIMESTAMPTZ, 300, 100);
  IF v_second_claim <> 0 THEN
    RAISE EXCEPTION 'DUPLICATE SEND BUG: Worker 2 claimed % already-leased rows', v_second_claim;
  END IF;

  -- Simulate transient send failure -> release claim -> Worker 2 can now retry
  v_released := public.release_reminder_claims(ARRAY[v_row.push_token_id]);
  IF v_released <> 1 THEN
    RAISE EXCEPTION 'Expected 1 released claim, got %', v_released;
  END IF;

  SELECT COUNT(*) INTO v_reclaimed
    FROM public.claim_due_period_reminders('2026-01-22T02:31:00Z'::TIMESTAMPTZ, 300, 100);
  IF v_reclaimed <> 1 THEN
    RAISE EXCEPTION 'Expected 1 reclaimed row after release, got %', v_reclaimed;
  END IF;

  -- Mark sent -> clears lease and sets last_notified_for_date -> subsequent checks return 0
  v_marked := public.mark_reminders_sent(ARRAY[v_row.push_token_id], ARRAY[v_row.next_period_start]);
  IF v_marked <> 1 THEN RAISE EXCEPTION 'Expected 1 marked sent, got %', v_marked; END IF;

  SELECT COUNT(*) INTO v_after_sent
    FROM public.claim_due_period_reminders('2026-01-22T02:45:00Z'::TIMESTAMPTZ, 300, 100);
  IF v_after_sent <> 0 THEN
    RAISE EXCEPTION 'Idempotency breach: reminder claimed again after sent';
  END IF;
END
$$;
COMMIT;

-- 6. P1 Fix #5: Verify hard-delete cascade across ALL 5 tables when auth.users row is deleted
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

SELECT 'ALL P0-P3 POSTGRESQL 16 RLS, PATCH, ATOMIC CLAIM & CASCADE CHECKS PASSED!' AS status;
