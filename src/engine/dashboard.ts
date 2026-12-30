import {
  MEDICAL_DISCLAIMER,
  type CyclePhase,
  type CycleRow,
  type DashboardState,
  type DerivedCycle,
  type DerivedPrediction,
  type FlowLevel,
  type ProfileRow,
} from '../types/domain.js';
import { diffDays } from './date-math.js';
import { MENSTRUAL_FLOW_LEVELS } from './stitcher.js';

export interface DashboardInput {
  date: string; // User's local calendar date YYYY-MM-DD
  profile: ProfileRow;
  latestCycle: (DerivedCycle & { id?: string }) | CycleRow | null;
  prediction: (DerivedPrediction & { updated_at?: string }) | null;
  todayFlowLevel?: FlowLevel | null;
}

/**
 * Computes the home-screen state (`cycle_day`, `current_phase`, `days_until_next_period`,
 * `is_late`, `late_by_days`, `in_fertile_window`) without ever auto-logging a fake period.
 */
export function computeDashboardState(input: DashboardInput): DashboardState {
  const { date, profile, latestCycle, todayFlowLevel } = input;

  const prediction: DerivedPrediction & { updated_at?: string } = input.prediction ?? {
    next_period_start: null,
    next_period_end: null,
    ovulation_date: null,
    fertile_start: null,
    fertile_end: null,
    predicted_cycle_len: profile.baseline_cycle_len,
    predicted_period_len: profile.baseline_period_len,
    effective_luteal_len: profile.luteal_len,
    confidence_level: 'low',
    cycle_std_dev: null,
    is_paused: profile.mode === 'pregnant' || profile.mode === 'postpartum',
    pause_reason:
      profile.mode === 'pregnant' || profile.mode === 'postpartum' ? profile.mode : null,
  };

  const activeCycleSummary = latestCycle
    ? {
        ...(latestCycle.id ? { id: latestCycle.id } : {}),
        start_date: latestCycle.start_date,
        period_end_date: latestCycle.period_end_date,
        period_length: latestCycle.period_length,
        intermenstrual_bleeding_dates: latestCycle.intermenstrual_bleeding_dates,
      }
    : null;

  if (prediction.is_paused) {
    return {
      date,
      mode: profile.mode,
      cycle_day: null,
      current_phase: 'paused',
      days_until_next_period: null,
      is_late: false,
      late_by_days: 0,
      in_fertile_window: false,
      active_cycle: activeCycleSummary,
      predictions: prediction,
      medical_disclaimer: MEDICAL_DISCLAIMER,
    };
  }

  if (!latestCycle || !prediction.next_period_start) {
    return {
      date,
      mode: profile.mode,
      cycle_day: null,
      current_phase: 'uninitialized',
      days_until_next_period: null,
      is_late: false,
      late_by_days: 0,
      in_fertile_window: false,
      active_cycle: activeCycleSummary,
      predictions: prediction,
      medical_disclaimer: MEDICAL_DISCLAIMER,
    };
  }

  const rawCycleDay = diffDays(date, latestCycle.start_date) + 1;
  const cycleDay = rawCycleDay >= 1 ? rawCycleDay : null;

  const daysUntilNextPeriod = diffDays(prediction.next_period_start, date);
  const isLate = daysUntilNextPeriod < 0;
  const lateByDays = isLate ? Math.abs(daysUntilNextPeriod) : 0;

  const inFertileWindow =
    prediction.fertile_start !== null &&
    prediction.fertile_end !== null &&
    date >= prediction.fertile_start &&
    date <= prediction.fertile_end;

  const isMenstrualByDate =
    date >= latestCycle.start_date && date <= latestCycle.period_end_date;
  const isMenstrualByTodayLog =
    todayFlowLevel !== undefined &&
    todayFlowLevel !== null &&
    MENSTRUAL_FLOW_LEVELS.has(todayFlowLevel);

  let currentPhase: CyclePhase;
  if (isMenstrualByDate || isMenstrualByTodayLog) {
    currentPhase = 'menstrual';
  } else if (inFertileWindow) {
    currentPhase = 'ovulatory';
  } else if (prediction.fertile_start !== null && date < prediction.fertile_start) {
    currentPhase = 'follicular';
  } else {
    currentPhase = 'luteal';
  }

  return {
    date,
    mode: profile.mode,
    cycle_day: cycleDay,
    current_phase: currentPhase,
    days_until_next_period: daysUntilNextPeriod,
    is_late: isLate,
    late_by_days: lateByDays,
    in_fertile_window: inFertileWindow,
    active_cycle: activeCycleSummary,
    predictions: prediction,
    medical_disclaimer: MEDICAL_DISCLAIMER,
  };
}
