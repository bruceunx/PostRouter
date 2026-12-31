import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Repeat,
  Send,
} from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { getDateKeyInTz } from '@/src/lib/timeframe';
import {
  formatRepeatSummary,
  getTzDateTimeParts,
  resolveEffectiveTaskDueAt,
} from '@/src/lib/taskRepeat';
import {
  getEffectiveVariantSchedule,
  PLATFORM_SPECS,
  VARIANT_STATUS_TONE,
  type MasterPost,
  type PostVariant,
  type TaskPriority,
  type VariantStatus,
  type WorkTask,
} from '@/src/lib/schemas';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';

interface NotifiedTaskEntry {
  task: WorkTask;
  effectiveDueAt: string;
  dueMs: number;
  dateKey: string;
  isOverdue: boolean;
  repeatLabel: string | null;
}

interface NotifiedPostEntry {
  post: MasterPost;
  variant: PostVariant;
  scheduledAt: string;
  dueMs: number;
  isOverdue: boolean;
}

const EXCLUDED_POST_STATUSES = new Set<VariantStatus>(['published', 'skipped']);

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function formatTimeInTz(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = getTzDateTimeParts(date, timeZone);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function formatTodayHeaderDate(date: Date, timeZone: string, lang: 'en' | 'zh'): string {
  try {
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }).format(date);
  }
}

export function TodayTasksNotification() {
  const { lang, t } = useI18n();
  const { data, isLoading, updateTask, notify } = useWorkspace();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const [open, setOpen] = useState(false);
  const [suppressHover, setSuppressHover] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastClickPosRef = useRef<{ x: number; y: number } | null>(null);

  // Refresh current time periodically so midnight rollovers stay accurate.
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Close popover on navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Reset hover suppression whenever the popover closes.
  useEffect(() => {
    if (!open) {
      setSuppressHover(false);
      lastClickPosRef.current = null;
    }
  }, [open]);

  // Close popover on outside click or Escape key.
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const {
    overdueEntries,
    todayEntries,
    overduePostEntries,
    todayPostEntries,
    totalCount,
    todayLabel,
  } = useMemo(() => {
    const now = new Date(nowTick);
    const todayKey = getDateKeyInTz(now, data.timezone);
    const overdue: NotifiedTaskEntry[] = [];
    const today: NotifiedTaskEntry[] = [];
    const overduePosts: NotifiedPostEntry[] = [];
    const todayPosts: NotifiedPostEntry[] = [];

    for (const task of data.tasks ?? []) {
      if (!task || task.status === 'done') continue;
      const effectiveDueAt = resolveEffectiveTaskDueAt(task, data.timezone, now);
      if (!effectiveDueAt) continue;
      const parsed = new Date(effectiveDueAt);
      const dueMs = parsed.getTime();
      if (!Number.isFinite(dueMs)) continue;

      const dateKey = getDateKeyInTz(parsed, data.timezone);
      if (dateKey > todayKey) continue;

      const entry: NotifiedTaskEntry = {
        task,
        effectiveDueAt,
        dueMs,
        dateKey,
        isOverdue: dateKey < todayKey,
        repeatLabel: formatRepeatSummary(task.repeat, lang),
      };

      if (entry.isOverdue) {
        overdue.push(entry);
      } else {
        today.push(entry);
      }
    }

    for (const post of data.posts ?? []) {
      if (!post || post.status === 'archived') continue;
      for (const variant of post.variants ?? []) {
        if (!variant || !PLATFORM_SPECS[variant.platform] || EXCLUDED_POST_STATUSES.has(variant.status)) continue;
        const effectiveSchedule = getEffectiveVariantSchedule(variant, post);
        if (!effectiveSchedule) continue;
        const parsed = new Date(effectiveSchedule);
        const dueMs = parsed.getTime();
        if (!Number.isFinite(dueMs)) continue;

        const dateKey = getDateKeyInTz(parsed, data.timezone);
        if (dateKey > todayKey) continue;

        const entry: NotifiedPostEntry = {
          post,
          variant,
          scheduledAt: effectiveSchedule,
          dueMs,
          isOverdue: dateKey < todayKey,
        };

        if (entry.isOverdue) {
          overduePosts.push(entry);
        } else {
          todayPosts.push(entry);
        }
      }
    }

    const sortEntries = (a: NotifiedTaskEntry, b: NotifiedTaskEntry) => {
      if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
      return PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority];
    };
    const sortPosts = (a: NotifiedPostEntry, b: NotifiedPostEntry) => a.dueMs - b.dueMs;

    overdue.sort(sortEntries);
    today.sort(sortEntries);
    overduePosts.sort(sortPosts);
    todayPosts.sort(sortPosts);

    return {
      overdueEntries: overdue,
      todayEntries: today,
      overduePostEntries: overduePosts,
      todayPostEntries: todayPosts,
      totalCount: overdue.length + today.length + overduePosts.length + todayPosts.length,
      todayLabel: formatTodayHeaderDate(now, data.timezone, lang),
    };
  }, [data.posts, data.tasks, data.timezone, lang, nowTick]);

  const hasOverdue = overdueEntries.length > 0 || overduePostEntries.length > 0;
  const hasMultipleSections =
    [
      overdueEntries.length > 0,
      todayEntries.length > 0,
      overduePostEntries.length > 0,
      todayPostEntries.length > 0,
    ].filter(Boolean).length > 1;

  const handleListPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!suppressHover) return;
    const last = lastClickPosRef.current;
    if (!last || Math.hypot(event.clientX - last.x, event.clientY - last.y) > 4) {
      setSuppressHover(false);
      lastClickPosRef.current = null;
    }
  };

  const clearSuppressHover = () => {
    if (!suppressHover) return;
    setSuppressHover(false);
    lastClickPosRef.current = null;
  };

  const handleCompleteTask = (
    entry: NotifiedTaskEntry,
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    event.currentTarget.blur();
    const isPointerClick = event.clientX !== 0 || event.clientY !== 0;
    lastClickPosRef.current = isPointerClick ? { x: event.clientX, y: event.clientY } : null;
    setSuppressHover(true);

    const patch: Partial<WorkTask> = { status: 'done' };
    // Anchor repeating tasks with no stored dueAt to their effective occurrence
    // so completing today's task early advances to the next scheduled day.
    if (!entry.task.dueAt && entry.repeatLabel) {
      patch.dueAt = entry.effectiveDueAt;
    }
    const res = updateTask(entry.task.id, patch);
    if (res.rolledOver && res.nextDueAt) {
      const nextLabel = formatDateTimeInTz(res.nextDueAt, data.timezone);
      notify(
        lang === 'zh'
          ? `已完成，下次重复已安排至 ${nextLabel}`
          : `Completed — next repeat: ${nextLabel}`,
        'success'
      );
    } else {
      notify(t.notifications.completedNotice, 'success');
    }
  };

  const renderEntry = (entry: NotifiedTaskEntry) => {
    const { task, effectiveDueAt, isOverdue, repeatLabel } = entry;
    const timeText = isOverdue
      ? formatDateTimeInTz(effectiveDueAt, data.timezone)
      : formatTimeInTz(effectiveDueAt, data.timezone);

    return (
      <div
        key={task.id}
        className={cn(
          'group flex items-start gap-2.5 px-3.5 py-2.5 transition-colors',
          !suppressHover && 'hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/60'
        )}
      >
        <button
          type="button"
          onClick={(e) => handleCompleteTask(entry, e)}
          aria-label={`${t.notifications.markDone}: ${task.title}`}
          title={t.notifications.markDone}
          className={cn(
            'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[#D8D5CF] bg-white text-transparent transition-colors cursor-pointer dark:border-[#475569] dark:bg-[#121215]',
            !suppressHover &&
              'hover:border-[#16A34A] hover:text-[#16A34A]/70 focus-visible:border-[#16A34A] focus-visible:text-[#16A34A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/25 dark:hover:border-[#4ADE80] dark:hover:text-[#4ADE80]/75 dark:focus-visible:border-[#4ADE80] dark:focus-visible:text-[#4ADE80]'
          )}
        >
          <Check className="h-3 w-3 stroke-[2.5]" />
        </button>

        <Link
          to="/tasks"
          search={{ taskId: task.id }}
          onClick={() => setOpen(false)}
          className="min-w-0 flex-1"
        >
          <div className="flex items-start justify-between gap-2">
            <span
              className={cn(
                'truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]',
                !suppressHover && 'group-hover:text-[#C94B26] dark:group-hover:text-[#F6A082]'
              )}
            >
              {task.title}
            </span>
            <span
              className={cn(
                'shrink-0 text-[12px] font-medium tabular-nums pt-0.5',
                isOverdue
                  ? 'text-[#DC2626] dark:text-[#F87171]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              )}
            >
              {timeText}
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  task.priority === 'high' && 'bg-[#DC2626] dark:bg-[#F87171]',
                  task.priority === 'medium' && 'bg-[#D97706] dark:bg-[#FBBF24]',
                  task.priority === 'low' && 'bg-[#A1A1AA] dark:bg-[#71717A]'
                )}
              />
              {t.taskCategory[task.category]}
            </span>

            {task.status === 'in_progress' && (
              <span className="text-[#C94B26] dark:text-[#F07C56]">
                {t.taskStatus.in_progress}
              </span>
            )}

            {repeatLabel && (
              <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                <Repeat className="h-3 w-3 shrink-0" />
                <span className="truncate">{repeatLabel}</span>
              </span>
            )}
          </div>
        </Link>
      </div>
    );
  };

  const renderPostEntry = (entry: NotifiedPostEntry) => {
    const { post, variant, scheduledAt, isOverdue } = entry;
    const spec = PLATFORM_SPECS[variant.platform];
    if (!spec) return null;
    const timeText = isOverdue
      ? formatDateTimeInTz(scheduledAt, data.timezone)
      : formatTimeInTz(scheduledAt, data.timezone);
    const needsAiLabel = variant.aiDisclosureRequired && !variant.aiDisclosureConfirmed;

    return (
      <Link
        key={variant.id}
        to="/posts/$postId"
        params={{ postId: post.id }}
        search={{ platform: variant.platform }}
        onClick={() => setOpen(false)}
        className={cn(
          'group flex items-start gap-2.5 px-3.5 py-2.5 transition-colors',
          !suppressHover && 'hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/60'
        )}
      >
        <div
          className={cn(
            'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md',
            isOverdue
              ? 'bg-[#FEE2E2] text-[#DC2626] dark:bg-[#7F1D1D]/50 dark:text-[#FCA5A5]'
              : 'bg-[#FDF1EC] text-[#C94B26] dark:bg-[#431A0F]/60 dark:text-[#F07C56]'
          )}
        >
          <Send className="h-2.5 w-2.5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <span
              className={cn(
                'truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]',
                !suppressHover && 'group-hover:text-[#C94B26] dark:group-hover:text-[#F6A082]'
              )}
            >
              {variant.title || post.title}
            </span>
            <span
              className={cn(
                'shrink-0 text-[12px] font-medium tabular-nums pt-0.5',
                isOverdue
                  ? 'text-[#DC2626] dark:text-[#F87171]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              )}
            >
              {timeText}
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {lang === 'zh' ? spec.nativeName : spec.name}
            </span>
            <span className={VARIANT_STATUS_TONE[variant.status]}>
              {t.variantStatus[variant.status]}
            </span>
            {needsAiLabel && (
              <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                {t.notifications.aiLabelDue}
              </span>
            )}
          </div>
        </div>
      </Link>
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          totalCount > 0
            ? `${t.notifications.title} (${totalCount})`
            : t.notifications.title
        }
        title={t.notifications.title}
        className={cn(
          'relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#52525B] transition-colors cursor-pointer hover:bg-[#F0EEEA] hover:text-[#18181B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C94B26]/40 dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]',
          open && 'bg-[#F0EEEA] text-[#18181B] dark:bg-[#27272A] dark:text-[#F4F4F5]'
        )}
      >
        <Bell className="h-[18px] w-[18px]" />
        {totalCount > 0 && (
          <span
            className={cn(
              'absolute -right-0.5 -top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 text-[11.5px] font-semibold leading-none text-white ring-2 ring-white dark:ring-[#121215] tabular-nums',
              hasOverdue
                ? 'bg-[#DC2626] dark:bg-[#EF4444]'
                : 'bg-[#C94B26] dark:bg-[#D95833]'
            )}
          >
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.notifications.title}
          className="fixed inset-x-3 top-16 z-50 mt-1.5 overflow-hidden rounded-xl border border-[#E6E4E0] bg-white shadow-xl shadow-[#18181B]/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[360px] dark:border-[#27272A] dark:bg-[#121215] dark:shadow-black/40"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#E6E4E0] px-3.5 py-2.5 dark:border-[#27272A]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                <h3 className="truncate text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {t.notifications.title}
                </h3>
              </div>
              <p className="mt-0.5 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                {todayLabel}
                {totalCount > 0 && (
                  <>
                    {' · '}
                    {totalCount} {t.notifications.pendingSuffix}
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Content */}
          {isLoading ? (
            <div className="px-6 py-8 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              …
            </div>
          ) : totalCount === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-8 text-center">
              <CheckCircle2 className="h-8 w-8 text-[#16A34A] dark:text-[#4ADE80]" />
              <p className="mt-2.5 text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                {t.notifications.emptyTitle}
              </p>
              <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {t.notifications.emptyDesc}
              </p>
            </div>
          ) : (
            <div
              onPointerMove={handleListPointerMove}
              onPointerLeave={clearSuppressHover}
              className="max-h-[min(380px,60vh)] overflow-y-auto divide-y divide-[#F0EEEA] dark:divide-[#27272A]/70"
            >
              {overdueEntries.length > 0 && (
                <div>
                  <div className="sticky top-0 flex items-center justify-between border-b border-[#FEE2E2] bg-[#FEF2F2]/90 px-3.5 py-1.5 text-[12px] font-semibold text-[#B91C1C] backdrop-blur-xs dark:border-[#7F1D1D]/50 dark:bg-[#450A0A]/70 dark:text-[#FCA5A5]">
                    <span>{t.notifications.overdueSection}</span>
                    <span className="tabular-nums">{overdueEntries.length}</span>
                  </div>
                  <div className="divide-y divide-[#F0EEEA] dark:divide-[#27272A]/70">
                    {overdueEntries.map(renderEntry)}
                  </div>
                </div>
              )}

              {todayEntries.length > 0 && (
                <div>
                  {hasMultipleSections && (
                    <div className="sticky top-0 flex items-center justify-between border-b border-[#E6E4E0] bg-[#FAF9F7]/95 px-3.5 py-1.5 text-[12px] font-semibold text-[#52525B] backdrop-blur-xs dark:border-[#27272A] dark:bg-[#161619]/95 dark:text-[#A1A1AA]">
                      <span>{t.notifications.todaySection}</span>
                      <span className="tabular-nums">{todayEntries.length}</span>
                    </div>
                  )}
                  <div className="divide-y divide-[#F0EEEA] dark:divide-[#27272A]/70">
                    {todayEntries.map(renderEntry)}
                  </div>
                </div>
              )}

              {overduePostEntries.length > 0 && (
                <div>
                  <div className="sticky top-0 flex items-center justify-between border-b border-[#FEE2E2] bg-[#FEF2F2]/90 px-3.5 py-1.5 text-[12px] font-semibold text-[#B91C1C] backdrop-blur-xs dark:border-[#7F1D1D]/50 dark:bg-[#450A0A]/70 dark:text-[#FCA5A5]">
                    <span>{t.notifications.postsOverdueSection}</span>
                    <span className="tabular-nums">{overduePostEntries.length}</span>
                  </div>
                  <div className="divide-y divide-[#F0EEEA] dark:divide-[#27272A]/70">
                    {overduePostEntries.map(renderPostEntry)}
                  </div>
                </div>
              )}

              {todayPostEntries.length > 0 && (
                <div>
                  <div className="sticky top-0 flex items-center justify-between border-b border-[#E6E4E0] bg-[#FAF9F7]/95 px-3.5 py-1.5 text-[12px] font-semibold text-[#52525B] backdrop-blur-xs dark:border-[#27272A] dark:bg-[#161619]/95 dark:text-[#A1A1AA]">
                    <span>{t.notifications.postsTodaySection}</span>
                    <span className="tabular-nums">{todayPostEntries.length}</span>
                  </div>
                  <div className="divide-y divide-[#F0EEEA] dark:divide-[#27272A]/70">
                    {todayPostEntries.map(renderPostEntry)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 border-t border-[#E6E4E0] bg-[#FAF9F7] px-3.5 py-2 dark:border-[#27272A] dark:bg-[#0B1220]">
            <Link
              to="/tasks"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] transition-colors hover:text-[#B03E1E] dark:text-[#F07C56] dark:hover:text-[#F6A082]"
            >
              <span>{t.notifications.viewAllTasks}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/posts"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#52525B] transition-colors hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
            >
              <span>{t.notifications.viewAllPosts}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
