import type {
  DerivedCycle,
  DerivedPrediction,
  EngineSnapshot,
} from '../types/domain.js';
import { runAdaptivePrediction, type PredictorConfig } from './predictor.js';
import { stitchCycles, type StitcherConfig } from './stitcher.js';

export interface CycleEngineOptions {
  stitcher?: Partial<StitcherConfig>;
  predictor?: Partial<PredictorConfig>;
}

export interface CycleEngineResult {
  cycles: DerivedCycle[];
  prediction: DerivedPrediction;
}

/**
 * Pure, deterministic end-to-end Cycle & Prediction Engine.
 * Transforms event-sourced daily logs + user profile into derived cycles and adaptive WMA forecasts.
 */
export function runCycleEngine(
  snapshot: EngineSnapshot,
  options: CycleEngineOptions = {},
): CycleEngineResult {
  const stitched = stitchCycles(snapshot.logs, snapshot.existing_cycles, options.stitcher);
  return runAdaptivePrediction(stitched, snapshot.logs, snapshot.profile, options.predictor);
}

export { computeDashboardState } from './dashboard.js';
export {
  addDays,
  dayNumberToIsoDate,
  diffDays,
  getLocalDateInTimezone,
  isValidIsoDate,
  parseIsoDateToDayNumber,
} from './date-math.js';
export {
  DEFAULT_PREDICTOR_CONFIG,
  quantile,
  runAdaptivePrediction,
  standardDeviation,
  weightedMovingAverage,
} from './predictor.js';
export { DEFAULT_STITCHER_CONFIG, MENSTRUAL_FLOW_LEVELS, stitchCycles } from './stitcher.js';
