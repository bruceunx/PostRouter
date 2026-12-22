import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { Button } from './ui';

export interface DateRangeValue {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
}

const WEEKDAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

function toDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDateKey(key: string): { year: number; monthIndex: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  return { year, monthIndex, day };
}

function formatMonthLabel(year: number, monthIndex: number, lang: 'en' | 'zh'): string {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: lang === 'zh' ? 'long' : 'short',
    timeZone: 'UTC',
  }).format(d);
}

export function DateRangePicker({
  active,
  value,
  onApply,
}: {
  active: boolean;
  value: DateRangeValue;
  onApply: (next: DateRangeValue) => void;
}) {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(value.start);
  const [draftEnd, setDraftEnd] = useState(value.end);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const initialMonth = parseDateKey(value.end) || parseDateKey(value.start);
  const now = new Date();
  const [viewYear, setViewYear] = useState(initialMonth?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialMonth?.monthIndex ?? now.getMonth());

  useEffect(() => {
    if (open) {
      setDraftStart(value.start);
      setDraftEnd(value.end);
      setHoverDay(null);
      const focus = parseDateKey(value.end) || parseDateKey(value.start);
      if (focus) {
        setViewYear(focus.year);
        setViewMonth(focus.monthIndex);
      }
    }
  }, [open, value.end, value.start]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < firstDayWeekday; i += 1) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ key: toDateKey(viewYear, viewMonth, d), day: d });
    }
    return cells;
  }, [viewMonth, viewYear]);

  const previewRange = useMemo(() => {
    if (draftStart && draftEnd) {
      return draftStart <= draftEnd ? [draftStart, draftEnd] : [draftEnd, draftStart];
    }
    if (draftStart && hoverDay) {
      return draftStart <= hoverDay ? [draftStart, hoverDay] : [hoverDay, draftStart];
    }
    return [draftStart, draftStart];
  }, [draftEnd, draftStart, hoverDay]);

  const handleDayClick = (dayKey: string) => {
    if (!draftStart || (draftStart && draftEnd)) {
      setDraftStart(dayKey);
      setDraftEnd('');
      setHoverDay(dayKey);
      return;
    }
    if (dayKey < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(dayKey);
    } else {
      setDraftEnd(dayKey);
    }
    setHoverDay(null);
  };

  const shiftMonth = (delta: number) => {
    const nextDate = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(nextDate.getUTCFullYear());
    setViewMonth(nextDate.getUTCMonth());
  };

  const handleApply = () => {
    if (!draftStart) return;
    const effectiveEnd = draftEnd || draftStart;
    const normalized =
      draftStart <= effectiveEnd
        ? { start: draftStart, end: effectiveEnd }
        : { start: effectiveEnd, end: draftStart };
    onApply(normalized);
    setOpen(false);
  };

  const weekdays = lang === 'zh' ? WEEKDAYS_ZH : WEEKDAYS_EN;
  const triggerLabel = active ? `${value.start} – ${value.end}` : t.overview.filterCustom;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
          active
            ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
            : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
        )}
      >
        <Calendar className="h-3.5 w-3.5" />
        <span className={cn(active && 'font-mono tabular-nums')}>{triggerLabel}</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-[300px] rounded-xl border border-[#E4E7EC] bg-white p-3.5 shadow-xl sm:left-auto sm:right-0 lg:left-0 lg:right-auto dark:border-[#334155] dark:bg-[#0F172A]">
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E7EC] text-[#475467] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {formatMonthLabel(viewYear, viewMonth, lang)}
            </div>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E7EC] text-[#475467] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-medium text-[#667085] dark:text-[#94A3B8]">
            {weekdays.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          <div
            className="grid grid-cols-7 gap-y-0.5 text-center text-xs"
            onMouseLeave={() => setHoverDay(null)}
          >
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} />;
              const [rStart, rEnd] = previewRange;
              const isStart = Boolean(draftStart && cell.key === draftStart);
              const isEnd = Boolean((draftEnd || '') === cell.key && draftEnd);
              const isEdge = isStart || isEnd;
              const isInRange = Boolean(rStart && rEnd && cell.key > rStart && cell.key < rEnd);

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => handleDayClick(cell.key)}
                  onMouseEnter={() => {
                    if (draftStart && !draftEnd) setHoverDay(cell.key);
                  }}
                  className={cn(
                    'h-8 w-full font-mono text-xs tabular-nums transition-colors cursor-pointer',
                    isEdge
                      ? 'rounded-md bg-[#1D4ED8] font-semibold text-white'
                      : isInRange
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                        : 'rounded-md text-[#344054] hover:bg-[#F2F4F7] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]'
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-[#667085] dark:text-[#94A3B8]">
                {t.overview.dateFrom}
              </span>
              <input
                type="date"
                value={draftStart}
                onChange={(e) => setDraftStart(e.target.value)}
                className="w-full rounded-md border border-[#D0D5DD] bg-white px-2 py-1 font-mono text-[11px] text-[#101828] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-[#667085] dark:text-[#94A3B8]">
                {t.overview.dateTo}
              </span>
              <input
                type="date"
                value={draftEnd}
                onChange={(e) => setDraftEnd(e.target.value)}
                className="w-full rounded-md border border-[#D0D5DD] bg-white px-2 py-1 font-mono text-[11px] text-[#101828] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </label>
          </div>

          <p className="mt-2 text-[11px] text-[#667085] dark:text-[#94A3B8]">
            {t.overview.pickStartEnd}
          </p>

          <div className="mt-3 flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!draftStart}
              onClick={handleApply}
            >
              {t.overview.applyRange}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
