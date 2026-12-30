import type { EngineLogInput, ExistingCycleRef, FlowLevel } from '../types/domain.js';
import { dayNumberToIsoDate, parseIsoDateToDayNumber } from './date-math.js';

export const MENSTRUAL_FLOW_LEVELS: ReadonlySet<FlowLevel> = new Set([
  'light',
  'medium',
  'heavy',
]);

export interface StitcherConfig {
  /** Max consecutive dry/spotting days tolerated inside the same menstrual period. Default: 2. */
  maxDryGapDays: number;
  /** Minimum days from current cycle Day 1 before a new flow cluster starts a new cycle (15–21). Default: 18. */
  minCycleThresholdDays: number;
}

export const DEFAULT_STITCHER_CONFIG: StitcherConfig = {
  maxDryGapDays: 2,
  minCycleThresholdDays: 18,
};

export interface StitchedCycleInternal {
  startDay: number;
  periodEndDay: number;
  startDate: string;
  periodEndDate: string;
  cycleLength: number | null;
  periodLength: number;
  isExcluded: boolean;
  intermenstrualBleedingDates: string[];
}

interface FlowCluster {
  startDay: number;
  endDay: number;
  days: number[];
}

/**
 * Step A: Deterministically stitches raw daily logs into discrete menstrual cycles.
 *
 * Rules:
 * 1. Only flow_level in ('light', 'medium', 'heavy') counts as menstrual flow;
 *    'spotting' and 'none' never start or extend a cycle.
 * 2. Consecutive flow days separated by <= maxDryGapDays (default 2) dry/spotting days
 *    merge into the same bleeding cluster (i.e. day - prevDay <= maxDryGapDays + 1).
 * 3. A subsequent cluster starts a new cycle only when it starts at least
 *    minCycleThresholdDays (default 18, in 15..21) after the current cycle's start_date.
 *    Earlier bleeding is flagged in intermenstrual_bleeding_dates instead of resetting Day 1.
 * 4. Preserves manual `is_excluded` flags from previously stored cycles.
 */
export function stitchCycles(
  logs: readonly EngineLogInput[],
  existingCycles: readonly ExistingCycleRef[] = [],
  config: Partial<StitcherConfig> = {},
): StitchedCycleInternal[] {
  const maxDryGapDays = config.maxDryGapDays ?? DEFAULT_STITCHER_CONFIG.maxDryGapDays;
  const minCycleThresholdDays =
    config.minCycleThresholdDays ?? DEFAULT_STITCHER_CONFIG.minCycleThresholdDays;

  // Deduplicate and collect menstrual flow days in ascending chronological order
  const flowDaySet = new Set<number>();
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    if (log && MENSTRUAL_FLOW_LEVELS.has(log.flow_level)) {
      flowDaySet.add(parseIsoDateToDayNumber(log.log_date));
    }
  }

  if (flowDaySet.size === 0) {
    return [];
  }

  const sortedFlowDays = Array.from(flowDaySet).sort((a, b) => a - b);

  // Rule 2: Merge flow days separated by <= maxDryGapDays dry days into clusters
  const maxDayDiff = maxDryGapDays + 1;
  const clusters: FlowCluster[] = [];

  for (let i = 0; i < sortedFlowDays.length; i++) {
    const day = sortedFlowDays[i]!;
    const lastCluster = clusters[clusters.length - 1];

    if (!lastCluster || day - lastCluster.endDay > maxDayDiff) {
      clusters.push({
        startDay: day,
        endDay: day,
        days: [day],
      });
    } else {
      lastCluster.endDay = day;
      lastCluster.days.push(day);
    }
  }

  // Rule 3: Stitch clusters into cycles respecting minCycleThresholdDays
  const cycles: StitchedCycleInternal[] = [];

  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i]!;
    const currentCycle = cycles[cycles.length - 1];

    if (!currentCycle) {
      cycles.push({
        startDay: cluster.startDay,
        periodEndDay: cluster.endDay,
        startDate: dayNumberToIsoDate(cluster.startDay),
        periodEndDate: dayNumberToIsoDate(cluster.endDay),
        cycleLength: null,
        periodLength: cluster.endDay - cluster.startDay + 1,
        isExcluded: false,
        intermenstrualBleedingDates: [],
      });
      continue;
    }

    const daysSinceCycleStart = cluster.startDay - currentCycle.startDay;

    if (daysSinceCycleStart >= minCycleThresholdDays) {
      // Complete previous cycle and open a new cycle
      currentCycle.cycleLength = daysSinceCycleStart;
      cycles.push({
        startDay: cluster.startDay,
        periodEndDay: cluster.endDay,
        startDate: dayNumberToIsoDate(cluster.startDay),
        periodEndDate: dayNumberToIsoDate(cluster.endDay),
        cycleLength: null,
        periodLength: cluster.endDay - cluster.startDay + 1,
        isExcluded: false,
        intermenstrualBleedingDates: [],
      });
    } else {
      // Earlier bleeding (< minCycleThresholdDays) does NOT reset Day 1
      for (let d = 0; d < cluster.days.length; d++) {
        currentCycle.intermenstrualBleedingDates.push(dayNumberToIsoDate(cluster.days[d]!));
      }
    }
  }

  // Rule 4: Carry over manual `is_excluded` flags from existing cycles
  // Match exact start_date first, then fuzzy match within +/- 2 days if user edited Day 1
  if (existingCycles.length > 0) {
    const excludedExisting = existingCycles
      .filter((c) => c.is_excluded)
      .map((c) => ({
        startDay: parseIsoDateToDayNumber(c.start_date),
        matched: false,
      }));

    if (excludedExisting.length > 0) {
      // Exact match pass
      for (const cycle of cycles) {
        const exact = excludedExisting.find((e) => !e.matched && e.startDay === cycle.startDay);
        if (exact) {
          cycle.isExcluded = true;
          exact.matched = true;
        }
      }

      // Fuzzy +/- 2 day pass for shifted Day 1 edits
      for (const cycle of cycles) {
        if (cycle.isExcluded) continue;
        const fuzzy = excludedExisting.find(
          (e) => !e.matched && Math.abs(e.startDay - cycle.startDay) <= 2,
        );
        if (fuzzy) {
          cycle.isExcluded = true;
          fuzzy.matched = true;
        }
      }
    }
  }

  return cycles;
}
