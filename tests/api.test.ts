import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import type {
  ProfilePatchInput,
  TrackerRepository,
  UpsertDailyLogRepoInput,
  UpsertPushTokenInput,
} from '../src/db/repository.js';
import { MEDICAL_DISCLAIMER, type CycleRow, type DailyLogRow, type DerivedCycle, type DerivedPrediction, type EngineSnapshot, type FlowLevel, type PredictionRow, type ProfileRow, type PushTokenRow, type SymptomInsights } from '../src/types/domain.js';
import { buildReminderCopy } from '../src/worker/notification-worker.js';

const TEST_USER_ID = '11111111-1111-4111-8111-111111111111';

class InMemoryTrackerRepository implements TrackerRepository {
  profile: ProfileRow = {
    user_id: TEST_USER_ID,
    timezone: 'UTC',
    mode: 'tracking',
    baseline_cycle_len: 28,
    baseline_period_len: 5,
    luteal_len: 14,
    notification_hour: 9,
    discreet_notifications: true,
  };

  logs = new Map<string, DailyLogRow>();
  cycles = new Map<string, CycleRow>(); // keyed by start_date
  prediction: PredictionRow | null = null;
  pushTokens = new Map<string, PushTokenRow>();

  async getProfile(): Promise<ProfileRow> {
    return { ...this.profile };
  }

  async updateProfile(patch: ProfilePatchInput): Promise<ProfileRow> {
    this.profile = { ...this.profile, ...patch };
    return { ...this.profile };
  }

  private buildSnapshot(): EngineSnapshot {
    const engineLogs = Array.from(this.logs.values())
      .filter(
        (l) =>
          l.flow_level === 'light' ||
          l.flow_level === 'medium' ||
          l.flow_level === 'heavy' ||
          l.bbt_c !== null ||
          l.lh_result !== null,
      )
      .sort((a, b) => a.log_date.localeCompare(b.log_date))
      .map((l) => ({
        log_date: l.log_date,
        flow_level: l.flow_level,
        bbt_c: l.bbt_c,
        lh_result: l.lh_result,
      }));

    const existingCycles = Array.from(this.cycles.values())
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .map((c) => ({
        id: c.id,
        start_date: c.start_date,
        is_excluded: c.is_excluded,
      }));

    return {
      profile: { ...this.profile },
      logs: engineLogs,
      existing_cycles: existingCycles,
    };
  }

  async upsertDailyLogAndSnapshot(
    input: UpsertDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }> {
    const now = new Date().toISOString();
    const existing = this.logs.get(input.log_date);
    const saved: DailyLogRow = {
      id: existing?.id ?? randomUUID(),
      user_id: TEST_USER_ID,
      log_date: input.log_date,
      flow_level: input.flow_level,
      symptoms: input.symptoms,
      mood: input.mood,
      bbt_c: input.bbt_c,
      lh_result: input.lh_result,
      notes_encrypted: input.update_notes
        ? input.notes_encrypted
        : (existing?.notes_encrypted ?? null),
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.logs.set(input.log_date, saved);
    return { saved_log: saved, snapshot: this.buildSnapshot() };
  }

  async deleteDailyLogAndSnapshot(
    logDate: string,
  ): Promise<{ deleted: boolean; snapshot: EngineSnapshot }> {
    const deleted = this.logs.delete(logDate);
    return { deleted, snapshot: this.buildSnapshot() };
  }

  async getCycleEngineSnapshot(): Promise<EngineSnapshot> {
    return this.buildSnapshot();
  }

  async commitCycleEngineState(
    cycles: DerivedCycle[],
    prediction: DerivedPrediction,
  ): Promise<{ cycles: CycleRow[]; prediction: PredictionRow }> {
    const now = new Date().toISOString();
    const nextMap = new Map<string, CycleRow>();
    for (const c of cycles) {
      const prev = this.cycles.get(c.start_date);
      nextMap.set(c.start_date, {
        ...c,
        id: prev?.id ?? randomUUID(),
        user_id: TEST_USER_ID,
        created_at: prev?.created_at ?? now,
        updated_at: now,
      });
    }
    this.cycles = nextMap;
    this.prediction = {
      ...prediction,
      user_id: TEST_USER_ID,
      medical_disclaimer: MEDICAL_DISCLAIMER,
      updated_at: now,
    };
    return {
      cycles: await this.listCycles(),
      prediction: this.prediction,
    };
  }

  async listDailyLogs(fromDate?: string, toDate?: string): Promise<DailyLogRow[]> {
    return Array.from(this.logs.values())
      .filter((l) => (!fromDate || l.log_date >= fromDate) && (!toDate || l.log_date <= toDate))
      .sort((a, b) => b.log_date.localeCompare(a.log_date));
  }

  async listCycles(): Promise<CycleRow[]> {
    return Array.from(this.cycles.values()).sort((a, b) =>
      b.start_date.localeCompare(a.start_date),
    );
  }

  async updateCycleExclusion(cycleId: string, isExcluded: boolean): Promise<CycleRow | null> {
    for (const c of this.cycles.values()) {
      if (c.id === cycleId) {
        c.is_excluded = isExcluded;
        return { ...c };
      }
    }
    return null;
  }

  async getDashboardReadModel(date: string): Promise<{
    profile: ProfileRow;
    latestCycle: CycleRow | null;
    prediction: PredictionRow | null;
    todayFlowLevel: FlowLevel | null;
  }> {
    const allCycles = await this.listCycles();
    return {
      profile: { ...this.profile },
      latestCycle: allCycles[0] ?? null,
      prediction: this.prediction,
      todayFlowLevel: this.logs.get(date)?.flow_level ?? null,
    };
  }

  async getSymptomInsights(): Promise<SymptomInsights> {
    return {
      summary: {
        cycles_analyzed: this.cycles.size,
        valid_completed_cycles: 0,
        avg_cycle_length: null,
        min_cycle_length: null,
        max_cycle_length: null,
        avg_period_length: null,
        intermenstrual_bleeding_days: 0,
      },
      symptoms_by_phase: [],
      symptoms_by_cycle_day: [],
      moods_by_phase: [],
    };
  }

  async listPushTokens(): Promise<PushTokenRow[]> {
    return Array.from(this.pushTokens.values());
  }

  async upsertPushToken(input: UpsertPushTokenInput): Promise<PushTokenRow> {
    const now = new Date().toISOString();
    const row: PushTokenRow = {
      id: randomUUID(),
      user_id: TEST_USER_ID,
      token: input.token,
      platform: input.platform,
      reminder_days_before: input.reminder_days_before,
      custom_message: input.custom_message,
      enabled: input.enabled,
      last_notified_for_date: null,
      created_at: now,
      updated_at: now,
    };
    this.pushTokens.set(row.id, row);
    return row;
  }

  async deletePushToken(tokenId: string): Promise<boolean> {
    return this.pushTokens.delete(tokenId);
  }

  async exportAllUserData() {
    return {
      profile: await this.getProfile(),
      daily_logs: await this.listDailyLogs(),
      cycles: await this.listCycles(),
      prediction: this.prediction,
    };
  }
}

describe('Period Tracker REST API (Fastify v5 Integration)', () => {
  let app: FastifyInstance;
  let repo: InMemoryTrackerRepository;
  let deletedAccountUserId: string | null = null;

  beforeAll(async () => {
    repo = new InMemoryTrackerRepository();
    const testConfig: AppConfig = {
      NODE_ENV: 'test',
      PORT: 0,
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      CORS_ORIGINS: '*',
      corsOriginList: ['*'],
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key-placeholder',
      NOTES_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      NOTES_ENCRYPTION_KEY_VERSION: 'v1',
      NOTES_ENCRYPTION_PREVIOUS_KEYS: '',
      previousEncryptionKeys: {},
      RATE_LIMIT_MAX: 1000,
      RATE_LIMIT_WINDOW_MS: 60_000,
      NOTIFICATION_PROVIDER: 'console',
      NOTIFICATION_POLL_INTERVAL_MS: 300_000,
    };

    app = await buildApp({
      config: testConfig,
      disableRateLimit: true,
      authResolver: async (req) => {
        if (req.headers.authorization !== 'Bearer valid-test-jwt') {
          const err = new Error('Missing or invalid Authorization Bearer token');
          (err as Error & { statusCode?: number }).statusCode = 401;
          throw err;
        }
        return {
          auth: { userId: TEST_USER_ID, accessToken: 'valid-test-jwt' },
          repo,
        };
      },
      hardDeleteAccount: async (userId) => {
        deletedAccountUserId = userId;
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const authHeaders = { authorization: 'Bearer valid-test-jwt' };

  it('rejects unauthenticated requests to /v1 endpoints', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/dashboard' });
    expect(res.statusCode).toBe(401);
  });

  it('upserts daily logs, encrypts notes at rest, stitches cycles, and updates dashboard in one round-trip', async () => {
    // Log Cycle 1 (Jan 1-3) and Cycle 2 (Jan 29-31)
    for (const date of ['2026-01-01', '2026-01-02', '2026-01-03']) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/logs',
        headers: authHeaders,
        payload: {
          date,
          flow_level: 'medium',
          symptoms: ['Cramps', 'Fatigue'],
          mood: 'Calm',
          notes: '=HYPERLINK("http://evil") secret personal note',
          reference_date: date,
        },
      });
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.log.notes).toBe('=HYPERLINK("http://evil") secret personal note');
      expect(json.dashboard.current_phase).toBe('menstrual');
    }

    // Verify stored ciphertext in DB does NOT contain plaintext
    const storedRaw = repo.logs.get('2026-01-01');
    expect(storedRaw?.notes_encrypted).toBeTruthy();
    expect(storedRaw?.notes_encrypted).not.toContain('secret personal note');
    expect(storedRaw?.notes_encrypted?.startsWith('v1:')).toBe(true);

    // Log Cycle 2 starting 30 days later
    const res2 = await app.inject({
      method: 'POST',
      url: '/v1/logs',
      headers: authHeaders,
      payload: {
        date: '2026-01-31',
        flow_level: 'heavy',
        symptoms: ['cramps'],
        reference_date: '2026-01-31',
      },
    });
    expect(res2.statusCode).toBe(200);
    expect(res2.json().dashboard.predictions.predicted_cycle_len).toBe(30);
    expect(res2.json().dashboard.predictions.next_period_start).toBe('2026-03-02');
  });

  it('excludes an anomalous cycle via PATCH /v1/cycles/:id and refreshes predictions', async () => {
    const cyclesRes = await app.inject({
      method: 'GET',
      url: '/v1/cycles',
      headers: authHeaders,
    });
    const cycles = cyclesRes.json().cycles as CycleRow[];
    const completedCycle = cycles.find((c) => c.cycle_length === 30)!;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/v1/cycles/${completedCycle.id}`,
      headers: authHeaders,
      payload: { is_excluded: true },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().cycle.is_excluded).toBe(true);
    // Falls back to baseline 28 after excluding the only completed cycle
    expect(patchRes.json().prediction.predicted_cycle_len).toBe(28);
  });

  it('pauses forecasts when life-stage mode switches to pregnant via PATCH /v1/profile', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/v1/profile',
      headers: authHeaders,
      payload: { mode: 'pregnant' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().prediction.is_paused).toBe(true);

    const dash = await app.inject({
      method: 'GET',
      url: '/v1/dashboard?date=2026-02-15',
      headers: authHeaders,
    });
    expect(dash.statusCode).toBe(200);
    expect(dash.json().current_phase).toBe('paused');

    // Restore tracking mode
    await app.inject({
      method: 'PATCH',
      url: '/v1/profile',
      headers: authHeaders,
      payload: { mode: 'tracking' },
    });
  });

  it('exports decrypted JSON and CSV (neutralizing CSV formula injection)', async () => {
    const csvRes = await app.inject({
      method: 'GET',
      url: '/v1/export?format=csv',
      headers: authHeaders,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    // Leading '=' must be neutralized with leading single quote
    expect(csvRes.body).toContain("'=HYPERLINK");

    const jsonRes = await app.inject({
      method: 'GET',
      url: '/v1/export?format=json',
      headers: authHeaders,
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.json().daily_logs.length).toBeGreaterThan(0);
  });

  it('requires explicit confirmation for DELETE /v1/account and executes hard-delete', async () => {
    const badRes = await app.inject({
      method: 'DELETE',
      url: '/v1/account',
      headers: authHeaders,
      payload: { confirm: 'WRONG' },
    });
    expect(badRes.statusCode).toBe(400);

    const okRes = await app.inject({
      method: 'DELETE',
      url: '/v1/account',
      headers: authHeaders,
      payload: { confirm: 'DELETE_MY_ACCOUNT' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(deletedAccountUserId).toBe(TEST_USER_ID);
  });

  it('builds discreet lock-screen push notification copy when discreet_notifications=true', () => {
    const discreet = buildReminderCopy({
      push_token_id: 't1',
      user_id: TEST_USER_ID,
      token: 'fcm-token-1234567890',
      platform: 'ios',
      reminder_days_before: 2,
      custom_message: null,
      discreet_notifications: true,
      next_period_start: '2026-03-02',
      timezone: 'Asia/Yangon',
      user_local_date: '2026-02-28',
    });
    expect(discreet.body).toBe('Upcoming event in 2 days.');
    expect(discreet.body.toLowerCase()).not.toContain('period');
    expect(discreet.title.toLowerCase()).not.toContain('period');
  });
});
