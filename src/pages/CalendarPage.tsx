import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import {
  getEffectiveVariantSchedule,
  type Platform,
  PLATFORM_SPECS,
  VARIANT_STATUS_TONE,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import {
  formatRepeatSummary,
  projectRepeatOccurrencesInRange,
  resolveEffectiveTaskDueAt,
} from '@/src/lib/taskRepeat';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, PageHeader, Surface } from '@/src/components/ui';

type CalItem =
  | {
      id: string;
      kind: 'variant';
      date: Date;
      iso: string;
      title: string;
      meta: string;
      toneClass: string;
      postId: string;
      platform: Platform;
    }
  | {
      id: string;
      kind: 'task';
      date: Date;
      iso: string;
      title: string;
      meta: string;
      toneClass: string;
      done: boolean;
      taskId: string;
      linkedPostId: string | null;
      linkedPostTitle: string | null;
      repeatLabel?: string | null;
    };

export function CalendarPage() {
  const { lang, t } = useI18n();
  const { data } = useWorkspace();
  const [cursorMonth, setCursorMonth] = useState(() => new Date('2026-12-20T00:00:00.000Z'));
  const [filter, setFilter] = useState<'all' | 'variants' | 'tasks'>('all');
  const [selectedDay, setSelectedDay] = useState<Date>(() => new Date('2026-12-20T00:00:00.000Z'));

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursorMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursorMonth), { weekStartsOn: 1 });
    const days: Date[] = [];
    let d = start;
    while (d <= end) {
      days.push(d);
      d = addDays(d, 1);
    }
    return days;
  }, [cursorMonth]);

  const items = useMemo<CalItem[]>(() => {
    const out: CalItem[] = [];
    if (filter !== 'tasks') {
      for (const post of data.posts) {
        if (post.status === 'archived') continue;
        for (const v of post.variants) {
          const effectiveSchedule = getEffectiveVariantSchedule(v, post);
          if (!effectiveSchedule) continue;
          const d = parseISO(effectiveSchedule);
          out.push({
            id: v.id,
            kind: 'variant',
            date: d,
            iso: effectiveSchedule,
            title: v.title || post.title,
            meta: lang === 'zh' ? PLATFORM_SPECS[v.platform].nativeName : PLATFORM_SPECS[v.platform].shortName,
            toneClass: VARIANT_STATUS_TONE[v.status],
            postId: post.id,
            platform: v.platform,
          });
        }
      }
    }
    if (filter !== 'variants') {
      const rangeStartMs = calendarDays[0]?.getTime() ?? 0;
      const lastDay = calendarDays[calendarDays.length - 1];
      const rangeEndMs = lastDay ? lastDay.getTime() + 24 * 60 * 60 * 1000 - 1 : 0;

      for (const task of data.tasks) {
        const effectiveDueAt =
          task.status === 'done'
            ? task.dueAt
            : resolveEffectiveTaskDueAt(task, data.timezone);
        if (!effectiveDueAt) continue;
        const d = parseISO(effectiveDueAt);
        const repeatLabel = formatRepeatSummary(task.repeat, lang);
        const linkedPost = task.linkedPostId
          ? data.posts.find((p) => p.id === task.linkedPostId)
          : undefined;
        out.push({
          id: task.id,
          kind: 'task',
          date: d,
          iso: effectiveDueAt,
          title: task.title,
          meta: t.taskCategory[task.category],
          toneClass: task.status === 'done' ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#52525B] dark:text-[#A1A1AA]',
          done: task.status === 'done',
          taskId: task.id,
          linkedPostId: linkedPost?.id ?? null,
          linkedPostTitle: linkedPost?.title ?? null,
          repeatLabel,
        });

        if (repeatLabel && rangeEndMs > rangeStartMs) {
          const upcoming = projectRepeatOccurrencesInRange(
            { ...task, dueAt: effectiveDueAt },
            rangeStartMs,
            rangeEndMs,
            data.timezone,
            16
          );
          for (const nextIso of upcoming) {
            const nextDate = parseISO(nextIso);
            if (isSameDay(nextDate, d)) continue;
            out.push({
              id: `${task.id}_rep_${nextIso}`,
              kind: 'task',
              date: nextDate,
              iso: nextIso,
              title: task.title,
              meta: t.taskCategory[task.category],
              toneClass: 'text-[#52525B] dark:text-[#A1A1AA]',
              done: false,
              taskId: task.id,
              linkedPostId: linkedPost?.id ?? null,
              linkedPostTitle: linkedPost?.title ?? null,
              repeatLabel,
            });
          }
        }
      }
    }
    return out.sort((a, b) => a.date.getTime() - b.date.getTime());
  }, [calendarDays, data.posts, data.tasks, data.timezone, filter, lang, t.taskCategory]);

  const selectedDayItems = useMemo(
    () => items.filter((item) => isSameDay(item.date, selectedDay)),
    [items, selectedDay]
  );

  const todayAnchor = new Date('2026-12-20T00:00:00.000Z');
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(cursorMonth);
  const selectedDayLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(selectedDay);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.calendar.title}
        description={t.calendar.desc}
        actions={
          <Link
            to="/settings"
            title={t.settings.timezone}
            className="inline-flex items-center rounded-lg border border-[#E6E4E0] bg-white px-2.5 py-1.5 font-mono text-xs text-[#52525B] transition-colors hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
          >
            {data.timezone}
          </Link>
        }
      />

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCursorMonth((m) => subMonths(m, 1))}
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[140px] text-center font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {monthLabel}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCursorMonth((m) => addMonths(m, 1))}
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setCursorMonth(todayAnchor);
              setSelectedDay(todayAnchor);
            }}
          >
            {t.common.today}
          </Button>
        </div>

        <div className="flex items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
          {([
            { id: 'all', label: t.common.all },
            { id: 'variants', label: t.calendar.socialPosts },
            { id: 'tasks', label: t.calendar.workTasks },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                filter === tab.id
                  ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                  : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Month Grid */}
        <Surface className="overflow-hidden xl:col-span-8">
          <div className="grid grid-cols-7 border-b border-[#E6E4E0] bg-[#FAF9F7] text-center text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
            {t.calendar.weekdays.map((d) => (
              <div key={d} className="py-2.5">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
            {calendarDays.map((day) => {
              const dayItems = items.filter((it) => isSameDay(it.date, day));
              const inMonth = isSameMonth(day, cursorMonth);
              const isSelected = isSameDay(day, selectedDay);
              const isToday = isSameDay(day, todayAnchor);
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={cn(
                    'flex min-h-[92px] flex-col p-2 text-left transition-colors cursor-pointer hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40',
                    !inMonth && 'bg-[#FAF9F7]/60 text-[#A1A1AA] dark:bg-[#0C0C0E]/50 dark:text-[#475569]',
                    isSelected && 'bg-[#FDF1EC]/60 dark:bg-[#431A0F]/20'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'font-mono text-xs tabular-nums',
                        isToday && 'font-semibold text-[#C94B26] dark:text-[#F07C56]'
                      )}
                    >
                      {format(day, 'd')}
                    </span>
                    {dayItems.length > 0 && (
                      <span className="font-mono text-[11.5px] tabular-nums text-[#71717A] dark:text-[#71717A]">
                        {dayItems.length}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 space-y-1 overflow-hidden">
                    {dayItems.slice(0, 2).map((it) => (
                      <div
                        key={it.id}
                        className={cn(
                          'truncate rounded px-1.5 py-0.5 text-[12px] font-medium',
                          it.kind === 'variant'
                            ? 'bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/40 dark:text-[#F4C8B8]'
                            : 'bg-[#F0EEEA] text-[#3F3F46] dark:bg-[#27272A] dark:text-[#D4D4D8]'
                        )}
                      >
                        {it.meta}: {it.title}
                      </div>
                    ))}
                    {dayItems.length > 2 && (
                      <div className="px-1 text-[11.5px] text-[#71717A]">
                        +{dayItems.length - 2} more
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Surface>

        {/* Day Agenda Panel */}
        <Surface className="p-5 xl:col-span-4">
          <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {selectedDayLabel}
          </h2>
          <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {selectedDayItems.length} {t.calendar.scheduledItems} ({data.timezone})
          </p>

          {selectedDayItems.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-[#D8D5CF] p-6 text-center text-xs text-[#71717A] dark:border-[#3F3F46] dark:text-[#A1A1AA]">
              {t.calendar.nothingScheduled}
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
              {selectedDayItems.map((it) => (
                <li key={it.id} className="py-3">
                  <div className="flex items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    <span className="font-medium text-[#18181B] dark:text-[#E4E4E7]">
                      {it.kind === 'variant' ? it.meta : `${t.calendar.workTasks} · ${it.meta}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDateTimeInTz(it.iso, data.timezone)}
                    </span>
                  </div>
                  {it.kind === 'variant' ? (
                    <Link
                      to="/posts/$postId"
                      params={{ postId: it.postId }}
                      search={{ platform: it.platform }}
                      className="mt-1 block text-sm font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                    >
                      {it.title}
                    </Link>
                  ) : (
                    <div>
                      <Link
                        to="/tasks"
                        search={{ taskId: it.taskId }}
                        className={cn(
                          'mt-1 block text-sm font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]',
                          it.done && 'line-through opacity-60'
                        )}
                      >
                        {it.title}
                      </Link>
                      {(it.repeatLabel || (it.linkedPostId && it.linkedPostTitle)) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[#52525B] dark:text-[#A1A1AA]">
                          {it.repeatLabel && (
                            <span className="inline-flex items-center gap-1">
                              <Repeat className="h-3 w-3 text-[#C94B26] dark:text-[#F07C56]" />
                              {it.repeatLabel}
                            </span>
                          )}
                          {it.linkedPostId && it.linkedPostTitle && (
                            <Link
                              to="/posts/$postId"
                              params={{ postId: it.linkedPostId }}
                              className="hover:text-[#C94B26] hover:underline dark:hover:text-[#F07C56]"
                            >
                              {t.tasks.linked} {it.linkedPostTitle}
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Surface>
      </div>
    </div>
  );
}
