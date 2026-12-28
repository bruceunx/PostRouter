import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import {
  addDaysToDateKey,
  buildDateTimeLocal,
  computePopoverPosition,
  formatMonthLabel,
  formatReadableDateTime,
  getMonthCells,
  getNextWeekdayDateKey,
  getTodayDateKey,
  pad2,
  parseDateTimeLocal,
  WEEKDAYS_EN,
  WEEKDAYS_ZH,
} from '@/src/lib/datePickerUtils';
import { cn } from '@/src/lib/utils';
import { Button } from './ui';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const COMMON_MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

const QUICK_TIME_SLOTS: Array<{ hour: number; minute: number }> = [
  { hour: 9, minute: 0 },
  { hour: 12, minute: 0 },
  { hour: 15, minute: 0 },
  { hour: 18, minute: 0 },
  { hour: 20, minute: 0 },
  { hour: 21, minute: 30 },
];

export function DateTimePicker({
  value,
  onChange,
  placeholder,
  className,
  allowClear = true,
  disabled = false,
  ariaLabel,
}: {
  /** Local datetime string in `YYYY-MM-DDTHH:mm` format, or `''` */
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  className?: string;
  allowClear?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => parseDateTimeLocal(value), [value]);
  const todayKey = getTodayDateKey();

  const [viewYear, setViewYear] = useState(() => parsed?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsed?.monthIndex ?? new Date().getMonth());

  const activeDateKey = parsed?.dateKey ?? '';
  const activeHour = parsed?.hour ?? 9;
  const activeMinute = parsed?.minute ?? 0;

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popW = Math.min(340, window.innerWidth - 24);
    const popH = popoverRef.current?.offsetHeight || 430;
    setPopoverPos(computePopoverPosition(rect, popW, popH));
  }, []);

  useEffect(() => {
    if (open) {
      const focus = parseDateTimeLocal(value);
      const now = new Date();
      setViewYear(focus?.year ?? now.getFullYear());
      setViewMonth(focus?.monthIndex ?? now.getMonth());
    }
  }, [open, value]);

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
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [open]);

  const calendarCells = useMemo(
    () => getMonthCells(viewYear, viewMonth),
    [viewMonth, viewYear]
  );

  const minuteOptions = useMemo(() => {
    if (COMMON_MINUTES.includes(activeMinute)) return COMMON_MINUTES;
    return [...COMMON_MINUTES, activeMinute].sort((a, b) => a - b);
  }, [activeMinute]);

  const commit = (dateKey: string, hour: number, minute: number) => {
    onChange(buildDateTimeLocal(dateKey, hour, minute));
  };

  const handleDaySelect = (dayKey: string) => {
    commit(dayKey, activeHour, activeMinute);
  };

  const handleTimeSelect = (hour: number, minute: number) => {
    const baseDate = activeDateKey || todayKey;
    commit(baseDate, hour, minute);
  };

  const shiftMonth = (delta: number) => {
    const nextDate = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(nextDate.getUTCFullYear());
    setViewMonth(nextDate.getUTCMonth());
  };

  const applyPreset = (
    dateKey: string,
    hour: number,
    minute: number,
    closeAfter = false
  ) => {
    const nextVal = buildDateTimeLocal(dateKey, hour, minute);
    onChange(nextVal);
    const nextParsed = parseDateTimeLocal(nextVal);
    if (nextParsed) {
      setViewYear(nextParsed.year);
      setViewMonth(nextParsed.monthIndex);
    }
    if (closeAfter) setOpen(false);
  };

  const handleNowPreset = () => {
    const now = new Date();
    const rounded = Math.ceil(now.getMinutes() / 5) * 5;
    if (rounded === 60) {
      now.setHours(now.getHours() + 1, 0, 0, 0);
    } else {
      now.setMinutes(rounded, 0, 0);
    }
    applyPreset(getTodayDateKey(now), now.getHours(), now.getMinutes(), false);
  };

  const weekdays = lang === 'zh' ? WEEKDAYS_ZH : WEEKDAYS_EN;
  const formattedDisplay = formatReadableDateTime(value, lang);
  const displayPlaceholder =
    placeholder || (lang === 'zh' ? '选择日期和时间' : 'Pick date & time');

  const presets = [
    {
      label: lang === 'zh' ? '现在' : 'Now',
      onClick: handleNowPreset,
    },
    {
      label: lang === 'zh' ? '今天 09:00' : 'Today 09:00',
      onClick: () => applyPreset(todayKey, 9, 0),
    },
    {
      label: lang === 'zh' ? '明天 09:00' : 'Tomorrow 09:00',
      onClick: () => applyPreset(addDaysToDateKey(todayKey, 1), 9, 0),
    },
    {
      label: lang === 'zh' ? '明天 18:00' : 'Tomorrow 18:00',
      onClick: () => applyPreset(addDaysToDateKey(todayKey, 1), 18, 0),
    },
    {
      label: lang === 'zh' ? '下周一 09:00' : 'Next Mon 09:00',
      onClick: () => applyPreset(getNextWeekdayDateKey(1), 9, 0),
    },
  ];

  return (
    <div ref={triggerRef} className={cn('relative w-full', className)}>
      <div
        className={cn(
          'flex h-9 w-full items-center justify-between rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-sm transition-colors dark:border-[#334155] dark:bg-[#0F172A]',
          open && 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20 dark:border-[#60A5FA] dark:ring-[#60A5FA]/20',
          disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-[#98A2B3] dark:hover:border-[#475569]'
        )}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel || displayPlaceholder}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer disabled:cursor-not-allowed"
        >
          <Calendar className="h-3.5 w-3.5 shrink-0 text-[#667085] dark:text-[#94A3B8]" />
          {formattedDisplay ? (
            <span className="truncate font-mono text-xs tabular-nums text-[#101828] dark:text-[#F1F5F9]">
              {formattedDisplay}
            </span>
          ) : (
            <span className="truncate text-xs text-[#98A2B3] dark:text-[#64748B]">
              {displayPlaceholder}
            </span>
          )}
        </button>

        {allowClear && value && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            aria-label={lang === 'zh' ? '清除时间' : 'Clear date and time'}
            className="ml-1 rounded p-0.5 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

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
            className="fixed z-[70] w-[min(340px,calc(100vw-24px))] rounded-xl border border-[#E4E7EC] bg-white p-3.5 shadow-xl dark:border-[#334155] dark:bg-[#0F172A]"
            role="dialog"
            aria-label={displayPlaceholder}
          >
            {/* Quick Date+Time Presets */}
            <div className="mb-3 flex flex-wrap gap-1.5 border-b border-[#E4E7EC] pb-3 dark:border-[#1E293B]">
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={preset.onClick}
                  className="rounded-md border border-[#E4E7EC] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#344054] transition-colors hover:border-[#1D4ED8]/40 hover:bg-[#EFF6FF] hover:text-[#1D4ED8] cursor-pointer dark:border-[#334155] dark:bg-[#1E293B]/60 dark:text-[#CBD5E1] dark:hover:border-[#60A5FA]/40 dark:hover:bg-[#1E3A8A]/40 dark:hover:text-[#93C5FD]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Month Navigation */}
            <div className="mb-2 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E7EC] text-[#475467] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
                aria-label={lang === 'zh' ? '上个月' : 'Previous month'}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  {formatMonthLabel(viewYear, viewMonth, lang)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setViewYear(now.getFullYear());
                    setViewMonth(now.getMonth());
                  }}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer dark:text-[#60A5FA] dark:hover:bg-[#1E3A8A]/30"
                >
                  {t.common.today}
                </button>
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E7EC] text-[#475467] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
                aria-label={lang === 'zh' ? '下个月' : 'Next month'}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-medium text-[#667085] dark:text-[#94A3B8]">
              {weekdays.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
              {calendarCells.map((cell, idx) => {
                if (!cell) return <div key={`empty-${idx}`} />;
                const isSelected = cell.key === activeDateKey;
                const isToday = cell.key === todayKey;

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => handleDaySelect(cell.key)}
                    className={cn(
                      'h-8 w-full rounded-md font-mono text-xs tabular-nums transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#1D4ED8] font-semibold text-white'
                        : 'text-[#344054] hover:bg-[#F2F4F7] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]',
                      isToday && !isSelected && 'font-semibold ring-1 ring-inset ring-[#1D4ED8]/50 dark:ring-[#60A5FA]/60'
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Time Controls */}
            <div className="mt-3 space-y-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  <Clock className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '时间' : 'Time'}
                </span>
                <div className="flex items-center gap-1">
                  <select
                    aria-label={lang === 'zh' ? '小时' : 'Hour'}
                    value={activeHour}
                    onChange={(e) => handleTimeSelect(Number(e.target.value), activeMinute)}
                    className="h-8 rounded-md border border-[#D0D5DD] bg-white px-2 font-mono text-xs tabular-nums text-[#101828] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {pad2(h)}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono text-xs font-semibold text-[#667085] dark:text-[#94A3B8]">
                    :
                  </span>
                  <select
                    aria-label={lang === 'zh' ? '分钟' : 'Minute'}
                    value={activeMinute}
                    onChange={(e) => handleTimeSelect(activeHour, Number(e.target.value))}
                    className="h-8 rounded-md border border-[#D0D5DD] bg-white px-2 font-mono text-xs tabular-nums text-[#101828] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  >
                    {minuteOptions.map((m) => (
                      <option key={m} value={m}>
                        {pad2(m)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1">
                {QUICK_TIME_SLOTS.map((slot) => {
                  const isSlotActive =
                    activeDateKey &&
                    activeHour === slot.hour &&
                    activeMinute === slot.minute;
                  const label = `${pad2(slot.hour)}:${pad2(slot.minute)}`;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => handleTimeSelect(slot.hour, slot.minute)}
                      className={cn(
                        'rounded-md py-1 font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
                        isSlotActive
                          ? 'bg-[#1D4ED8] font-semibold text-white'
                          : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC] hover:text-[#101828] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-[#334155]'
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
              {allowClear && value ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="text-xs font-medium text-[#667085] hover:text-[#B91C1C] cursor-pointer dark:text-[#94A3B8] dark:hover:text-[#F87171]"
                >
                  {lang === 'zh' ? '清除' : 'Clear'}
                </button>
              ) : (
                <span className="truncate font-mono text-[11px] tabular-nums text-[#667085] dark:text-[#94A3B8]">
                  {formattedDisplay || (lang === 'zh' ? '未选择时间' : 'No time set')}
                </span>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setOpen(false)}
              >
                {lang === 'zh' ? '完成' : 'Done'}
              </Button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
