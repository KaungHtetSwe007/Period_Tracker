import type { Language } from '../i18n';

const MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTHS_LONG_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_MY = [
  'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
  'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
];

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_MY = ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ'];

function parseParts(isoDate: string): [number, number, number] | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return parts as [number, number, number];
}

/**
 * Formats YYYY-MM-DD into a human-friendly short date (e.g. "Dec 31" or "ဒီဇင်ဘာ 31").
 */
export function formatShortDate(isoDate: string | null | undefined, lang: Language): string {
  if (!isoDate) return '--';
  const parts = parseParts(isoDate);
  if (!parts) return isoDate;
  const [, month, day] = parts;
  const mIdx = Math.max(0, Math.min(11, month - 1));
  return lang === 'my' ? `${MONTHS_MY[mIdx]} ${day}` : `${MONTHS_EN[mIdx]} ${day}`;
}

/**
 * Formats YYYY-MM-DD with weekday (e.g. "Thu, Dec 31" or "ဒီဇင်ဘာ 31 · ကြာသပတေး").
 */
export function formatFullDate(isoDate: string, lang: Language): string {
  const parts = parseParts(isoDate);
  if (!parts) return isoDate;
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  const wd = dt.getDay();
  if (lang === 'my') {
    return `${MONTHS_MY[m - 1]} ${d} · ${WEEKDAYS_MY[wd]}`;
  }
  return `${WEEKDAYS_EN[wd]}, ${MONTHS_EN[m - 1]} ${d}`;
}

/**
 * Formats month heading (e.g. "December 2026" or "ဒီဇင်ဘာ 2026").
 */
export function formatMonthHeading(year: number, month0: number, lang: Language): string {
  const idx = Math.max(0, Math.min(11, month0));
  return lang === 'my' ? `${MONTHS_MY[idx]} ${year}` : `${MONTHS_LONG_EN[idx]} ${year}`;
}

/**
 * Formats two YYYY-MM-DD dates into a compact friendly range.
 */
export function formatDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
  lang: Language,
): string {
  if (!start || !end) return '--';
  return `${formatShortDate(start, lang)} - ${formatShortDate(end, lang)}`;
}

/**
 * Offsets a YYYY-MM-DD calendar string by +/- days without timezone drift.
 */
export function addCalendarDays(isoDate: string, deltaDays: number): string {
  const parts = parseParts(isoDate);
  if (!parts) return isoDate;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Formats 0..23 hour cleanly (e.g. "9:00 AM" / "21:00").
 */
export function formatHour(hour: number): string {
  const h = Math.max(0, Math.min(23, hour));
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix}`;
}
