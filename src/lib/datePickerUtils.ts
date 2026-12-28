export const WEEKDAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
export const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function parseDateKey(
  key: string
): { year: number; monthIndex: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, monthIndex, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== monthIndex ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex, day };
}

export function parseDateTimeLocal(val: string): {
  dateKey: string;
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute: number;
} | null {
  if (!val) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(val.trim());
  if (!m) return null;
  const dateKey = `${m[1]}-${m[2]}-${m[3]}`;
  const parsedDate = parseDateKey(dateKey);
  if (!parsedDate) return null;
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return {
    dateKey,
    ...parsedDate,
    hour,
    minute,
  };
}

export function buildDateTimeLocal(
  dateKey: string,
  hour: number,
  minute: number
): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const min = Math.max(0, Math.min(59, Math.floor(minute)));
  return `${dateKey}T${pad2(h)}:${pad2(min)}`;
}

export function getTodayDateKey(now = new Date()): string {
  return toDateKey(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return getTodayDateKey();
  const dt = new Date(Date.UTC(parsed.year, parsed.monthIndex, parsed.day + deltaDays));
  return toDateKey(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

export function getMonthCells(
  year: number,
  monthIndex: number
): Array<{ key: string; day: number } | null> {
  const firstDayWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: Array<{ key: string; day: number } | null> = [];
  for (let i = 0; i < firstDayWeekday; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ key: toDateKey(year, monthIndex, d), day: d });
  }
  return cells;
}

export function formatMonthLabel(
  year: number,
  monthIndex: number,
  lang: 'en' | 'zh'
): string {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: lang === 'zh' ? 'long' : 'short',
    timeZone: 'UTC',
  }).format(d);
}

export function formatReadableDate(dateKey: string, lang: 'en' | 'zh'): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  const d = new Date(Date.UTC(parsed.year, parsed.monthIndex, parsed.day));
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function formatReadableDateTime(val: string, lang: 'en' | 'zh'): string {
  const parsed = parseDateTimeLocal(val);
  if (!parsed) return '';
  return `${formatReadableDate(parsed.dateKey, lang)} · ${pad2(parsed.hour)}:${pad2(parsed.minute)}`;
}

export function getDateRangeDayCount(startKey: string, endKey: string): number {
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  if (!a || !b) return 0;
  const msA = Date.UTC(a.year, a.monthIndex, a.day);
  const msB = Date.UTC(b.year, b.monthIndex, b.day);
  return Math.round(Math.abs(msB - msA) / 86_400_000) + 1;
}

export function getNextWeekdayDateKey(targetWeekday: number, now = new Date()): string {
  const currentWeekday = now.getDay();
  let diff = targetWeekday - currentWeekday;
  if (diff <= 0) diff += 7;
  return addDaysToDateKey(getTodayDateKey(now), diff);
}

export function getMonthBounds(year: number, monthIndex: number): {
  start: string;
  end: string;
} {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return {
    start: toDateKey(year, monthIndex, 1),
    end: toDateKey(year, monthIndex, lastDay),
  };
}

export function computePopoverPosition(
  anchorRect: DOMRect,
  popoverWidth: number,
  popoverHeight: number
): { top: number; left: number } {
  const margin = 12;
  const gap = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left = anchorRect.left;
  if (left + popoverWidth > vw - margin) {
    left = anchorRect.right - popoverWidth;
  }
  left = Math.max(margin, Math.min(left, vw - popoverWidth - margin));

  const spaceBelow = vh - anchorRect.bottom - margin;
  const spaceAbove = anchorRect.top - margin;
  let top = anchorRect.bottom + gap;
  if (spaceBelow < popoverHeight && spaceAbove > spaceBelow) {
    top = anchorRect.top - popoverHeight - gap;
  }
  top = Math.max(margin, Math.min(top, vh - popoverHeight - margin));

  return { top, left };
}
