import type { TaskRepeatRule, WorkTask } from './schemas';

export interface ZonedDateTimeParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  weekday: number; // 0 (Sun) .. 6 (Sat)
  hour: number; // 0..23
  minute: number; // 0..59
}

const WEEKDAY_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_SHORT_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Display order Monday -> Sunday for weekday pickers and summaries */
export const MONDAY_FIRST_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

function resolveValidTimeZone(timeZone: string | undefined): string {
  const cleaned = timeZone?.trim() || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: cleaned });
    return cleaned;
  } catch {
    return 'UTC';
  }
}

export function getTzDateTimeParts(date: Date, timeZone: string): ZonedDateTimeParts {
  const tz = resolveValidTimeZone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);

    const getNum = (type: Intl.DateTimeFormatPartTypes, fallback: number) => {
      const val = Number(parts.find((p) => p.type === type)?.value);
      return Number.isFinite(val) ? val : fallback;
    };

    const wdRaw = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const wdIndex = WEEKDAY_SHORT_EN.findIndex((w) => wdRaw.startsWith(w));

    const year = getNum('year', date.getUTCFullYear());
    const month = getNum('month', date.getUTCMonth() + 1);
    const day = getNum('day', date.getUTCDate());
    const rawHour = getNum('hour', date.getUTCHours());
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = getNum('minute', date.getUTCMinutes());
    const weekday = wdIndex >= 0 ? wdIndex : new Date(Date.UTC(year, month - 1, day)).getUTCDay();

    return { year, month, day, weekday, hour, minute };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
    };
  }
}

export function zonedDateTimeToIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): string {
  const tz = resolveValidTimeZone(timeZone);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const p1 = getTzDateTimeParts(new Date(targetUtc), tz);
  const diff1 = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, 0, 0) - targetUtc;
  const pass1 = targetUtc - diff1;

  const p2 = getTzDateTimeParts(new Date(pass1), tz);
  const diff2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, 0, 0) - targetUtc;
  return new Date(pass1 - diff2).toISOString();
}

export function isoToZonedInputValue(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const p = getTzDateTimeParts(date, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function zonedInputValueToIso(localValue: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localValue.trim());
  if (!match) {
    if (!localValue.trim()) return null;
    const parsed = new Date(localValue);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  return zonedDateTimeToIso(year, month, day, hour, minute, timeZone);
}

function clampInt(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function normalizeTaskRepeatRule(rule: TaskRepeatRule | undefined): TaskRepeatRule | undefined {
  if (!rule || rule.frequency === 'none') return undefined;
  if (rule.frequency === 'weekly') {
    const uniqueDays = Array.from(
      new Set((rule.weekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => MONDAY_FIRST_WEEKDAYS.indexOf(a as 0) - MONDAY_FIRST_WEEKDAYS.indexOf(b as 0));
    return {
      frequency: 'weekly',
      weekdays: uniqueDays,
    };
  }
  if (rule.frequency === 'monthly') {
    return {
      frequency: 'monthly',
      monthDay: clampInt(rule.monthDay, 1, 31, 1),
    };
  }
  return {
    frequency: 'yearly',
    yearMonth: clampInt(rule.yearMonth, 1, 12, 1),
    yearDay: clampInt(rule.yearDay, 1, 31, 1),
  };
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function computeNextRepeatDueAt(
  currentDueAt: string | null | undefined,
  repeat: TaskRepeatRule | undefined,
  timeZone: string,
  now: Date = new Date()
): string | null {
  const normalized = normalizeTaskRepeatRule(repeat);
  if (!normalized || normalized.frequency === 'none') return null;

  const parsedDue = currentDueAt ? new Date(currentDueAt) : null;
  const dueMs = parsedDue && Number.isFinite(parsedDue.getTime()) ? parsedDue.getTime() : null;
  const anchorDate = dueMs !== null ? new Date(dueMs) : now;
  const anchorParts = getTzDateTimeParts(anchorDate, timeZone);

  const hour = dueMs !== null ? anchorParts.hour : 9;
  const minute = dueMs !== null ? anchorParts.minute : 0;

  const boundaryMs = Math.max(now.getTime(), dueMs ?? now.getTime());
  const boundaryParts = getTzDateTimeParts(new Date(boundaryMs), timeZone);

  if (normalized.frequency === 'weekly') {
    const weekdays =
      normalized.weekdays && normalized.weekdays.length > 0
        ? normalized.weekdays
        : [anchorParts.weekday];

    for (let offset = 0; offset <= 14; offset++) {
      const cal = new Date(Date.UTC(boundaryParts.year, boundaryParts.month - 1, boundaryParts.day + offset));
      const y = cal.getUTCFullYear();
      const m = cal.getUTCMonth() + 1;
      const d = cal.getUTCDate();
      const wd = cal.getUTCDay();
      if (!weekdays.includes(wd)) continue;
      const candIso = zonedDateTimeToIso(y, m, d, hour, minute, timeZone);
      if (new Date(candIso).getTime() > boundaryMs) {
        return candIso;
      }
    }
    return null;
  }

  if (normalized.frequency === 'monthly') {
    const targetDay = normalized.monthDay ?? anchorParts.day;
    for (let mOffset = 0; mOffset <= 24; mOffset++) {
      const cal = new Date(Date.UTC(boundaryParts.year, boundaryParts.month - 1 + mOffset, 1));
      const y = cal.getUTCFullYear();
      const m = cal.getUTCMonth() + 1;
      const d = Math.min(targetDay, getDaysInMonth(y, m));
      const candIso = zonedDateTimeToIso(y, m, d, hour, minute, timeZone);
      if (new Date(candIso).getTime() > boundaryMs) {
        return candIso;
      }
    }
    return null;
  }

  const targetMonth = normalized.yearMonth ?? anchorParts.month;
  const targetDay = normalized.yearDay ?? anchorParts.day;
  for (let yOffset = 0; yOffset <= 4; yOffset++) {
    const y = boundaryParts.year + yOffset;
    const d = Math.min(targetDay, getDaysInMonth(y, targetMonth));
    const candIso = zonedDateTimeToIso(y, targetMonth, d, hour, minute, timeZone);
    if (new Date(candIso).getTime() > boundaryMs) {
      return candIso;
    }
  }
  return null;
}

/**
 * Returns the task's explicit `dueAt` when present, or—for active repeating tasks
 * saved without a date—computes the next scheduled occurrence defaulting to 09:00
 * in the workspace timezone.
 */
export function resolveEffectiveTaskDueAt(
  task: Pick<WorkTask, 'dueAt' | 'repeat'>,
  timeZone: string,
  now: Date = new Date()
): string | null {
  if (task.dueAt) {
    const parsed = new Date(task.dueAt);
    if (Number.isFinite(parsed.getTime())) return task.dueAt;
  }
  const normalized = normalizeTaskRepeatRule(task.repeat);
  if (!normalized || normalized.frequency === 'none') return null;
  return computeNextRepeatDueAt(null, normalized, timeZone, now);
}

export function projectRepeatOccurrencesInRange(
  task: Pick<WorkTask, 'dueAt' | 'repeat' | 'status'>,
  rangeStartMs: number,
  rangeEndMs: number,
  timeZone: string,
  maxOccurrences = 12
): string[] {
  if (task.status === 'done' || !task.dueAt) return [];
  const normalized = normalizeTaskRepeatRule(task.repeat);
  if (!normalized || normalized.frequency === 'none') return [];

  const firstDue = new Date(task.dueAt);
  if (!Number.isFinite(firstDue.getTime())) return [];

  const out: string[] = [];
  let cursorIso: string | null = task.dueAt;
  let guard = 0;
  while (cursorIso && out.length < maxOccurrences && guard < 120) {
    guard++;
    const nextIso = computeNextRepeatDueAt(cursorIso, normalized, timeZone, new Date(cursorIso));
    if (!nextIso || nextIso === cursorIso) break;
    const nextMs = new Date(nextIso).getTime();
    if (!Number.isFinite(nextMs) || nextMs > rangeEndMs) break;
    if (nextMs >= rangeStartMs) {
      out.push(nextIso);
    }
    cursorIso = nextIso;
  }
  return out;
}

function formatOrdinalEn(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatRepeatSummary(
  repeat: TaskRepeatRule | undefined,
  lang: 'en' | 'zh'
): string | null {
  const normalized = normalizeTaskRepeatRule(repeat);
  if (!normalized || normalized.frequency === 'none') return null;

  if (normalized.frequency === 'weekly') {
    const days = normalized.weekdays ?? [];
    if (days.length === 0) {
      return lang === 'zh' ? '每周重复' : 'Weekly';
    }
    if (days.length === 7) {
      return lang === 'zh' ? '每天' : 'Daily';
    }
    const labels = days.map((d) => (lang === 'zh' ? WEEKDAY_SHORT_ZH[d] : WEEKDAY_SHORT_EN[d]));
    return lang === 'zh' ? `每周 · ${labels.join('、')}` : `Weekly · ${labels.join(', ')}`;
  }

  if (normalized.frequency === 'monthly') {
    const day = normalized.monthDay ?? 1;
    return lang === 'zh' ? `每月 ${day} 日` : `Monthly · ${formatOrdinalEn(day)}`;
  }

  const m = normalized.yearMonth ?? 1;
  const d = normalized.yearDay ?? 1;
  return lang === 'zh' ? `每年 ${m} 月 ${d} 日` : `Yearly · ${MONTH_SHORT_EN[m - 1]} ${d}`;
}
