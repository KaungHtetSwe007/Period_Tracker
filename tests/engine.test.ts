import { describe, expect, it } from 'vitest';
import {
  addDays,
  computeDashboardState,
  diffDays,
  parseIsoDateToDayNumber,
  runCycleEngine,
  stitchCycles,
  weightedMovingAverage,
} from '../src/engine/index.js';
import type { EngineLogInput, ProfileRow } from '../src/types/domain.js';

const baseProfile: ProfileRow = {
  user_id: '00000000-0000-0000-0000-000000000001',
  timezone: 'Asia/Yangon',
  mode: 'tracking',
  baseline_cycle_len: 28,
  baseline_period_len: 5,
  luteal_len: 14,
  notification_hour: 9,
  discreet_notifications: true,
};

function makePeriodLogs(startDate: string, lengthDays = 5): EngineLogInput[] {
  return Array.from({ length: lengthDays }, (_, i) => ({
    log_date: addDays(startDate, i),
    flow_level: i === 0 || i === lengthDays - 1 ? 'light' : 'medium',
    bbt_c: null,
    lh_result: null,
  }));
}

describe('Date Math Utility', () => {
  it('handles leap years and year rollovers cleanly without timezone drift', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2026-03-01', '2026-02-01')).toBe(28);
  });

  it('rejects non-existent calendar dates', () => {
    expect(() => parseIsoDateToDayNumber('2026-02-30')).toThrow();
    expect(() => parseIsoDateToDayNumber('2026-13-01')).toThrow();
    expect(() => parseIsoDateToDayNumber('not-a-date')).toThrow();
  });
});

describe('Step A: Period Stitching Rules', () => {
  it('ignores spotting and none flow levels when starting cycles', () => {
    const logs: EngineLogInput[] = [
      { log_date: '2026-01-01', flow_level: 'spotting', bbt_c: null, lh_result: null },
      { log_date: '2026-01-02', flow_level: 'none', bbt_c: null, lh_result: null },
      { log_date: '2026-01-03', flow_level: 'light', bbt_c: null, lh_result: null },
      { log_date: '2026-01-04', flow_level: 'heavy', bbt_c: null, lh_result: null },
      { log_date: '2026-01-05', flow_level: 'spotting', bbt_c: null, lh_result: null },
    ];

    const cycles = stitchCycles(logs);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.startDate).toBe('2026-01-03');
    expect(cycles[0]?.periodEndDate).toBe('2026-01-04');
    expect(cycles[0]?.periodLength).toBe(2);
  });

  it('merges periods across 1-2 dry or spotting gap days', () => {
    const logs: EngineLogInput[] = [
      { log_date: '2026-01-01', flow_level: 'heavy', bbt_c: null, lh_result: null },
      { log_date: '2026-01-02', flow_level: 'medium', bbt_c: null, lh_result: null },
      // 2-day gap (Jan 3 dry, Jan 4 spotting)
      { log_date: '2026-01-03', flow_level: 'none', bbt_c: null, lh_result: null },
      { log_date: '2026-01-04', flow_level: 'spotting', bbt_c: null, lh_result: null },
      { log_date: '2026-01-05', flow_level: 'light', bbt_c: null, lh_result: null },
    ];

    const cycles = stitchCycles(logs);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.startDate).toBe('2026-01-01');
    expect(cycles[0]?.periodEndDate).toBe('2026-01-05');
    expect(cycles[0]?.periodLength).toBe(5);
  });

  it('flags early bleeding (< 18 days from Day 1) as intermenstrual bleeding without resetting Day 1', () => {
    const logs: EngineLogInput[] = [
      ...makePeriodLogs('2026-01-01', 4),
      // Mid-cycle bleeding on Day 12 & 13 (separated by >2 dry days, but <18 days since Jan 1)
      { log_date: '2026-01-12', flow_level: 'light', bbt_c: null, lh_result: null },
      { log_date: '2026-01-13', flow_level: 'light', bbt_c: null, lh_result: null },
      // Actual next period on Jan 29 (28-day cycle)
      ...makePeriodLogs('2026-01-29', 5),
    ];

    const cycles = stitchCycles(logs);
    expect(cycles).toHaveLength(2);
    expect(cycles[0]?.startDate).toBe('2026-01-01');
    expect(cycles[0]?.periodEndDate).toBe('2026-01-04');
    expect(cycles[0]?.cycleLength).toBe(28);
    expect(cycles[0]?.intermenstrualBleedingDates).toEqual(['2026-01-12', '2026-01-13']);
    expect(cycles[1]?.startDate).toBe('2026-01-29');
    expect(cycles[1]?.cycleLength).toBeNull();
  });

  it('preserves manual is_excluded flags even when Day 1 shifts by 1 day on edit', () => {
    const logs = [...makePeriodLogs('2026-01-02', 4), ...makePeriodLogs('2026-01-30', 4)];
    const cycles = stitchCycles(logs, [
      { id: 'c1', start_date: '2026-01-01', is_excluded: true },
    ]);
    expect(cycles[0]?.isExcluded).toBe(true);
    expect(cycles[1]?.isExcluded).toBe(false);
  });
});

describe('Step B: Adaptive Statistical WMA Prediction Engine', () => {
  it('handles cold start (0 completed cycles) using profile baselines with low confidence', () => {
    const logs = makePeriodLogs('2026-01-01', 5);
    const result = runCycleEngine({
      profile: { ...baseProfile, baseline_cycle_len: 30, baseline_period_len: 6, luteal_len: 14 },
      logs,
      existing_cycles: [],
    });

    expect(result.cycles).toHaveLength(1);
    expect(result.prediction.confidence_level).toBe('low');
    expect(result.prediction.predicted_cycle_len).toBe(30);
    expect(result.prediction.predicted_period_len).toBe(6);
    expect(result.prediction.next_period_start).toBe('2026-01-31');
    expect(result.prediction.next_period_end).toBe('2026-02-05');
    expect(result.prediction.ovulation_date).toBe('2026-01-17');
    expect(result.prediction.fertile_start).toBe('2026-01-12');
    expect(result.prediction.fertile_end).toBe('2026-01-18');
  });

  it('computes exponentially decaying WMA (0.8^i) giving higher weight to recent shifts', () => {
    // Cycle lengths: 26, 26, 26, 31, 32, 33 (recent cycles shifted longer!)
    // Unweighted simple average = 29.0; WMA(newestFirst=[33,32,31,26,26,26], 0.8) = 30.07 -> 30
    const starts = [
      '2025-07-01',
      '2025-07-27', // +26
      '2025-08-22', // +26
      '2025-09-17', // +26
      '2025-10-18', // +31
      '2025-11-19', // +32
      '2025-12-22', // +33
    ];
    const logs = starts.flatMap((d) => makePeriodLogs(d, 5));

    const result = runCycleEngine({
      profile: baseProfile,
      logs,
      existing_cycles: [],
    });

    const rawWma = weightedMovingAverage([33, 32, 31, 26, 26, 26], 0.8);
    expect(rawWma).toBeGreaterThan(30); // strictly exceeds unweighted average (29.0)
    expect(Math.round(rawWma)).toBe(30);
    expect(result.prediction.predicted_cycle_len).toBe(30);
    expect(result.prediction.next_period_start).toBe(addDays('2025-12-22', 30));
    expect(result.prediction.confidence_level).toBe('medium'); // sigma ~ 3.05
  });

  it('flags physiological (<21 or >45) and IQR outliers without deleting them from history', () => {
    // Regular 28-day user with one extreme 52-day stress cycle and one 19-day cycle (wait >=18)
    const starts = [
      '2025-04-01',
      '2025-04-29', // 28
      '2025-05-27', // 28
      '2025-07-18', // 52 -> outlier (>45)
      '2025-08-15', // 28
      '2025-09-13', // 29 (normal variation — must NOT be falsely flagged despite tiny IQR!)
      '2025-10-11', // 28
    ];
    const logs = starts.flatMap((d) => makePeriodLogs(d, 5));
    const result = runCycleEngine({
      profile: baseProfile,
      logs,
      existing_cycles: [],
    });

    // All 7 cycles retained in history
    expect(result.cycles).toHaveLength(7);
    expect(result.cycles[2]?.cycle_length).toBe(52);
    expect(result.cycles[2]?.is_outlier).toBe(true);
    // The 29-day cycle should NOT be flagged as an outlier
    expect(result.cycles[4]?.cycle_length).toBe(29);
    expect(result.cycles[4]?.is_outlier).toBe(false);
    // Forecast remains tightly anchored at 28 days with high confidence
    expect(result.prediction.predicted_cycle_len).toBe(28);
    expect(result.prediction.confidence_level).toBe('high');
  });

  it('dynamically calibrates luteal length from LH peaks and sustained BBT rises (>= 0.2C)', () => {
    // Cycle 1: Jan 1 -> Jan 29 (28 days), LH peak on Jan 16 => ovulation Jan 17 => luteal = 12 days
    // Cycle 2: Jan 29 -> Feb 26 (28 days), BBT follicular ~36.30, sustained rise >= 36.55 starting Feb 15
    //          => ovulation Feb 14 => luteal = 12 days
    // Cycle 3: Feb 26 (active)
    const logs: EngineLogInput[] = [
      ...makePeriodLogs('2026-01-01', 5),
      { log_date: '2026-01-15', flow_level: 'none', bbt_c: null, lh_result: 'negative' },
      { log_date: '2026-01-16', flow_level: 'none', bbt_c: null, lh_result: 'peak' },
      ...makePeriodLogs('2026-01-29', 5),
      // Follicular baseline temps
      { log_date: '2026-02-09', flow_level: 'none', bbt_c: 36.3, lh_result: null },
      { log_date: '2026-02-10', flow_level: 'none', bbt_c: 36.28, lh_result: null },
      { log_date: '2026-02-11', flow_level: 'none', bbt_c: 36.32, lh_result: null },
      { log_date: '2026-02-12', flow_level: 'none', bbt_c: 36.31, lh_result: null },
      { log_date: '2026-02-13', flow_level: 'none', bbt_c: 36.29, lh_result: null },
      { log_date: '2026-02-14', flow_level: 'none', bbt_c: 36.3, lh_result: null },
      // Sustained thermal shift (+0.28C) on Feb 15, 16, 17
      { log_date: '2026-02-15', flow_level: 'none', bbt_c: 36.58, lh_result: null },
      { log_date: '2026-02-16', flow_level: 'none', bbt_c: 36.62, lh_result: null },
      { log_date: '2026-02-17', flow_level: 'none', bbt_c: 36.6, lh_result: null },
      ...makePeriodLogs('2026-02-26', 5),
    ];

    const result = runCycleEngine({
      profile: { ...baseProfile, luteal_len: 14 },
      logs,
      existing_cycles: [],
    });

    expect(result.cycles[0]?.detected_ovulation_date).toBe('2026-01-17');
    expect(result.cycles[0]?.detected_luteal_length).toBe(12);
    expect(result.cycles[1]?.detected_ovulation_date).toBe('2026-02-14');
    expect(result.cycles[1]?.detected_luteal_length).toBe(12);
    expect(result.prediction.effective_luteal_len).toBe(12);
    expect(result.prediction.next_period_start).toBe('2026-03-26');
    expect(result.prediction.ovulation_date).toBe('2026-03-14'); // Mar 26 - 12
    expect(result.prediction.fertile_start).toBe('2026-03-09');
    expect(result.prediction.fertile_end).toBe('2026-03-15');
  });

  it('pauses predictions cleanly in pregnant and postpartum modes, and caps confidence in perimenopause', () => {
    const starts = ['2025-09-01', '2025-09-29', '2025-10-27', '2025-11-24', '2025-12-22'];
    const logs = starts.flatMap((d) => makePeriodLogs(d, 5));

    const pregnantRes = runCycleEngine({
      profile: { ...baseProfile, mode: 'pregnant' },
      logs,
      existing_cycles: [],
    });
    expect(pregnantRes.prediction.is_paused).toBe(true);
    expect(pregnantRes.prediction.pause_reason).toBe('pregnant');
    expect(pregnantRes.prediction.next_period_start).toBeNull();

    const periRes = runCycleEngine({
      profile: { ...baseProfile, mode: 'perimenopause' },
      logs,
      existing_cycles: [],
    });
    expect(periRes.prediction.is_paused).toBe(false);
    expect(periRes.prediction.confidence_level).toBe('medium'); // capped from high
  });

  it('reports late state cleanly without auto-logging a fake period', () => {
    const logs = makePeriodLogs('2026-01-01', 5);
    const result = runCycleEngine({
      profile: baseProfile,
      logs,
      existing_cycles: [],
    });

    // Predicted next period: 2026-01-29. Checking dashboard on 2026-02-02 -> Late by 4 days
    const dash = computeDashboardState({
      date: '2026-02-02',
      profile: baseProfile,
      latestCycle: result.cycles[0] ?? null,
      prediction: result.prediction,
    });

    expect(dash.is_late).toBe(true);
    expect(dash.late_by_days).toBe(4);
    expect(dash.days_until_next_period).toBe(-4);
    expect(dash.cycle_day).toBe(33);
    expect(dash.current_phase).toBe('luteal');
    expect(dash.medical_disclaimer).toContain('not be used as medical contraception');
  });

  it('executes 50 cycles (1,400 days of data) well under 20ms for high performance', () => {
    const logs: EngineLogInput[] = [];
    let current = '2022-01-01';
    for (let c = 0; c < 50; c++) {
      logs.push(...makePeriodLogs(current, 5));
      logs.push({
        log_date: addDays(current, 13),
        flow_level: 'none',
        bbt_c: 36.3,
        lh_result: 'peak',
      });
      current = addDays(current, 27 + (c % 3));
    }

    const start = performance.now();
    const result = runCycleEngine({
      profile: baseProfile,
      logs,
      existing_cycles: [],
    });
    const elapsedMs = performance.now() - start;

    expect(result.cycles).toHaveLength(50);
    expect(result.prediction.confidence_level).toBe('high');
    expect(elapsedMs).toBeLessThan(20);
  });
});
