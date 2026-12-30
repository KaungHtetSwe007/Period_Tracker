import type { EngineLogInput } from '../types/domain.js';
import { dayNumberToIsoDate, parseIsoDateToDayNumber } from './date-math.js';

export interface BiomarkerCalibration {
  detectedOvulationDate: string | null;
  detectedLutealLength: number | null;
}

interface ParsedBiomarkerLog {
  day: number;
  bbtC: number | null;
  lhResult: EngineLogInput['lh_result'];
}

const MIN_LUTEAL_DAYS = 8;
const MAX_LUTEAL_DAYS = 20;
const BBT_RISE_THRESHOLD_C = 0.2;
const BBT_MIN_BASELINE_READINGS = 3;
const BBT_BASELINE_WINDOW = 6;
const BBT_SUSTAINED_DAYS = 3;
const MAX_BBT_CONSECUTIVE_GAP = 2; // allow up to 1 missed morning reading inside the 3-day sustained rise

function computeMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

/**
 * Prepares biomarker logs sorted ascending by day number so all cycles can be
 * calibrated in O(N) total scan time without re-parsing dates.
 */
export function prepareBiomarkerLogs(logs: readonly EngineLogInput[]): ParsedBiomarkerLog[] {
  const result: ParsedBiomarkerLog[] = [];
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i]!;
    if (log.bbt_c !== null || log.lh_result !== null) {
      result.push({
        day: parseIsoDateToDayNumber(log.log_date),
        bbtC: log.bbt_c !== null ? Number(log.bbt_c) : null,
        lhResult: log.lh_result,
      });
    }
  }
  result.sort((a, b) => a.day - b.day);
  return result;
}

/**
 * Detects ovulation and calibrates luteal length within a single cycle using:
 * 1. Positive / Peak LH surge (ovulation ~24h after LH peak -> peakDay + 1)
 * 2. Sustained BBT thermal shift (>= 0.2°C above preceding follicular baseline for 3 readings)
 */
export function detectCycleOvulation(
  cycleStartDay: number,
  periodEndDay: number,
  nextCycleStartDay: number | null,
  sortedBiomarkers: readonly ParsedBiomarkerLog[],
): BiomarkerCalibration {
  // Ignore biomarker readings during the first 4 days of the cycle (menstrual noise)
  const earliestSearchDay = Math.max(cycleStartDay + 4, periodEndDay);
  // If completed cycle, search up to nextCycleStartDay - 5 (minimum plausible luteal tail)
  const latestSearchDay =
    nextCycleStartDay !== null ? nextCycleStartDay - 1 : Number.MAX_SAFE_INTEGER;

  // Binary search or linear slice for logs inside [earliestSearchDay, latestSearchDay]
  const cycleBiomarkers: ParsedBiomarkerLog[] = [];
  for (let i = 0; i < sortedBiomarkers.length; i++) {
    const entry = sortedBiomarkers[i]!;
    if (entry.day < earliestSearchDay) continue;
    if (entry.day > latestSearchDay) break;
    cycleBiomarkers.push(entry);
  }

  if (cycleBiomarkers.length === 0) {
    return { detectedOvulationDate: null, detectedLutealLength: null };
  }

  // 1. Check LH surge (prefer 'peak', fallback to 'positive')
  let lhPeakDay: number | null = null;
  let lhPositiveDay: number | null = null;
  for (let i = 0; i < cycleBiomarkers.length; i++) {
    const entry = cycleBiomarkers[i]!;
    if (entry.lhResult === 'peak' && lhPeakDay === null) {
      lhPeakDay = entry.day;
    } else if (entry.lhResult === 'positive' && lhPositiveDay === null) {
      lhPositiveDay = entry.day;
    }
  }
  const lhOvulationDay =
    lhPeakDay !== null ? lhPeakDay + 1 : lhPositiveDay !== null ? lhPositiveDay + 1 : null;

  // 2. Check sustained BBT rise (>= 0.2°C above baseline median for 3 sustained readings)
  const bbtReadings = cycleBiomarkers.filter(
    (entry): entry is ParsedBiomarkerLog & { bbtC: number } => entry.bbtC !== null,
  );

  let bbtOvulationDay: number | null = null;
  if (bbtReadings.length >= BBT_MIN_BASELINE_READINGS + BBT_SUSTAINED_DAYS) {
    for (let i = BBT_MIN_BASELINE_READINGS; i <= bbtReadings.length - BBT_SUSTAINED_DAYS; i++) {
      const baselineStart = Math.max(0, i - BBT_BASELINE_WINDOW);
      const baselineSlice = bbtReadings.slice(baselineStart, i).map((r) => r.bbtC);
      const baselineRef = computeMedian(baselineSlice);
      const shiftThreshold = baselineRef + BBT_RISE_THRESHOLD_C;

      const r0 = bbtReadings[i]!;
      const r1 = bbtReadings[i + 1]!;
      const r2 = bbtReadings[i + 2]!;

      const isSustained =
        r0.bbtC >= shiftThreshold - 1e-6 &&
        r1.bbtC >= shiftThreshold - 1e-6 &&
        r2.bbtC >= shiftThreshold - 1e-6 &&
        r1.day - r0.day <= MAX_BBT_CONSECUTIVE_GAP &&
        r2.day - r1.day <= MAX_BBT_CONSECUTIVE_GAP;

      if (isSustained) {
        // Thermal shift starts the day after ovulation
        bbtOvulationDay = r0.day - 1;
        break;
      }
    }
  }

  // Prefer LH peak when present; otherwise use sustained BBT thermal shift
  const ovulationDay = lhOvulationDay ?? bbtOvulationDay;
  if (ovulationDay === null) {
    return { detectedOvulationDate: null, detectedLutealLength: null };
  }

  // Validate ovulation falls before next cycle start
  if (nextCycleStartDay !== null && ovulationDay >= nextCycleStartDay) {
    return { detectedOvulationDate: null, detectedLutealLength: null };
  }

  let detectedLutealLength: number | null = null;
  if (nextCycleStartDay !== null) {
    const rawLuteal = nextCycleStartDay - ovulationDay;
    if (rawLuteal >= MIN_LUTEAL_DAYS && rawLuteal <= MAX_LUTEAL_DAYS) {
      detectedLutealLength = rawLuteal;
    }
  }

  return {
    detectedOvulationDate: dayNumberToIsoDate(ovulationDay),
    detectedLutealLength,
  };
}
