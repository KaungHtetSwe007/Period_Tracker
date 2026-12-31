import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AvatarColor,
  CycleRow,
  DailyLogRow,
  DerivedCycle,
  DerivedPrediction,
  EngineSnapshot,
  FlowLevel,
  LhResult,
  LifeStageMode,
  PredictionRow,
  ProfileRow,
  PushPlatform,
  PushTokenRow,
  SymptomInsights,
} from '../types/domain.js';

export interface UpsertDailyLogRepoInput {
  log_date: string;
  flow_level: FlowLevel;
  symptoms: string[];
  mood: string | null;
  bbt_c: number | null;
  lh_result: LhResult | null;
  notes_encrypted: string | null;
  update_notes: boolean;
}

export interface PatchDailyLogRepoInput {
  log_date: string;
  flow_level?: FlowLevel;
  update_flow: boolean;
  symptoms?: string[];
  update_symptoms: boolean;
  mood?: string | null;
  update_mood: boolean;
  bbt_c?: number | null;
  update_bbt: boolean;
  lh_result?: LhResult | null;
  update_lh: boolean;
  notes_encrypted?: string | null;
  update_notes: boolean;
}

export interface ProfilePatchInput {
  display_name?: string | null;
  birth_year?: number | null;
  avatar_color?: AvatarColor;
  timezone?: string;
  mode?: LifeStageMode;
  baseline_cycle_len?: number;
  baseline_period_len?: number;
  luteal_len?: number;
  notification_hour?: number;
  discreet_notifications?: boolean;
}

export interface UpsertPushTokenInput {
  token: string;
  platform: PushPlatform;
  reminder_days_before: number;
  custom_message: string | null;
  enabled: boolean;
}

export interface TrackerRepository {
  getProfile(): Promise<ProfileRow>;
  updateProfile(patch: ProfilePatchInput): Promise<ProfileRow>;
  upsertDailyLogAndSnapshot(
    input: UpsertDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }>;
  patchDailyLogAndSnapshot(
    input: PatchDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }>;
  deleteDailyLogAndSnapshot(
    logDate: string,
  ): Promise<{ deleted: boolean; snapshot: EngineSnapshot }>;
  getCycleEngineSnapshot(): Promise<EngineSnapshot>;
  commitCycleEngineState(
    cycles: DerivedCycle[],
    prediction: DerivedPrediction,
  ): Promise<{ cycles: CycleRow[]; prediction: PredictionRow }>;
  listDailyLogs(fromDate?: string, toDate?: string): Promise<DailyLogRow[]>;
  listCycles(): Promise<CycleRow[]>;
  updateCycleExclusion(cycleId: string, isExcluded: boolean): Promise<CycleRow | null>;
  getDashboardReadModel(date: string): Promise<{
    profile: ProfileRow;
    latestCycle: CycleRow | null;
    prediction: PredictionRow | null;
    todayFlowLevel: FlowLevel | null;
  }>;
  getSymptomInsights(lookbackCycles: number): Promise<SymptomInsights>;
  listPushTokens(): Promise<PushTokenRow[]>;
  upsertPushToken(input: UpsertPushTokenInput): Promise<PushTokenRow>;
  deletePushToken(tokenId: string): Promise<boolean>;
  exportAllUserData(): Promise<{
    profile: ProfileRow;
    daily_logs: DailyLogRow[];
    cycles: CycleRow[];
    prediction: PredictionRow | null;
  }>;
}

export class RepositoryError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(message: string, statusCode = 500, code?: string) {
    super(message);
    this.name = 'RepositoryError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function throwPostgrestError(context: string, error: { message: string; code?: string }): never {
  const statusCode =
    error.code === '42501'
      ? 403
      : error.code === '23505'
        ? 409
        : error.code === '22P02' || error.code === '23514'
          ? 400
          : 500;
  throw new RepositoryError(`${context}: ${error.message}`, statusCode, error.code);
}

/**
 * RLS-enforced Supabase repository.
 * Every operation uses the per-request user-scoped SupabaseClient.
 */
export class SupabaseTrackerRepository implements TrackerRepository {
  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
  ) {}

  async getProfile(): Promise<ProfileRow> {
    const { data, error } = await this.client
      .from('profiles')
      .select('*')
      .eq('user_id', this.userId)
      .maybeSingle();

    if (error) throwPostgrestError('Failed to fetch profile', error);
    if (data) return data as ProfileRow;

    // Auto-create default profile if trigger did not run
    const { data: created, error: createError } = await this.client
      .from('profiles')
      .upsert({ user_id: this.userId }, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (createError) throwPostgrestError('Failed to initialize profile', createError);
    return created as ProfileRow;
  }

  async updateProfile(patch: ProfilePatchInput): Promise<ProfileRow> {
    // Strip undefined values so omitted fields are never touched
    const cleanPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        cleanPatch[k] = v;
      }
    }

    // Ensure profile row exists without overwriting any existing columns
    const { error: ensureErr } = await this.client
      .from('profiles')
      .upsert({ user_id: this.userId }, { onConflict: 'user_id', ignoreDuplicates: true });

    if (ensureErr) throwPostgrestError('Failed to ensure profile exists', ensureErr);

    if (Object.keys(cleanPatch).length === 0) {
      return this.getProfile();
    }

    // Explicit UPDATE guarantees omitted profile fields preserve their persisted values
    const { data, error } = await this.client
      .from('profiles')
      .update(cleanPatch)
      .eq('user_id', this.userId)
      .select('*')
      .single();

    if (error) throwPostgrestError('Failed to update profile', error);
    return data as ProfileRow;
  }

  async upsertDailyLogAndSnapshot(
    input: UpsertDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }> {
    const { data, error } = await this.client.rpc('upsert_daily_log_and_snapshot', {
      p_log_date: input.log_date,
      p_flow_level: input.flow_level,
      p_symptoms: input.symptoms,
      p_mood: input.mood,
      p_bbt_c: input.bbt_c,
      p_lh_result: input.lh_result,
      p_notes_encrypted: input.notes_encrypted,
      p_update_notes: input.update_notes,
    });

    if (error) throwPostgrestError('Failed to upsert daily log', error);
    return data as { saved_log: DailyLogRow; snapshot: EngineSnapshot };
  }

  async patchDailyLogAndSnapshot(
    input: PatchDailyLogRepoInput,
  ): Promise<{ saved_log: DailyLogRow; snapshot: EngineSnapshot }> {
    const { data, error } = await this.client.rpc('patch_daily_log_and_snapshot', {
      p_log_date: input.log_date,
      p_flow_level: input.flow_level ?? 'none',
      p_update_flow: input.update_flow,
      p_symptoms: input.symptoms ?? [],
      p_update_symptoms: input.update_symptoms,
      p_mood: input.mood ?? null,
      p_update_mood: input.update_mood,
      p_bbt_c: input.bbt_c ?? null,
      p_update_bbt: input.update_bbt,
      p_lh_result: input.lh_result ?? null,
      p_update_lh: input.update_lh,
      p_notes_encrypted: input.notes_encrypted ?? null,
      p_update_notes: input.update_notes,
    });

    if (error) throwPostgrestError('Failed to patch daily log', error);
    return data as { saved_log: DailyLogRow; snapshot: EngineSnapshot };
  }

  async deleteDailyLogAndSnapshot(
    logDate: string,
  ): Promise<{ deleted: boolean; snapshot: EngineSnapshot }> {
    const { data, error } = await this.client.rpc('delete_daily_log_and_snapshot', {
      p_log_date: logDate,
    });

    if (error) throwPostgrestError('Failed to delete daily log', error);
    return data as { deleted: boolean; snapshot: EngineSnapshot };
  }

  async getCycleEngineSnapshot(): Promise<EngineSnapshot> {
    const { data, error } = await this.client.rpc('get_cycle_engine_snapshot');
    if (error) throwPostgrestError('Failed to fetch cycle engine snapshot', error);
    return data as EngineSnapshot;
  }

  async commitCycleEngineState(
    cycles: DerivedCycle[],
    prediction: DerivedPrediction,
  ): Promise<{ cycles: CycleRow[]; prediction: PredictionRow }> {
    const { data, error } = await this.client.rpc('commit_cycle_engine_state', {
      p_cycles: cycles,
      p_prediction: prediction,
    });

    if (error) throwPostgrestError('Failed to commit cycle engine state', error);
    return data as { cycles: CycleRow[]; prediction: PredictionRow };
  }

  async listDailyLogs(fromDate?: string, toDate?: string): Promise<DailyLogRow[]> {
    let query = this.client
      .from('daily_logs')
      .select('*')
      .eq('user_id', this.userId)
      .order('log_date', { ascending: false });

    if (fromDate) query = query.gte('log_date', fromDate);
    if (toDate) query = query.lte('log_date', toDate);

    const { data, error } = await query;
    if (error) throwPostgrestError('Failed to list daily logs', error);
    return (data ?? []) as DailyLogRow[];
  }

  async listCycles(): Promise<CycleRow[]> {
    const { data, error } = await this.client
      .from('cycles')
      .select('*')
      .eq('user_id', this.userId)
      .order('start_date', { ascending: false });

    if (error) throwPostgrestError('Failed to list cycles', error);
    return (data ?? []) as CycleRow[];
  }

  async updateCycleExclusion(cycleId: string, isExcluded: boolean): Promise<CycleRow | null> {
    const { data, error } = await this.client
      .from('cycles')
      .update({ is_excluded: isExcluded })
      .eq('id', cycleId)
      .eq('user_id', this.userId)
      .select('*')
      .maybeSingle();

    if (error) throwPostgrestError('Failed to update cycle exclusion', error);
    return (data as CycleRow | null) ?? null;
  }

  async getDashboardReadModel(date: string): Promise<{
    profile: ProfileRow;
    latestCycle: CycleRow | null;
    prediction: PredictionRow | null;
    todayFlowLevel: FlowLevel | null;
  }> {
    // Execute all 4 read queries in parallel for minimum latency
    const [profile, latestCycleRes, predictionRes, todayLogRes] = await Promise.all([
      this.getProfile(),
      this.client
        .from('cycles')
        .select('*')
        .eq('user_id', this.userId)
        .order('start_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
      this.client
        .from('predictions')
        .select('*')
        .eq('user_id', this.userId)
        .maybeSingle(),
      this.client
        .from('daily_logs')
        .select('flow_level')
        .eq('user_id', this.userId)
        .eq('log_date', date)
        .maybeSingle(),
    ]);

    if (latestCycleRes.error) {
      throwPostgrestError('Failed to load latest cycle', latestCycleRes.error);
    }
    if (predictionRes.error) {
      throwPostgrestError('Failed to load predictions', predictionRes.error);
    }
    if (todayLogRes.error) {
      throwPostgrestError('Failed to load daily log', todayLogRes.error);
    }

    return {
      profile,
      latestCycle: (latestCycleRes.data as CycleRow | null) ?? null,
      prediction: (predictionRes.data as PredictionRow | null) ?? null,
      todayFlowLevel: (todayLogRes.data?.flow_level as FlowLevel | undefined) ?? null,
    };
  }

  async getSymptomInsights(lookbackCycles: number): Promise<SymptomInsights> {
    const { data, error } = await this.client.rpc('get_symptom_insights', {
      p_lookback_cycles: lookbackCycles,
    });
    if (error) throwPostgrestError('Failed to compute symptom insights', error);
    return data as SymptomInsights;
  }

  async listPushTokens(): Promise<PushTokenRow[]> {
    const { data, error } = await this.client
      .from('push_tokens')
      .select('*')
      .eq('user_id', this.userId)
      .order('created_at', { ascending: false });

    if (error) throwPostgrestError('Failed to list push tokens', error);
    return (data ?? []) as PushTokenRow[];
  }

  async upsertPushToken(input: UpsertPushTokenInput): Promise<PushTokenRow> {
    const { data, error } = await this.client
      .from('push_tokens')
      .upsert(
        {
          user_id: this.userId,
          token: input.token,
          platform: input.platform,
          reminder_days_before: input.reminder_days_before,
          custom_message: input.custom_message,
          enabled: input.enabled,
        },
        { onConflict: 'user_id,token' },
      )
      .select('*')
      .single();

    if (error) throwPostgrestError('Failed to register push token', error);
    return data as PushTokenRow;
  }

  async deletePushToken(tokenId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('push_tokens')
      .delete()
      .eq('id', tokenId)
      .eq('user_id', this.userId)
      .select('id');

    if (error) throwPostgrestError('Failed to delete push token', error);
    return (data?.length ?? 0) > 0;
  }

  async exportAllUserData(): Promise<{
    profile: ProfileRow;
    daily_logs: DailyLogRow[];
    cycles: CycleRow[];
    prediction: PredictionRow | null;
  }> {
    const [profile, dailyLogs, cycles, predictionRes] = await Promise.all([
      this.getProfile(),
      this.listDailyLogs(),
      this.listCycles(),
      this.client.from('predictions').select('*').eq('user_id', this.userId).maybeSingle(),
    ]);

    if (predictionRes.error) {
      throwPostgrestError('Failed to export predictions', predictionRes.error);
    }

    return {
      profile,
      daily_logs: dailyLogs,
      cycles,
      prediction: (predictionRes.data as PredictionRow | null) ?? null,
    };
  }
}
