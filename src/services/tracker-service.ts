import type { NotesCipher } from '../crypto/encryption.js';
import type {
  ProfilePatchInput,
  TrackerRepository,
  UpsertPushTokenInput,
} from '../db/repository.js';
import { computeDashboardState, getLocalDateInTimezone, runCycleEngine } from '../engine/index.js';
import type {
  CycleRow,
  DailyLogPublic,
  DailyLogRow,
  DashboardState,
  FlowLevel,
  LhResult,
  PredictionRow,
  ProfileRow,
  PushTokenRow,
  SymptomInsights,
} from '../types/domain.js';

export interface UpsertDailyLogInput {
  date: string;
  flow_level?: FlowLevel;
  symptoms?: string[];
  mood?: string | null;
  bbt_c?: number | null;
  lh_result?: LhResult | null;
  notes?: string | null;
  reference_date?: string; // optional client local today for dashboard calculation
}

export interface PatchDailyLogInput {
  flow_level?: FlowLevel;
  symptoms?: string[];
  mood?: string | null;
  bbt_c?: number | null;
  lh_result?: LhResult | null;
  notes?: string | null;
  reference_date?: string;
}

/**
 * Escapes a value for RFC-4180 CSV output while neutralizing spreadsheet formula injection.
 */
function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Mitigate CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class TrackerService {
  constructor(
    private readonly repo: TrackerRepository,
    private readonly cipher: NotesCipher,
    private readonly userId: string,
  ) {}

  private decryptLogRow(row: DailyLogRow): DailyLogPublic {
    const notes = this.cipher.decryptNullable(row.notes_encrypted, {
      userId: this.userId,
      logDate: row.log_date,
    });

    return {
      id: row.id,
      log_date: row.log_date,
      flow_level: row.flow_level,
      symptoms: Array.isArray(row.symptoms) ? row.symptoms : [],
      mood: row.mood,
      bbt_c: row.bbt_c !== null ? Number(row.bbt_c) : null,
      lh_result: row.lh_result,
      notes,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  /**
   * Upserts a daily log (encrypting notes via AES-256-GCM), synchronously runs the
   * deterministic Cycle & WMA Prediction Engine, commits derived state atomically,
   * and returns the saved log + updated home-screen state in a single API round-trip.
   */
  async upsertLog(input: UpsertDailyLogInput): Promise<{
    log: DailyLogPublic;
    dashboard: DashboardState;
  }> {
    const hasNotesField = Object.prototype.hasOwnProperty.call(input, 'notes');
    const encryptedNotes = hasNotesField
      ? this.cipher.encryptNullable(input.notes ?? null, {
          userId: this.userId,
          logDate: input.date,
        })
      : null;

    const normalizedSymptoms = (input.symptoms ?? [])
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    // Round-trip 1: Upsert log + fetch minimal snapshot for cycle stitching
    const { saved_log: savedLog, snapshot } = await this.repo.upsertDailyLogAndSnapshot({
      log_date: input.date,
      flow_level: input.flow_level ?? 'none',
      symptoms: Array.from(new Set(normalizedSymptoms)),
      mood: input.mood?.trim().toLowerCase() || null,
      bbt_c: input.bbt_c ?? null,
      lh_result: input.lh_result ?? null,
      notes_encrypted: encryptedNotes,
      update_notes: hasNotesField,
    });

    // Pure CPU execution (< 1ms)
    const engineResult = runCycleEngine(snapshot);

    // Round-trip 2: Atomic transactional upsert of cycles + cached prediction
    const committed = await this.repo.commitCycleEngineState(
      engineResult.cycles,
      engineResult.prediction,
    );

    const dashboardDate =
      input.reference_date ?? getLocalDateInTimezone(snapshot.profile.timezone);
    const latestCycle = committed.cycles[0] ?? null; // ordered DESC by start_date

    const dashboard = computeDashboardState({
      date: dashboardDate,
      profile: snapshot.profile,
      latestCycle,
      prediction: committed.prediction,
      todayFlowLevel: dashboardDate === savedLog.log_date ? savedLog.flow_level : undefined,
    });

    return {
      log: this.decryptLogRow(savedLog),
      dashboard,
    };
  }

  /**
   * True partial update (`PATCH /v1/logs/:date`): updates ONLY fields explicitly
   * provided in the request payload, preserving all omitted columns untouched.
   */
  async patchLog(
    date: string,
    input: PatchDailyLogInput,
  ): Promise<{
    log: DailyLogPublic;
    dashboard: DashboardState;
  }> {
    const has = (key: keyof PatchDailyLogInput) =>
      Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

    const updateFlow = has('flow_level');
    const updateSymptoms = has('symptoms');
    const updateMood = has('mood');
    const updateBbt = has('bbt_c');
    const updateLh = has('lh_result');
    const updateNotes = has('notes');

    const encryptedNotes = updateNotes
      ? this.cipher.encryptNullable(input.notes ?? null, {
          userId: this.userId,
          logDate: date,
        })
      : null;

    const normalizedSymptoms = updateSymptoms
      ? Array.from(
          new Set((input.symptoms ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean)),
        )
      : undefined;

    const { saved_log: savedLog, snapshot } = await this.repo.patchDailyLogAndSnapshot({
      log_date: date,
      flow_level: input.flow_level,
      update_flow: updateFlow,
      symptoms: normalizedSymptoms,
      update_symptoms: updateSymptoms,
      mood: updateMood ? (input.mood?.trim().toLowerCase() || null) : undefined,
      update_mood: updateMood,
      bbt_c: input.bbt_c,
      update_bbt: updateBbt,
      lh_result: input.lh_result,
      update_lh: updateLh,
      notes_encrypted: encryptedNotes,
      update_notes: updateNotes,
    });

    const engineResult = runCycleEngine(snapshot);
    const committed = await this.repo.commitCycleEngineState(
      engineResult.cycles,
      engineResult.prediction,
    );

    const dashboardDate =
      input.reference_date ?? getLocalDateInTimezone(snapshot.profile.timezone);
    const latestCycle = committed.cycles[0] ?? null;

    const dashboard = computeDashboardState({
      date: dashboardDate,
      profile: snapshot.profile,
      latestCycle,
      prediction: committed.prediction,
      todayFlowLevel: dashboardDate === savedLog.log_date ? savedLog.flow_level : undefined,
    });

    return {
      log: this.decryptLogRow(savedLog),
      dashboard,
    };
  }

  /**
   * Deletes a daily log, synchronously re-stitches cycles and recomputes forecasts,
   * and returns the updated home-screen state.
   */
  async deleteLog(
    logDate: string,
    referenceDate?: string,
  ): Promise<{ deleted: boolean; dashboard: DashboardState }> {
    const { deleted, snapshot } = await this.repo.deleteDailyLogAndSnapshot(logDate);
    const engineResult = runCycleEngine(snapshot);
    const committed = await this.repo.commitCycleEngineState(
      engineResult.cycles,
      engineResult.prediction,
    );

    const dashboardDate = referenceDate ?? getLocalDateInTimezone(snapshot.profile.timezone);
    const latestCycle = committed.cycles[0] ?? null;

    const dashboard = computeDashboardState({
      date: dashboardDate,
      profile: snapshot.profile,
      latestCycle,
      prediction: committed.prediction,
    });

    return { deleted, dashboard };
  }

  async listLogs(fromDate?: string, toDate?: string): Promise<DailyLogPublic[]> {
    const rows = await this.repo.listDailyLogs(fromDate, toDate);
    return rows.map((row) => this.decryptLogRow(row));
  }

  async getDashboard(date?: string): Promise<DashboardState> {
    const profile = await this.repo.getProfile();
    const targetDate = date ?? getLocalDateInTimezone(profile.timezone);
    const readModel = await this.repo.getDashboardReadModel(targetDate);

    return computeDashboardState({
      date: targetDate,
      profile: readModel.profile,
      latestCycle: readModel.latestCycle,
      prediction: readModel.prediction,
      todayFlowLevel: readModel.todayFlowLevel,
    });
  }

  async listCycles(): Promise<CycleRow[]> {
    return this.repo.listCycles();
  }

  /**
   * Excludes or re-includes an anomalous cycle (e.g., illness/travel) and immediately
   * refreshes predictions in a single atomic transaction.
   */
  async setCycleExcluded(
    cycleId: string,
    isExcluded: boolean,
  ): Promise<{ cycle: CycleRow; prediction: PredictionRow } | null> {
    const updated = await this.repo.updateCycleExclusion(cycleId, isExcluded);
    if (!updated) return null;

    const snapshot = await this.repo.getCycleEngineSnapshot();
    const engineResult = runCycleEngine(snapshot);
    const committed = await this.repo.commitCycleEngineState(
      engineResult.cycles,
      engineResult.prediction,
    );

    const refreshedCycle =
      committed.cycles.find((c) => c.id === cycleId) ??
      committed.cycles.find((c) => c.start_date === updated.start_date) ??
      updated;

    return {
      cycle: refreshedCycle,
      prediction: committed.prediction,
    };
  }

  async getInsights(lookbackCycles = 12): Promise<SymptomInsights> {
    return this.repo.getSymptomInsights(lookbackCycles);
  }

  async getProfile(): Promise<ProfileRow> {
    return this.repo.getProfile();
  }

  /**
   * Updates user settings / life-stage mode and immediately recomputes predictions
   * (e.g., pausing forecasts cleanly when switching to `pregnant` or `postpartum`).
   */
  async updateProfile(
    patch: ProfilePatchInput,
  ): Promise<{ profile: ProfileRow; prediction: PredictionRow }> {
    const profile = await this.repo.updateProfile(patch);
    const snapshot = await this.repo.getCycleEngineSnapshot();
    const engineResult = runCycleEngine(snapshot);
    const committed = await this.repo.commitCycleEngineState(
      engineResult.cycles,
      engineResult.prediction,
    );

    return {
      profile,
      prediction: committed.prediction,
    };
  }

  async listPushTokens(): Promise<PushTokenRow[]> {
    return this.repo.listPushTokens();
  }

  async registerPushToken(input: UpsertPushTokenInput): Promise<PushTokenRow> {
    return this.repo.upsertPushToken(input);
  }

  async deletePushToken(tokenId: string): Promise<boolean> {
    return this.repo.deletePushToken(tokenId);
  }

  async exportJson(): Promise<{
    exported_at: string;
    profile: ProfileRow;
    daily_logs: DailyLogPublic[];
    cycles: CycleRow[];
    prediction: PredictionRow | null;
  }> {
    const data = await this.repo.exportAllUserData();
    return {
      exported_at: new Date().toISOString(),
      profile: data.profile,
      daily_logs: data.daily_logs.map((row) => this.decryptLogRow(row)),
      cycles: data.cycles,
      prediction: data.prediction,
    };
  }

  async exportCsv(): Promise<string> {
    const data = await this.repo.exportAllUserData();
    const decryptedLogs = data.daily_logs.map((row) => this.decryptLogRow(row));

    const header = [
      'log_date',
      'flow_level',
      'symptoms',
      'mood',
      'bbt_c',
      'lh_result',
      'notes',
    ].join(',');

    const lines = [header];
    for (const log of decryptedLogs) {
      lines.push(
        [
          csvEscape(log.log_date),
          csvEscape(log.flow_level),
          csvEscape(log.symptoms.join('; ')),
          csvEscape(log.mood),
          csvEscape(log.bbt_c),
          csvEscape(log.lh_result),
          csvEscape(log.notes),
        ].join(','),
      );
    }

    return lines.join('\r\n');
  }
}
