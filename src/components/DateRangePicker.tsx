import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import {
  addDaysToDateKey,
  computePopoverPosition,
  formatMonthLabel,
  formatReadableDate,
  getDateRangeDayCount,
  getMonthBounds,
  getMonthCells,
  getTodayDateKey,
  parseDateKey,
  WEEKDAYS_EN,
  WEEKDAYS_ZH,
} from '@/src/lib/datePickerUtils';
import { cn } from '@/src/lib/utils';
import { Button } from './ui';

export interface DateRangeValue {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
}

interface RangePreset {
  id: string;
  labelEn: string;
  labelZh: string;
  getRange: (now: Date) => DateRangeValue;
}

const RANGE_PRESETS: RangePreset[] = [
  {
    id: 'today',
    labelEn: 'Today',
    labelZh: '今天',
    getRange: (now) => {
      const today = getTodayDateKey(now);
      return { start: today, end: today };
    },
  },
  {
    id: '7d',
    labelEn: 'Last 7 days',
    labelZh: '近 7 天',
    getRange: (now) => {
      const today = getTodayDateKey(now);
      return { start: addDaysToDateKey(today, -6), end: today };
    },
  },
  {
    id: '14d',
    labelEn: 'Last 14 days',
    labelZh: '近 14 天',
    getRange: (now) => {
      const today = getTodayDateKey(now);
      return { start: addDaysToDateKey(today, -13), end: today };
    },
  },
  {
    id: '30d',
    labelEn: 'Last 30 days',
    labelZh: '近 30 天',
    getRange: (now) => {
      const today = getTodayDateKey(now);
      return { start: addDaysToDateKey(today, -29), end: today };
    },
  },
  {
    id: 'this_month',
    labelEn: 'This month',
    labelZh: '本月',
    getRange: (now) => getMonthBounds(now.getFullYear(), now.getMonth()),
  },
  {
    id: 'last_month',
    labelEn: 'Last month',
    labelZh: '上月',
    getRange: (now) => {
      const prev = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
      return getMonthBounds(prev.getUTCFullYear(), prev.getUTCMonth());
    },
  },
];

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
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const initialMonth = parseDateKey(value.end) || parseDateKey(value.start);
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const [viewYear, setViewYear] = useState(initialMonth?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(initialMonth?.monthIndex ?? new Date().getMonth());

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popW = Math.min(436, window.innerWidth - 24);
    const popH = popoverRef.current?.offsetHeight || 390;
    setPopoverPos(computePopoverPosition(rect, popW, popH));
  }, []);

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

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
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

  const calendarCells = useMemo(
    () => getMonthCells(viewYear, viewMonth),
    [viewMonth, viewYear]
  );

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

  const handleManualDateChange = (which: 'start' | 'end', nextKey: string) => {
    if (which === 'start') {
      setDraftStart(nextKey);
    } else {
      setDraftEnd(nextKey);
    }
    const parsed = parseDateKey(nextKey);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
  };

  const shiftMonth = (delta: number) => {
    const nextDate = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(nextDate.getUTCFullYear());
    setViewMonth(nextDate.getUTCMonth());
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
  };

  const handlePresetApply = (preset: RangePreset) => {
    const range = preset.getRange(new Date());
    setDraftStart(range.start);
    setDraftEnd(range.end);
    onApply(range);
    setOpen(false);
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
  const effectiveEndForCount = draftEnd || draftStart;
  const selectedDays =
    draftStart && effectiveEndForCount
      ? getDateRangeDayCount(draftStart, effectiveEndForCount)
      : 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
          active
            ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
            : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
        )}
      >
        <Calendar className="h-3.5 w-3.5" />
        <span className={cn(active && 'font-mono tabular-nums')}>{triggerLabel}</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={
              popoverPos
                ? { top: popoverPos.top, left: popoverPos.left }
                : { top: 0, left: 0, opacity: 0 }
            }
            className="fixed z-[70] w-[min(436px,calc(100vw-24px))] rounded-xl border border-[#E6E4E0] bg-white shadow-xl dark:border-[#3F3F46] dark:bg-[#121215]"
            role="dialog"
            aria-label={t.overview.filterCustom}
          >
            <div className="flex flex-col sm:flex-row">
              {/* Quick Presets Column */}
              <div className="flex flex-wrap gap-1 border-b border-[#E6E4E0] p-3 sm:w-[132px] sm:flex-col sm:border-b-0 sm:border-r dark:border-[#27272A]">
                <div className="hidden px-2 pb-1 text-[12px] font-medium text-[#71717A] sm:block dark:text-[#A1A1AA]">
                  {lang === 'zh' ? '快捷范围' : 'Quick ranges'}
                </div>
                {RANGE_PRESETS.map((preset) => {
                  const presetRange = preset.getRange(new Date());
                  const isMatch =
                    draftStart === presetRange.start &&
                    (draftEnd || draftStart) === presetRange.end;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handlePresetApply(preset)}
                      className={cn(
                        'rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                        isMatch
                          ? 'bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/40 dark:text-[#F6A082]'
                          : 'text-[#52525B] hover:bg-[#F0EEEA] hover:text-[#18181B] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]'
                      )}
                    >
                      {lang === 'zh' ? preset.labelZh : preset.labelEn}
                    </button>
                  );
                })}
              </div>

              {/* Calendar & Controls Column */}
              <div className="flex-1 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E4E0] text-[#52525B] hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]"
                    aria-label={lang === 'zh' ? '上个月' : 'Previous month'}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {formatMonthLabel(viewYear, viewMonth, lang)}
                    </span>
                    <button
                      type="button"
                      onClick={jumpToToday}
                      className="rounded px-1.5 py-0.5 text-[12px] font-medium text-[#C94B26] hover:bg-[#FDF1EC] cursor-pointer dark:text-[#F07C56] dark:hover:bg-[#431A0F]/30"
                    >
                      {t.common.today}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E4E0] text-[#52525B] hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]"
                    aria-label={lang === 'zh' ? '下个月' : 'Next month'}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-0.5 text-center text-[12px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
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
                    const isEnd = Boolean(draftEnd && cell.key === draftEnd);
                    const isEdge = isStart || isEnd;
                    const isInRange = Boolean(rStart && rEnd && cell.key > rStart && cell.key < rEnd);
                    const isToday = cell.key === todayKey;

                    return (
                      <button
                        key={cell.key}
                        type="button"
                        onClick={() => handleDayClick(cell.key)}
                        onMouseEnter={() => {
                          if (draftStart && !draftEnd) setHoverDay(cell.key);
                        }}
                        className={cn(
                          'relative h-8 w-full font-mono text-xs tabular-nums transition-colors cursor-pointer',
                          isEdge
                            ? 'rounded-md bg-[#C94B26] font-semibold text-white'
                            : isInRange
                              ? 'bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/40 dark:text-[#F6A082]'
                              : 'rounded-md text-[#3F3F46] hover:bg-[#F0EEEA] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]',
                          isToday && !isEdge && 'font-semibold ring-1 ring-inset ring-[#C94B26]/50 dark:ring-[#F07C56]/60'
                        )}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      {t.overview.dateFrom}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="YYYY-MM-DD"
                      value={draftStart}
                      onChange={(e) => handleManualDateChange('start', e.target.value)}
                      className="w-full rounded-md border border-[#D8D5CF] bg-white px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#C94B26] focus:outline-none focus:ring-2 focus:ring-[#C94B26]/20 dark:border-[#3F3F46] dark:bg-[#0F0F12] dark:text-[#F4F4F5]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      {t.overview.dateTo}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="YYYY-MM-DD"
                      value={draftEnd}
                      onChange={(e) => handleManualDateChange('end', e.target.value)}
                      className="w-full rounded-md border border-[#D8D5CF] bg-white px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#C94B26] focus:outline-none focus:ring-2 focus:ring-[#C94B26]/20 dark:border-[#3F3F46] dark:bg-[#0F0F12] dark:text-[#F4F4F5]"
                    />
                  </label>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                    {draftStart && !draftEnd
                      ? lang === 'zh'
                        ? '请再点选结束日期'
                        : 'Now pick an end date'
                      : selectedDays > 0
                        ? lang === 'zh'
                          ? `已选 ${selectedDays} 天`
                          : `${selectedDays} ${selectedDays === 1 ? 'day' : 'days'} · ${formatReadableDate(draftStart, lang)}`
                        : t.overview.pickStartEnd}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
                  <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
                    {t.common.cancel}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={!parseDateKey(draftStart)}
                    onClick={handleApply}
                  >
                    {t.overview.applyRange}
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
