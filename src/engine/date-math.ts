const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Parses a strict timezone-naive calendar date (`YYYY-MM-DD`) into an integer
 * day number since Unix epoch (1970-01-01 = 0).
 * Pure UTC calendar arithmetic completely avoids DST and local timezone drift.
 */
export function parseIsoDateToDayNumber(dateStr: string): number {
  const match = ISO_DATE_RE.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid ISO calendar date: "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Invalid calendar date components in "${dateStr}".`);
  }

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);

  // Guard against calendar rollover (e.g., 2026-02-30 -> 2026-03-02)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date: "${dateStr}".`);
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

/**
 * Converts an integer epoch day number back into a `YYYY-MM-DD` string.
 */
export function dayNumberToIsoDate(dayNum: number): string {
  const date = new Date(dayNum * MS_PER_DAY);
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(dateStr: string): boolean {
  try {
    parseIsoDateToDayNumber(dateStr);
    return true;
  } catch {
    return false;
  }
}

export function addDays(dateStr: string, offsetDays: number): string {
  return dayNumberToIsoDate(parseIsoDateToDayNumber(dateStr) + offsetDays);
}

export function diffDays(laterDateStr: string, earlierDateStr: string): number {
  return parseIsoDateToDayNumber(laterDateStr) - parseIsoDateToDayNumber(earlierDateStr);
}

/**
 * Formats an instant into the user's local calendar `YYYY-MM-DD` in the given IANA timezone.
 */
export function getLocalDateInTimezone(timezone: string, now: Date = new Date()): string {
  const formatWithTz = (tz: string): string => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  };

  try {
    const formatted = formatWithTz(timezone || 'UTC');
    if (ISO_DATE_RE.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback to UTC on unrecognized timezone identifiers
  }

  return formatWithTz('UTC');
}
