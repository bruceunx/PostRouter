import type { DateRangeValue } from '@/src/components/DateRangePicker';

export type TimeframeValue = '7d' | '30d' | 'month' | 'all' | 'custom';

export const DAY_MS = 24 * 60 * 60 * 1000;

export function getDateKeyInTz(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // fallback to UTC
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function getYearMonthInTz(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // fallback to UTC
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getDefaultCustomRange(timeZone: string, days = 30): DateRangeValue {
  const now = new Date();
  const start = new Date(now.getTime() - (days - 1) * DAY_MS);
  return {
    start: getDateKeyInTz(start, timeZone),
    end: getDateKeyInTz(now, timeZone),
  };
}

export function isInTimeframe(
  iso: string | null | undefined,
  timeframe: TimeframeValue,
  nowMs: number,
  currentYearMonth: string,
  timeZone: string,
  allowFutureWindow: boolean,
  customRange: DateRangeValue
): boolean {
  if (timeframe === 'all') return true;
  if (!iso) return false;
  const parsed = new Date(iso);
  const ts = parsed.getTime();
  if (!Number.isFinite(ts)) return false;
  if (timeframe === 'custom') {
    const key = getDateKeyInTz(parsed, timeZone);
    return key >= customRange.start && key <= customRange.end;
  }
  if (timeframe === 'month') {
    return getYearMonthInTz(parsed, timeZone) === currentYearMonth;
  }
  const spanDays = timeframe === '7d' ? 7 : 30;
  const startMs = nowMs - spanDays * DAY_MS;
  const endMs = allowFutureWindow ? nowMs + spanDays * DAY_MS : nowMs + DAY_MS;
  return ts >= startMs && ts <= endMs;
}
