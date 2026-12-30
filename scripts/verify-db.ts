/**
 * Live PostgreSQL Verification Harness
 *
 * Applies the exact Supabase SQL migration against a real PostgreSQL instance
 * (with a lightweight local `auth.users` / `auth.uid()` / roles shim) and proves:
 *   1. Schema, enums, constraints, partial/GIN indexes, and triggers install cleanly
 *   2. Strict RLS prevents cross-user reads/writes (User A vs User B) and blocks `anon`
 *   3. Atomic RPCs (`upsert_daily_log_and_snapshot`, `commit_cycle_engine_state`,
 *      `delete_daily_log_and_snapshot`, `get_symptom_insights`) work end-to-end with
 *      the TypeScript Cycle & Prediction Engine
 *   4. Service-role-only reminder RPCs (`get_due_period_reminders`, `mark_reminders_sent`)
 *      respect user timezones, notification hour, and idempotency
 *   5. Deleting from `auth.users` cascades across ALL 5 tables cleanly
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { runCycleEngine } from '../src/engine/index.js';
import type { EngineSnapshot } from '../src/types/domain.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55432/period_tracker_test';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const SUPABASE_SHIM_SQL = `
  CREATE SCHEMA IF NOT EXISTS auth;

  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
    END IF;
  END
  $$;

  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;

  CREATE TABLE IF NOT EXISTS auth.users (
    id UUID PRIMARY KEY,
    email TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS UUID
  LANGUAGE sql
  STABLE
  AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::UUID;
  $$;

  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
`;

async function asAuthenticatedUser<T>(
  client: Client,
  userId: string,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE authenticated');
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const res = await fn();
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function main(): Promise<void> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  try {
    console.log('1. Resetting test database & installing Supabase auth shim...');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    await client.query('DROP SCHEMA IF EXISTS auth CASCADE;');
    await client.query(SUPABASE_SHIM_SQL);

    console.log('2. Applying supabase/migrations/20260101000000_init_period_tracker.sql...');
    const migrationSql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20260101000000_init_period_tracker.sql'),
      'utf8',
    );
    await client.query(migrationSql);

    console.log('3. Creating User A and User B (verifying auto-profile trigger)...');
    await client.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'a@example.com'), ($2, 'b@example.com')`, [
      USER_A,
      USER_B,
    ]);

    const profileCheck = await client.query('SELECT user_id FROM public.profiles ORDER BY user_id');
    assert.equal(profileCheck.rows.length, 2, 'Auto-profile trigger must create 2 profiles');

    console.log('4. Upserting multi-cycle daily logs for User A via RPC + running Cycle Engine...');
    const periodStarts = ['2025-11-01', '2025-11-29', '2025-12-27']; // 28-day cycles
    let latestSnapshot!: EngineSnapshot;

    await asAuthenticatedUser(client, USER_A, async () => {
      await client.query(
        `UPDATE public.profiles SET timezone = 'Asia/Yangon', notification_hour = 9 WHERE user_id = auth.uid()`,
      );

      for (const start of periodStarts) {
        for (let offset = 0; offset < 4; offset++) {
          const res = await client.query(
            `SELECT public.upsert_daily_log_and_snapshot(
              ($1::DATE + $2::INT),
              $3::public.flow_level,
              $4::JSONB,
              $5::TEXT,
              NULL,
              NULL,
              $6::TEXT,
              TRUE
            ) AS payload`,
            [
              start,
              offset,
              offset === 0 ? 'heavy' : 'medium',
              JSON.stringify(offset === 0 ? ['cramps', 'fatigue'] : ['bloating']),
              offset === 0 ? 'irritable' : 'calm',
              'v1:dummyiv:dummytag:dummycipher',
            ],
          );
          latestSnapshot = res.rows[0].payload.snapshot as EngineSnapshot;
        }
      }

      const engineResult = runCycleEngine(latestSnapshot);
      assert.equal(engineResult.cycles.length, 3, 'Should stitch exactly 3 cycles');
      assert.equal(engineResult.prediction.predicted_cycle_len, 28);
      assert.equal(engineResult.prediction.next_period_start, '2026-01-24');

      const commitRes = await client.query(
        `SELECT public.commit_cycle_engine_state($1::JSONB, $2::JSONB) AS committed`,
        [JSON.stringify(engineResult.cycles), JSON.stringify(engineResult.prediction)],
      );
      const committed = commitRes.rows[0].committed;
      assert.equal(committed.cycles.length, 3);
      assert.equal(committed.prediction.next_period_start, '2026-01-24');
    });

    console.log('5. Verifying strict Row-Level Security (RLS) isolation (User B & anon)...');
    await asAuthenticatedUser(client, USER_B, async () => {
      const logs = await client.query('SELECT * FROM public.daily_logs');
      const cycles = await client.query('SELECT * FROM public.cycles');
      const preds = await client.query('SELECT * FROM public.predictions');
      assert.equal(logs.rows.length, 0, 'User B must see 0 of User A daily_logs');
      assert.equal(cycles.rows.length, 0, 'User B must see 0 of User A cycles');
      assert.equal(preds.rows.length, 0, 'User B must see 0 of User A predictions');

      // Attempt cross-user insert -> must fail RLS WITH CHECK
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO public.daily_logs (user_id, log_date, flow_level) VALUES ($1, '2026-01-05', 'heavy')`,
            [USER_A],
          ),
        /row-level security policy/i,
      );

      // Attempt calling service_role-only reminder function -> must fail permission denied
      await assert.rejects(
        () => client.query(`SELECT * FROM public.get_due_period_reminders(NOW())`),
        /permission denied/i,
      );
    });

    // Verify anon cannot access daily_logs
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE anon');
    await assert.rejects(
      () => client.query('SELECT * FROM public.daily_logs'),
      /permission denied/i,
    );
    await client.query('ROLLBACK');

    console.log('6. Verifying SQL symptom insights aggregation RPC...');
    await asAuthenticatedUser(client, USER_A, async () => {
      const insightsRes = await client.query('SELECT public.get_symptom_insights(12) AS insights');
      const insights = insightsRes.rows[0].insights;
      assert.equal(insights.summary.cycles_analyzed, 3);
      assert.equal(insights.summary.valid_completed_cycles, 2);
      assert.equal(Number(insights.summary.avg_cycle_length), 28);
      const day1Cramps = insights.symptoms_by_cycle_day.find(
        (r: any) => r.cycle_day === 1 && r.symptom === 'cramps',
      );
      assert.ok(day1Cramps, 'Day 1 cramps should be aggregated');
      assert.equal(day1Cramps.occurrences, 3);
      assert.equal(Number(day1Cramps.pct_of_cycles), 100);
    });

    console.log('7. Verifying timezone-aware reminder worker RPCs + idempotency...');
    await asAuthenticatedUser(client, USER_A, async () => {
      await client.query(
        `INSERT INTO public.push_tokens (user_id, token, platform, reminder_days_before)
         VALUES (auth.uid(), 'fcm-device-token-user-a-0001', 'android', 2)`,
      );
    });

    // User A is in Asia/Yangon (UTC+06:30), notification_hour = 9, next_period_start = 2026-01-24,
    // reminder_days_before = 2 -> due on local date 2026-01-22 at 09:00 Asia/Yangon = 2026-01-22T02:30:00Z!
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE service_role');
    const dueRes = await client.query(
      `SELECT * FROM public.get_due_period_reminders('2026-01-22T02:30:00Z'::TIMESTAMPTZ)`,
    );
    assert.equal(dueRes.rows.length, 1, 'User A must be due at 09:00 Asia/Yangon (02:30 UTC)');
    const tokenId = dueRes.rows[0].push_token_id;
    const targetDate = dueRes.rows[0].next_period_start;

    const marked = await client.query(
      `SELECT public.mark_reminders_sent($1::UUID[], $2::DATE[]) AS updated`,
      [[tokenId], [targetDate]],
    );
    assert.equal(marked.rows[0].updated, 1);

    // Re-running at the same hour must return 0 (idempotency guard!)
    const dueAgain = await client.query(
      `SELECT * FROM public.get_due_period_reminders('2026-01-22T02:45:00Z'::TIMESTAMPTZ)`,
    );
    assert.equal(dueAgain.rows.length, 0, 'Idempotency guard must prevent duplicate sends');
    await client.query('COMMIT');

    console.log('8. Verifying hard-delete cascade across all 5 tables...');
    await client.query('DELETE FROM auth.users WHERE id = $1', [USER_A]);
    for (const table of ['profiles', 'daily_logs', 'cycles', 'predictions', 'push_tokens']) {
      const countRes = await client.query(
        `SELECT COUNT(*)::INT AS c FROM public.${table} WHERE user_id = $1`,
        [USER_A],
      );
      assert.equal(countRes.rows[0].c, 0, `Table ${table} must have 0 rows after auth.users delete`);
    }

    console.log('ALL POSTGRESQL MIGRATION, RLS, RPC, WORKER, AND CASCADE CHECKS PASSED!');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Database verification failed:', err);
  process.exit(1);
});
