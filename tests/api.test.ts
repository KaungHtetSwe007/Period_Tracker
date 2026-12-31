import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { parseTrustProxy, type AppConfig } from '../src/config/env.js';
import type {
  PatchDailyLogRepoInput,
  ProfilePatchInput,
  TrackerRepository,
  UpsertDailyLogRepoInput,
  UpsertPushTokenInput,
} from '../src/db/repository.js';
import {
  MEDICAL_DISCLAIMER,
  type CycleRow,
  type DailyLogRow,
  type DerivedCycle,
  type DerivedPrediction,
  type EngineSnapshot,
  type FlowLevel,
  type PredictionRow,
  type ProfileRow,
  type PushTokenRow,
  type SymptomInsights,
} from '../src/types/domain.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

class InMemoryTrackerRepository implements TrackerRepository {
  profile: ProfileRow;
  logs = new Map<string, DailyLogRow>();
  cycles = new Map<string, CycleRow>();
  prediction: PredictionRow | null = null;
  pushTokens = new Map<string, PushTokenRow>();

  constructor(private readonly userId: string) {
    this.profile = {
      user_id: userId,
      display_name: null,
      birth_year: null,
      avatar_color: 'rose',
      timezone: 'UTC',
      mode: 'tracking',
      baseline_cycle_len: 28,
      baseline_period_len: 5,
      luteal_len: 14,
      notification_hour: 9,
      discreet_notifications: true,
    };
  }

  async getProfile(): Promise<ProfileRow> {
    return { ...this.profile };
  }

  async updateProfile(patch: ProfilePatchInput): Promise<ProfileRow> {
    const cleanPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) cleanPatch[k] = v;
    }
    this.profile = { ...this.profile, ...cleanPatch } as ProfileRow;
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
      user_id: this.userId,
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

  async patchDailyLogAndSnapshot(
    input: PatchDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }> {
    const now = new Date().toISOString();
    const existing = this.logs.get(input.log_date);
    const saved: DailyLogRow = {
      id: existing?.id ?? randomUUID(),
      user_id: this.userId,
      log_date: input.log_date,
      flow_level: input.update_flow ? (input.flow_level ?? 'none') : (existing?.flow_level ?? 'none'),
      symptoms: input.update_symptoms ? (input.symptoms ?? []) : (existing?.symptoms ?? []),
      mood: input.update_mood ? (input.mood ?? null) : (existing?.mood ?? null),
      bbt_c: input.update_bbt ? (input.bbt_c ?? null) : (existing?.bbt_c ?? null),
      lh_result: input.update_lh ? (input.lh_result ?? null) : (existing?.lh_result ?? null),
      notes_encrypted: input.update_notes
        ? (input.notes_encrypted ?? null)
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
        user_id: this.userId,
        created_at: prev?.created_at ?? now,
        updated_at: now,
      });
    }
    this.cycles = nextMap;
    this.prediction = {
      ...prediction,
      user_id: this.userId,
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
      user_id: this.userId,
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

function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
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
    RATE_LIMIT_IP_MAX: 2000,
    RATE_LIMIT_WINDOW_MS: 60_000,
    TRUST_PROXY: 'false',
    trustProxyConfig: false,
    NOTIFICATION_PROVIDER: 'console',
    NOTIFICATION_POLL_INTERVAL_MS: 300_000,
    ...overrides,
  };
}

describe('P0 Fix #2: Trust Proxy Configuration Parser', () => {
  it('defaults safely to false and supports hop counts and CIDR lists', () => {
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    const singleHop = parseTrustProxy('1');
    expect(typeof singleHop).toBe('function');
    if (typeof singleHop === 'function') {
      expect(singleHop('10.0.0.1', 1)).toBe(true);
      expect(singleHop('10.0.0.1', 2)).toBe(false);
    }
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('127.0.0.1, 10.0.0.0/8')).toEqual(['127.0.0.1', '10.0.0.0/8']);
  });
});

describe('Period Tracker REST API (Fastify v5 Integration)', () => {
  let app: FastifyInstance;
  let repoA: InMemoryTrackerRepository;
  let repoB: InMemoryTrackerRepository;
  const deletedAccounts: Array<{ userId: string; accessToken: string }> = [];

  beforeAll(async () => {
    repoA = new InMemoryTrackerRepository(USER_A);
    repoB = new InMemoryTrackerRepository(USER_B);

    app = await buildApp({
      config: makeTestConfig(),
      disableRateLimit: true,
      authResolver: async (req) => {
        if (req.headers.authorization === 'Bearer jwt-user-a') {
          return { auth: { userId: USER_A, accessToken: 'jwt-user-a' }, repo: repoA };
        }
        if (req.headers.authorization === 'Bearer jwt-user-b') {
          return { auth: { userId: USER_B, accessToken: 'jwt-user-b' }, repo: repoB };
        }
        const err = new Error('Missing or invalid Authorization Bearer token');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      },
      hardDeleteAccount: async (userId, accessToken) => {
        deletedAccounts.push({ userId, accessToken });
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const headersA = { authorization: 'Bearer jwt-user-a' };

  it('rejects unauthenticated requests to /v1 endpoints including /v1/export', async () => {
    const dashRes = await app.inject({ method: 'GET', url: '/v1/dashboard' });
    expect(dashRes.statusCode).toBe(401);

    const exportJsonRes = await app.inject({ method: 'GET', url: '/v1/export?format=json' });
    expect(exportJsonRes.statusCode).toBe(401);

    const exportCsvRes = await app.inject({ method: 'GET', url: '/v1/export?format=csv' });
    expect(exportCsvRes.statusCode).toBe(401);
  });

  it('upserts daily logs, encrypts notes at rest, stitches cycles, and updates dashboard', async () => {
    for (const date of ['2026-01-01', '2026-01-02', '2026-01-03']) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/logs',
        headers: headersA,
        payload: {
          date,
          flow_level: 'medium',
          symptoms: ['Cramps', 'Fatigue'],
          mood: 'Calm',
          bbt_c: 36.4,
          lh_result: 'negative',
          notes: '=HYPERLINK("http://evil") secret personal note',
          reference_date: date,
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().log.notes).toBe('=HYPERLINK("http://evil") secret personal note');
      expect(res.json().dashboard.current_phase).toBe('menstrual');
    }

    const storedRaw = repoA.logs.get('2026-01-01');
    expect(storedRaw?.notes_encrypted).toBeTruthy();
    expect(storedRaw?.notes_encrypted).not.toContain('secret personal note');
    expect(storedRaw?.notes_encrypted?.startsWith('v1:')).toBe(true);

    const res2 = await app.inject({
      method: 'POST',
      url: '/v1/logs',
      headers: headersA,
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

  it('P2 Fix #7: PATCH /v1/logs/:date preserves omitted fields whereas PUT /v1/logs/:date replaces all fields', async () => {
    // PATCH only flow_level on 2026-01-01 -> symptoms, mood, bbt_c, lh_result, and notes MUST remain intact
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/v1/logs/2026-01-01',
      headers: headersA,
      payload: { flow_level: 'heavy' },
    });
    expect(patchRes.statusCode).toBe(200);
    const patchedLog = patchRes.json().log;
    expect(patchedLog.flow_level).toBe('heavy');
    expect(patchedLog.symptoms).toEqual(['cramps', 'fatigue']);
    expect(patchedLog.mood).toBe('calm');
    expect(patchedLog.bbt_c).toBe(36.4);
    expect(patchedLog.lh_result).toBe('negative');
    expect(patchedLog.notes).toBe('=HYPERLINK("http://evil") secret personal note');

    // Empty PATCH must fail validation
    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/v1/logs/2026-01-01',
      headers: headersA,
      payload: {},
    });
    expect(badPatch.statusCode).toBe(400);

    // PUT replaces the entire resource cleanly
    const putRes = await app.inject({
      method: 'PUT',
      url: '/v1/logs/2026-01-02',
      headers: headersA,
      payload: { flow_level: 'light' },
    });
    expect(putRes.statusCode).toBe(200);
    const putLog = putRes.json().log;
    expect(putLog.flow_level).toBe('light');
    expect(putLog.symptoms).toEqual([]);
    expect(putLog.mood).toBeNull();
    expect(putLog.bbt_c).toBeNull();
    expect(putLog.lh_result).toBeNull();
    expect(putLog.notes).toBeNull();
  });

  it('P2 Fix #8: PATCH /v1/profile preserves omitted profile fields without resetting to defaults', async () => {
    const first = await app.inject({
      method: 'PATCH',
      url: '/v1/profile',
      headers: headersA,
      payload: {
        display_name: 'May',
        birth_year: 1998,
        avatar_color: 'sage',
        baseline_cycle_len: 31,
        mode: 'trying_to_conceive',
      },
    });
    expect(first.statusCode).toBe(200);

    // Partial update of ONLY notification_hour must preserve all other customized fields
    const second = await app.inject({
      method: 'PATCH',
      url: '/v1/profile',
      headers: headersA,
      payload: { notification_hour: 20 },
    });
    expect(second.statusCode).toBe(200);
    const p = second.json().profile;
    expect(p.notification_hour).toBe(20);
    expect(p.display_name).toBe('May');
    expect(p.birth_year).toBe(1998);
    expect(p.avatar_color).toBe('sage');
    expect(p.baseline_cycle_len).toBe(31);
    expect(p.mode).toBe('trying_to_conceive');

    // Restore tracking mode for subsequent tests
    await app.inject({
      method: 'PATCH',
      url: '/v1/profile',
      headers: headersA,
      payload: { mode: 'tracking', baseline_cycle_len: 28 },
    });
  });

  it('excludes an anomalous cycle via PATCH /v1/cycles/:id and refreshes predictions', async () => {
    const cyclesRes = await app.inject({
      method: 'GET',
      url: '/v1/cycles',
      headers: headersA,
    });
    const cycles = cyclesRes.json().cycles as CycleRow[];
    const completedCycle = cycles.find((c) => c.cycle_length === 30)!;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/v1/cycles/${completedCycle.id}`,
      headers: headersA,
      payload: { is_excluded: true },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().cycle.is_excluded).toBe(true);
    expect(patchRes.json().prediction.predicted_cycle_len).toBe(28);
  });

  it('P2 Fix #11: exports decrypted JSON and CSV with strict no-store cache headers and formula neutralization', async () => {
    const csvRes = await app.inject({
      method: 'GET',
      url: '/v1/export?format=csv',
      headers: headersA,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.headers['cache-control']).toContain('no-store');
    expect(csvRes.headers['pragma']).toBe('no-cache');
    expect(csvRes.headers['x-content-type-options']).toBe('nosniff');
    expect(csvRes.body).toContain("'=HYPERLINK");

    const jsonRes = await app.inject({
      method: 'GET',
      url: '/v1/export?format=json',
      headers: headersA,
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['cache-control']).toContain('no-store');
    expect(jsonRes.headers['pragma']).toBe('no-cache');
    expect(jsonRes.json().daily_logs.length).toBeGreaterThan(0);
  });

  it('P1 Fix #5: DELETE /v1/account enforces confirmation and passes userId + accessToken for session revocation & deletion', async () => {
    const badRes = await app.inject({
      method: 'DELETE',
      url: '/v1/account',
      headers: headersA,
      payload: { confirm: 'WRONG' },
    });
    expect(badRes.statusCode).toBe(400);

    const okRes = await app.inject({
      method: 'DELETE',
      url: '/v1/account',
      headers: headersA,
      payload: { confirm: 'DELETE_MY_ACCOUNT' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(deletedAccounts).toEqual([{ userId: USER_A, accessToken: 'jwt-user-a' }]);
  });
});

describe('P1 Fix #3 & P3 Fix #13: Two-Tier Rate Limiting & Concurrent API Load', () => {
  it('enforces per-user rate limit independently of shared IP and handles concurrent load cleanly', async () => {
    const repoA = new InMemoryTrackerRepository(USER_A);
    const repoB = new InMemoryTrackerRepository(USER_B);

    const limitedApp = await buildApp({
      config: makeTestConfig({
        RATE_LIMIT_MAX: 3, // per authenticated user
        RATE_LIMIT_IP_MAX: 20, // higher global IP ceiling
        RATE_LIMIT_WINDOW_MS: 60_000,
      }),
      disableRateLimit: false,
      authResolver: async (req) => {
        if (req.headers.authorization === 'Bearer jwt-user-a') {
          return { auth: { userId: USER_A, accessToken: 'jwt-user-a' }, repo: repoA };
        }
        if (req.headers.authorization === 'Bearer jwt-user-b') {
          return { auth: { userId: USER_B, accessToken: 'jwt-user-b' }, repo: repoB };
        }
        const err = new Error('Unauthorized');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      },
      hardDeleteAccount: async () => undefined,
    });

    try {
      // User A sends 3 allowed requests from IP 127.0.0.1
      for (let i = 0; i < 3; i++) {
        const res = await limitedApp.inject({
          method: 'GET',
          url: '/v1/profile',
          headers: { authorization: 'Bearer jwt-user-a' },
        });
        expect(res.statusCode).toBe(200);
      }

      // User A's 4th request is rate-limited (429)
      const userABlocked = await limitedApp.inject({
        method: 'GET',
        url: '/v1/profile',
        headers: { authorization: 'Bearer jwt-user-a' },
      });
      expect(userABlocked.statusCode).toBe(429);

      // User B from the EXACT SAME IP (127.0.0.1) is NOT blocked by User A's quota!
      const userBAllowed = await limitedApp.inject({
        method: 'GET',
        url: '/v1/profile',
        headers: { authorization: 'Bearer jwt-user-b' },
      });
      expect(userBAllowed.statusCode).toBe(200);

      // Concurrent load burst: 12 simultaneous health/unauth requests should hit IP limit cleanly with zero 500s
      const burst = await Promise.all(
        Array.from({ length: 20 }, () =>
          limitedApp.inject({ method: 'GET', url: '/health' }),
        ),
      );
      const statuses = burst.map((r) => r.statusCode);
      expect(statuses.every((s) => s === 200 || s === 429)).toBe(true);
      expect(statuses.includes(429)).toBe(true);
    } finally {
      await limitedApp.close();
    }
  });
});
