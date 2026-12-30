import type {
  ConfidenceLevel,
  DerivedCycle,
  DerivedPrediction,
  EngineLogInput,
  ProfileRow,
} from '../types/domain.js';
import { detectCycleOvulation, prepareBiomarkerLogs } from './biomarkers.js';
import { addDays } from './date-math.js';
import type { StitchedCycleInternal } from './stitcher.js';

export interface PredictorConfig {
  /** Exponential decay weight factor (w_i = decay^i). Default: 0.8. */
  wmaDecay: number;
  /** Minimum physiologically valid cycle length (days). Default: 21. */
  minValidCycleDays: number;
  /** Maximum physiologically valid cycle length (days). Default: 45. */
  maxValidCycleDays: number;
  /** Maximum recent completed cycles considered for outlier analysis & WMA. Default: 12. */
  maxHistoryCycles: number;
  /** Recent valid cycles used to calculate standard deviation & confidence. Default: 6. */
  confidenceWindowCycles: number;
}

export const DEFAULT_PREDICTOR_CONFIG: PredictorConfig = {
  wmaDecay: 0.8,
  minValidCycleDays: 21,
  maxValidCycleDays: 45,
  maxHistoryCycles: 12,
  confidenceWindowCycles: 6,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Linear interpolation quantile (type 7 / R & NumPy default).
 */
export function quantile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0]!;

  const index = (sortedAsc.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  return sortedAsc[lower]! * (1 - weight) + sortedAsc[upper]! * weight;
}

/**
 * Exponentially decaying Weighted Moving Average (WMA).
 * Input `newestFirst` must have index 0 = most recent observation.
 * Formula: sum(decay^i * L_i) / sum(decay^i)
 */
export function weightedMovingAverage(newestFirst: readonly number[], decay = 0.8): number {
  let weightedSum = 0;
  let weightTotal = 0;
  let weight = 1; // decay^0

  for (let i = 0; i < newestFirst.length; i++) {
    weightedSum += weight * newestFirst[i]!;
    weightTotal += weight;
    weight *= decay;
  }

  return weightTotal > 0 ? weightedSum / weightTotal : 0;
}

/**
 * Population standard deviation of a numeric series.
 */
export function standardDeviation(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]!;
  const mean = sum / values.length;

  let sqDiffSum = 0;
  for (let i = 0; i < values.length; i++) {
    const diff = values[i]! - mean;
    sqDiffSum += diff * diff;
  }
  return Math.sqrt(sqDiffSum / values.length);
}

/**
 * Step B: Flags outliers on stitched cycles, calibrates ovulation/luteal length from
 * biomarkers, and computes the adaptive WMA forecast.
 */
export function runAdaptivePrediction(
  stitchedCycles: readonly StitchedCycleInternal[],
  logs: readonly EngineLogInput[],
  profile: ProfileRow,
  config: Partial<PredictorConfig> = {},
): { cycles: DerivedCycle[]; prediction: DerivedPrediction } {
  const cfg: PredictorConfig = { ...DEFAULT_PREDICTOR_CONFIG, ...config };
  const sortedBiomarkers = prepareBiomarkerLogs(logs);

  // 1. Calibrate ovulation & luteal length per cycle
  const derivedCycles: DerivedCycle[] = stitchedCycles.map((cycle, idx) => {
    const nextCycle = stitchedCycles[idx + 1];
    const calibration = detectCycleOvulation(
      cycle.startDay,
      cycle.periodEndDay,
      nextCycle ? nextCycle.startDay : null,
      sortedBiomarkers,
    );

    return {
      start_date: cycle.startDate,
      period_end_date: cycle.periodEndDate,
      cycle_length: cycle.cycleLength,
      period_length: cycle.periodLength,
      is_outlier: false,
      is_excluded: cycle.isExcluded,
      intermenstrual_bleeding_dates: cycle.intermenstrualBleedingDates,
      detected_ovulation_date: calibration.detectedOvulationDate,
      detected_luteal_length: calibration.detectedLutealLength,
    };
  });

  // 2. Outlier filtering on completed, non-excluded cycles (last 6-12 cycles)
  const completedNonExcluded = derivedCycles.filter(
    (c) => c.cycle_length !== null && !c.is_excluded,
  );
  const recentForIqr = completedNonExcluded.slice(-cfg.maxHistoryCycles);

  // Compute IQR fence from physiologically plausible completed cycles
  const plausibleLengths = recentForIqr
    .map((c) => c.cycle_length!)
    .filter((len) => len >= cfg.minValidCycleDays && len <= cfg.maxValidCycleDays)
    .sort((a, b) => a - b);

  let lowerFence = cfg.minValidCycleDays;
  let upperFence = cfg.maxValidCycleDays;

  if (plausibleLengths.length >= 4) {
    const q1 = quantile(plausibleLengths, 0.25);
    const median = quantile(plausibleLengths, 0.5);
    const q3 = quantile(plausibleLengths, 0.75);
    const iqr = q3 - q1;

    // Guard against zero/tiny IQR falsely flagging normal +/-1-3 day biological variation;
    // widen tolerance slightly during perimenopause where higher variance is expected.
    const minHalfWidth = profile.mode === 'perimenopause' ? 5.0 : 3.0;
    const halfWidth = Math.max(1.5 * iqr, minHalfWidth);

    lowerFence = Math.max(cfg.minValidCycleDays, median - halfWidth);
    upperFence = Math.min(cfg.maxValidCycleDays, median + halfWidth);
  }

  for (const cycle of derivedCycles) {
    if (cycle.cycle_length === null) {
      cycle.is_outlier = false;
      continue;
    }

    const outOfAbsoluteBounds =
      cycle.cycle_length < cfg.minValidCycleDays || cycle.cycle_length > cfg.maxValidCycleDays;
    const outOfIqrFence =
      plausibleLengths.length >= 4 &&
      (cycle.cycle_length < lowerFence || cycle.cycle_length > upperFence);

    cycle.is_outlier = outOfAbsoluteBounds || outOfIqrFence;
  }

  // 3. Life-stage pause checks (pregnancy & postpartum pause forecasts cleanly)
  if (profile.mode === 'pregnant' || profile.mode === 'postpartum') {
    return {
      cycles: derivedCycles,
      prediction: {
        next_period_start: null,
        next_period_end: null,
        ovulation_date: null,
        fertile_start: null,
        fertile_end: null,
        predicted_cycle_len: null,
        predicted_period_len: null,
        effective_luteal_len: null,
        confidence_level: 'low',
        cycle_std_dev: null,
        is_paused: true,
        pause_reason: profile.mode,
      },
    };
  }

  // 4. Filter valid completed cycles (newest first) for adaptive WMA
  const validCompletedNewestFirst = derivedCycles
    .filter((c) => c.cycle_length !== null && !c.is_excluded && !c.is_outlier)
    .slice(-cfg.maxHistoryCycles)
    .reverse();

  let predictedCycleLen: number;
  let predictedPeriodLen: number;
  let cycleStdDev: number | null = null;
  let confidenceLevel: ConfidenceLevel = 'low';

  if (validCompletedNewestFirst.length === 0) {
    // Cold start: fall back to profile baselines with low confidence
    predictedCycleLen = profile.baseline_cycle_len;
    predictedPeriodLen = profile.baseline_period_len;
    confidenceLevel = 'low';
  } else {
    const cycleLengthsNewestFirst = validCompletedNewestFirst.map((c) => c.cycle_length!);
    const periodLengthsNewestFirst = validCompletedNewestFirst.map((c) => c.period_length);

    predictedCycleLen = clamp(
      Math.round(weightedMovingAverage(cycleLengthsNewestFirst, cfg.wmaDecay)),
      15,
      90,
    );
    predictedPeriodLen = clamp(
      Math.round(weightedMovingAverage(periodLengthsNewestFirst, cfg.wmaDecay)),
      1,
      15,
    );

    const stdWindow = cycleLengthsNewestFirst.slice(0, cfg.confidenceWindowCycles);
    const sigma = standardDeviation(stdWindow);
    cycleStdDev = roundTo(sigma, 2);

    if (stdWindow.length < 3) {
      confidenceLevel = 'low';
    } else if (sigma <= 2.0) {
      confidenceLevel = profile.mode === 'perimenopause' ? 'medium' : 'high';
    } else if (sigma <= 5.0) {
      confidenceLevel = 'medium';
    } else {
      confidenceLevel = 'low';
    }
  }

  // 5. Dynamic luteal phase calibration from LH peaks / sustained BBT rises
  const calibratedLutealsNewestFirst = derivedCycles
    .filter((c) => !c.is_excluded && c.detected_luteal_length !== null)
    .slice(-cfg.confidenceWindowCycles)
    .reverse()
    .map((c) => c.detected_luteal_length!);

  const effectiveLutealLen =
    calibratedLutealsNewestFirst.length > 0
      ? clamp(Math.round(weightedMovingAverage(calibratedLutealsNewestFirst, cfg.wmaDecay)), 8, 20)
      : profile.luteal_len;

  // 6. Anchor predictions to the latest cycle's Day 1
  const latestCycle = derivedCycles[derivedCycles.length - 1];
  if (!latestCycle) {
    return {
      cycles: derivedCycles,
      prediction: {
        next_period_start: null,
        next_period_end: null,
        ovulation_date: null,
        fertile_start: null,
        fertile_end: null,
        predicted_cycle_len: predictedCycleLen,
        predicted_period_len: predictedPeriodLen,
        effective_luteal_len: effectiveLutealLen,
        confidence_level: 'low',
        cycle_std_dev: null,
        is_paused: false,
        pause_reason: null,
      },
    };
  }

  const nextPeriodStart = addDays(latestCycle.start_date, predictedCycleLen);
  const nextPeriodEnd = addDays(nextPeriodStart, predictedPeriodLen - 1);
  const ovulationDate = addDays(nextPeriodStart, -effectiveLutealLen);
  const fertileStart = addDays(ovulationDate, -5);
  const fertileEnd = addDays(ovulationDate, 1);

  return {
    cycles: derivedCycles,
    prediction: {
      next_period_start: nextPeriodStart,
      next_period_end: nextPeriodEnd,
      ovulation_date: ovulationDate,
      fertile_start: fertileStart,
      fertile_end: fertileEnd,
      predicted_cycle_len: predictedCycleLen,
      predicted_period_len: predictedPeriodLen,
      effective_luteal_len: effectiveLutealLen,
      confidence_level: confidenceLevel,
      cycle_std_dev: cycleStdDev,
      is_paused: false,
      pause_reason: null,
    },
  };
}
