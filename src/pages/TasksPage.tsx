import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Calendar, Check, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import {
  type TaskCategory,
  type TaskPriority,
  type TaskRepeatFrequency,
  type TaskRepeatRule,
  type TaskStatus,
  type WorkTask,
} from '@/src/lib/schemas';
import {
  computeNextRepeatDueAt,
  formatRepeatSummary,
  getTzDateTimeParts,
  isoToZonedInputValue,
  MONDAY_FIRST_WEEKDAYS,
  resolveEffectiveTaskDueAt,
  zonedDateTimeToIso,
  zonedInputValueToIso,
} from '@/src/lib/taskRepeat';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';
import {
  getDefaultCustomRange,
  getPreviousYearMonth,
  getYearMonthInTz,
  isInTimeframe,
  type TimeframeValue,
} from '@/src/lib/timeframe';
import { DateRangePicker, type DateRangeValue } from '@/src/components/DateRangePicker';
import { DateTimePicker } from '@/src/components/DateTimePicker';
import { Pagination, usePagination } from '@/src/components/Pagination';
import { Button, Input, Modal, PageHeader, Select, Surface, Textarea } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';

const col = createColumnHelper<WorkTask>();

const WEEKDAY_BTN_EN: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

const WEEKDAY_BTN_ZH: Record<number, string> = {
  0: '日',
  1: '一',
  2: '二',
  3: '三',
  4: '四',
  5: '五',
  6: '六',
};

const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getDefaultDueInput(timeZone: string): string {
  const parts = getTzDateTimeParts(new Date(), timeZone);
  const iso = zonedDateTimeToIso(parts.year, parts.month, parts.day, 9, 0, timeZone);
  return isoToZonedInputValue(iso, timeZone);
}

function getAnchorPartsFromInput(dueLocal: string, timeZone: string) {
  const iso = zonedInputValueToIso(dueLocal, timeZone);
  const ref = iso ? new Date(iso) : new Date();
  return getTzDateTimeParts(ref, timeZone);
}

export function TasksPage({ initialTaskId }: { initialTaskId?: string } = {}) {
  const { lang, t } = useI18n();
  const { data, addTask, updateTask, deleteTask, notify } = useWorkspace();
  const [scope, setScope] = useState<'open' | 'finished'>('open');
  const [view, setView] = useState<'table' | 'board'>('table');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'content' | 'personal' | 'admin'>('all');
  const [timeframe, setTimeframe] = useState<TimeframeValue>('all');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'dueAt', desc: false }]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<WorkTask | null>(null);
  const [pendingDeleteTask, setPendingDeleteTask] = useState<WorkTask | null>(null);

  const { nowMs, currentYearMonth, defaultCustomRange } = useMemo(() => {
    const now = new Date();
    return {
      nowMs: now.getTime(),
      currentYearMonth: getYearMonthInTz(now, data.timezone),
      defaultCustomRange: getDefaultCustomRange(data.timezone, 30),
    };
  }, [data.timezone]);
  const [customRange, setCustomRange] = useState<DateRangeValue>(defaultCustomRange);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<TaskCategory>('Personal Focus');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [linkedPostId, setLinkedPostId] = useState('');
  const [repeatFrequency, setRepeatFrequency] = useState<TaskRepeatFrequency>('none');
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[]>([1]);
  const [repeatMonthDay, setRepeatMonthDay] = useState<number>(1);
  const [repeatYearMonth, setRepeatYearMonth] = useState<number>(1);
  const [repeatYearDay, setRepeatYearDay] = useState<number>(1);
  const [repeatCustomized, setRepeatCustomized] = useState(false);

  const openCreateModal = useCallback(() => {
    const defaultDue = getDefaultDueInput(data.timezone);
    const anchor = getAnchorPartsFromInput(defaultDue, data.timezone);
    setEditingTask(null);
    setTitle('');
    setNotes('');
    setCategory('Personal Focus');
    setPriority('medium');
    setDueLocal(defaultDue);
    setLinkedPostId('');
    setRepeatFrequency('none');
    setRepeatWeekdays([anchor.weekday]);
    setRepeatMonthDay(anchor.day);
    setRepeatYearMonth(anchor.month);
    setRepeatYearDay(anchor.day);
    setRepeatCustomized(false);
    setModalOpen(true);
  }, [data.timezone]);

  const openEditModal = useCallback(
    (task: WorkTask) => {
      const effectiveDueIso =
        task.status === 'done' ? task.dueAt : resolveEffectiveTaskDueAt(task, data.timezone);
      const dueVal = effectiveDueIso ? isoToZonedInputValue(effectiveDueIso, data.timezone) : '';
      const anchor = dueVal
        ? getAnchorPartsFromInput(dueVal, data.timezone)
        : getTzDateTimeParts(new Date(), data.timezone);
      const freq = task.repeat?.frequency ?? 'none';
      setEditingTask(task);
      setTitle(task.title);
      setNotes(task.notes);
      setCategory(task.category);
      setPriority(task.priority);
      setDueLocal(dueVal);
      setLinkedPostId(task.linkedPostId ?? '');
      setRepeatFrequency(freq);
      setRepeatWeekdays(
        task.repeat?.weekdays && task.repeat.weekdays.length > 0 ? task.repeat.weekdays : [anchor.weekday]
      );
      setRepeatMonthDay(task.repeat?.monthDay ?? anchor.day);
      setRepeatYearMonth(task.repeat?.yearMonth ?? anchor.month);
      setRepeatYearDay(task.repeat?.yearDay ?? anchor.day);
      setRepeatCustomized(freq !== 'none');
      setModalOpen(true);
    },
    [data.timezone]
  );

  const handledInitialTaskRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTaskId) {
      handledInitialTaskRef.current = null;
      return;
    }
    if (handledInitialTaskRef.current === initialTaskId) return;
    const target = data.tasks.find((task) => task.id === initialTaskId);
    if (!target) return;
    handledInitialTaskRef.current = initialTaskId;
    setScope(target.status === 'done' ? 'finished' : 'open');
    openEditModal(target);
  }, [data.tasks, initialTaskId, openEditModal]);

  const handleDueLocalChange = (nextVal: string) => {
    setDueLocal(nextVal);
    if (!repeatCustomized && nextVal) {
      const anchor = getAnchorPartsFromInput(nextVal, data.timezone);
      setRepeatWeekdays([anchor.weekday]);
      setRepeatMonthDay(anchor.day);
      setRepeatYearMonth(anchor.month);
      setRepeatYearDay(anchor.day);
    }
  };

  const toggleWeekday = (wd: number) => {
    setRepeatCustomized(true);
    setRepeatWeekdays((prev) => {
      if (prev.includes(wd)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== wd);
      }
      return [...prev, wd].sort(
        (a, b) => MONDAY_FIRST_WEEKDAYS.indexOf(a as 0) - MONDAY_FIRST_WEEKDAYS.indexOf(b as 0)
      );
    });
  };

  const handleSubmitTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify(lang === 'zh' ? '请输入任务标题' : 'Please enter a task title', 'error');
      return;
    }

    let repeatRule: TaskRepeatRule | undefined;
    if (repeatFrequency === 'weekly') {
      repeatRule = {
        frequency: 'weekly',
        weekdays: repeatWeekdays.length > 0 ? repeatWeekdays : [1],
      };
    } else if (repeatFrequency === 'monthly') {
      repeatRule = {
        frequency: 'monthly',
        monthDay: repeatMonthDay,
      };
    } else if (repeatFrequency === 'yearly') {
      repeatRule = {
        frequency: 'yearly',
        yearMonth: repeatYearMonth,
        yearDay: repeatYearDay,
      };
    }

    let dueAt = dueLocal ? zonedInputValueToIso(dueLocal, data.timezone) : null;
    if (repeatRule) {
      if (!dueAt) {
        // Default repeating tasks without an explicit due date/time to next occurrence at 09:00
        dueAt = computeNextRepeatDueAt(null, repeatRule, data.timezone);
      } else if (repeatRule.frequency === 'weekly' && repeatRule.weekdays && repeatRule.weekdays.length > 0) {
        const pickedParts = getTzDateTimeParts(new Date(dueAt), data.timezone);
        if (!repeatRule.weekdays.includes(pickedParts.weekday)) {
          dueAt = computeNextRepeatDueAt(dueAt, repeatRule, data.timezone);
        }
      }
    }

    if (editingTask) {
      updateTask(editingTask.id, {
        title: title.trim(),
        notes: notes.trim(),
        category,
        priority,
        dueAt,
        linkedPostId: linkedPostId || null,
        repeat: repeatRule,
      });
      notify(lang === 'zh' ? '任务已更新' : 'Task updated', 'success');
    } else {
      addTask({
        title: title.trim(),
        notes: notes.trim(),
        category,
        priority,
        status: 'todo',
        dueAt,
        linkedPostId: linkedPostId || null,
        repeat: repeatRule,
      });
    }
    setModalOpen(false);
  };

  const handleTaskStatusChange = useCallback(
    (task: WorkTask, nextStatus: TaskStatus) => {
      const res = updateTask(task.id, { status: nextStatus });
      if (res.rolledOver && res.nextDueAt) {
        const nextLabel = formatDateTimeInTz(res.nextDueAt, data.timezone);
        notify(
          lang === 'zh'
            ? `已完成，下次重复已安排至 ${nextLabel}`
            : `Completed — next repeat: ${nextLabel}`,
          'success'
        );
      }
    },
    [data.timezone, lang, notify, updateTask]
  );

  const categoryFilteredTasks = useMemo(
    () =>
      data.tasks.filter((task) => {
        if (categoryFilter === 'all') return true;
        if (categoryFilter === 'content') {
          return (
            task.category === 'Campaign' ||
            task.category === 'Content Review' ||
            task.category === 'Compliance'
          );
        }
        if (categoryFilter === 'personal') return task.category === 'Personal Focus';
        return task.category === 'Admin';
      }),
    [categoryFilter, data.tasks]
  );

  const openTasksInTimeframe = useMemo(
    () =>
      categoryFilteredTasks.filter((task) => {
        if (task.status === 'done') return false;
        const refIso = task.dueAt || task.updatedAt || task.createdAt;
        return isInTimeframe(refIso, timeframe, nowMs, currentYearMonth, data.timezone, true, customRange);
      }),
    [categoryFilteredTasks, currentYearMonth, customRange, data.timezone, nowMs, timeframe]
  );

  const finishedTasksInTimeframe = useMemo(
    () =>
      categoryFilteredTasks
        .filter((task) => {
          if (task.status !== 'done') return false;
          const refIso = task.completedAt || task.updatedAt || task.dueAt || task.createdAt;
          return isInTimeframe(refIso, timeframe, nowMs, currentYearMonth, data.timezone, false, customRange);
        })
        .sort((a, b) => {
          const ta = new Date(a.completedAt || a.updatedAt || 0).getTime() || 0;
          const tb = new Date(b.completedAt || b.updatedAt || 0).getTime() || 0;
          return tb - ta;
        }),
    [categoryFilteredTasks, currentYearMonth, customRange, data.timezone, nowMs, timeframe]
  );

  const filteredTasks = scope === 'open' ? openTasksInTimeframe : finishedTasksInTimeframe;

  const boardTodoTasks = useMemo(
    () => openTasksInTimeframe.filter((task) => task.status === 'todo'),
    [openTasksInTimeframe]
  );
  const boardInProgressTasks = useMemo(
    () => openTasksInTimeframe.filter((task) => task.status === 'in_progress'),
    [openTasksInTimeframe]
  );
  const isBoardView = scope === 'open' && view === 'board';
  const paginationTotal = isBoardView
    ? Math.max(boardTodoTasks.length, boardInProgressTasks.length)
    : filteredTasks.length;

  const pagination = usePagination(paginationTotal, {
    defaultPageSize: 20,
    resetKey: `${scope}|${view}|${categoryFilter}|${timeframe}|${customRange.start}|${customRange.end}`,
  });

  const timeframeOptions: { value: Exclude<TimeframeValue, 'custom'>; label: string }[] = [
    { value: 'all', label: t.overview.filterAll },
    { value: '7d', label: t.overview.filter7d },
    { value: 'last_week', label: t.tasks.filterLastWeek },
    { value: '30d', label: t.overview.filter30d },
    { value: 'month', label: t.overview.filterMonth },
    { value: 'last_month', label: t.tasks.filterLastMonth },
  ];

  const activeTimeframeLabel = useMemo(() => {
    if (timeframe === 'custom') {
      return `${customRange.start} – ${customRange.end}`;
    }
    if (timeframe === 'month') return `${t.overview.filterMonth} (${currentYearMonth})`;
    if (timeframe === 'last_month') {
      return `${t.tasks.filterLastMonth} (${getPreviousYearMonth(currentYearMonth)})`;
    }
    return timeframeOptions.find((o) => o.value === timeframe)?.label ?? t.overview.filterAll;
  }, [currentYearMonth, customRange.end, customRange.start, timeframe, t]);

  const columns = useMemo(
    () => [
      col.display({
        id: 'toggle',
        header: '',
        cell: (info) => {
          const task = info.row.original;
          const isDone = task.status === 'done';
          return (
            <button
              type="button"
              onClick={() => handleTaskStatusChange(task, isDone ? 'todo' : 'done')}
              aria-label={isDone ? 'Reopen task' : 'Complete task'}
              className={cn(
                'flex h-4.5 w-4.5 items-center justify-center rounded border cursor-pointer transition-colors',
                isDone
                  ? 'border-[#15803D] bg-[#15803D] text-white'
                  : 'border-[#98A2B3] text-transparent hover:border-[#1D4ED8]'
              )}
            >
              <Check className="h-3 w-3" />
            </button>
          );
        },
      }),
      col.accessor('title', {
        header: t.tasks.colTask,
        cell: (info) => {
          const task = info.row.original;
          const linkedPost = task.linkedPostId
            ? data.posts.find((p) => p.id === task.linkedPostId)
            : undefined;
          const repeatSummary = formatRepeatSummary(task.repeat, lang);
          return (
            <div className="min-w-[240px]">
              <div
                className={cn(
                  'font-medium text-[#101828] dark:text-[#F1F5F9]',
                  task.status === 'done' && 'line-through opacity-55'
                )}
              >
                {task.title}
              </div>
              {(linkedPost || repeatSummary) && (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                  {repeatSummary && (
                    <span className="inline-flex items-center gap-1 text-[#475467] dark:text-[#94A3B8]">
                      <Repeat className="h-3 w-3 text-[#1D4ED8] dark:text-[#60A5FA]" />
                      {repeatSummary}
                    </span>
                  )}
                  {linkedPost && (
                    <Link
                      to="/posts/$postId"
                      params={{ postId: linkedPost.id }}
                      className="text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
                    >
                      {t.tasks.linked} {linkedPost.title}
                    </Link>
                  )}
                </div>
              )}
            </div>
          );
        },
      }),
      col.accessor('category', {
        header: t.tasks.colCategory,
        cell: (info) => (
          <span className="text-xs text-[#475467] dark:text-[#CBD5E1] whitespace-nowrap">
            {t.taskCategory[info.getValue()]}
          </span>
        ),
      }),
      col.accessor('priority', {
        header: t.tasks.colPriority,
        cell: (info) => {
          const p = info.getValue();
          return (
            <span
              className={cn(
                'text-xs font-medium capitalize',
                p === 'high' && 'text-[#B91C1C] dark:text-[#F87171]',
                p === 'medium' && 'text-[#B45309] dark:text-[#FBBF24]',
                p === 'low' && 'text-[#667085] dark:text-[#94A3B8]'
              )}
            >
              {t.taskPriority[p]}
            </span>
          );
        },
      }),
      col.accessor('status', {
        header: t.tasks.colStatus,
        cell: (info) => {
          const task = info.row.original;
          return (
            <Select
              aria-label="Task status"
              value={task.status}
              onChange={(e) => handleTaskStatusChange(task, e.target.value as TaskStatus)}
              className="py-1 text-xs"
            >
              <option value="todo">{t.taskStatus.todo}</option>
              <option value="in_progress">{t.taskStatus.in_progress}</option>
              <option value="done">{t.taskStatus.done}</option>
            </Select>
          );
        },
      }),
      col.accessor(
        (task) =>
          scope === 'finished'
            ? task.completedAt || task.updatedAt || task.dueAt
            : resolveEffectiveTaskDueAt(task, data.timezone),
        {
          id: 'dueAt',
          header: scope === 'finished' ? t.tasks.colCompleted : t.tasks.colDue,
          cell: (info) => (
            <span className="font-mono text-xs tabular-nums text-[#475467] dark:text-[#94A3B8] whitespace-nowrap">
              {formatDateTimeInTz(info.getValue(), data.timezone)}
            </span>
          ),
        }
      ),
      col.display({
        id: 'actions',
        header: '',
        cell: (info) => (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => openEditModal(info.row.original)}
              aria-label={lang === 'zh' ? '编辑任务' : 'Edit task'}
              className="rounded p-1 text-[#98A2B3] hover:bg-[#F2F4F7] hover:text-[#101828] cursor-pointer dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteTask(info.row.original)}
              aria-label={lang === 'zh' ? '删除任务' : 'Delete task'}
              className="rounded p-1 text-[#98A2B3] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ),
      }),
    ],
    [data.posts, data.timezone, handleTaskStatusChange, lang, openEditModal, scope, t]
  );

  const table = useReactTable({
    data: filteredTasks,
    columns,
    state: {
      sorting,
      pagination: {
        pageIndex: pagination.page - 1,
        pageSize: pagination.pageSize,
      },
    },
    autoResetPageIndex: false,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.tasks.title}
        description={t.tasks.desc}
        actions={
          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5" />
            {t.tasks.newTask}
          </Button>
        }
      />

      <div className="space-y-3">
        {/* Open / Finished viewer toggle + Category + List/Board */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
              <button
                type="button"
                onClick={() => setScope('open')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                  scope === 'open'
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
                )}
              >
                {t.tasks.tabOpen}
                <span className="font-mono text-[11px] opacity-65 tabular-nums">
                  {openTasksInTimeframe.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('finished');
                  setView('table');
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                  scope === 'finished'
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
                )}
              >
                {t.tasks.tabFinished}
                <span className="font-mono text-[11px] opacity-65 tabular-nums">
                  {finishedTasksInTimeframe.length}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
              {(
                [
                  { id: 'all', label: t.common.all },
                  { id: 'content', label: t.tasks.filterContent },
                  { id: 'personal', label: t.taskCategory['Personal Focus'] },
                  { id: 'admin', label: t.taskCategory.Admin },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                    categoryFilter === tab.id
                      ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                      : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {scope === 'open' && (
            <div className="flex w-fit items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
              {(['table', 'board'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap',
                    view === v
                      ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                      : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
                  )}
                >
                  {v === 'table' ? t.tasks.listTable : t.tasks.statusBoard}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Shared Time Filter Bar (applies to both Open and Finished viewers) */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex w-fit flex-wrap items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
            {timeframeOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTimeframe(opt.value)}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                  timeframe === opt.value
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                )}
              >
                {opt.label}
              </button>
            ))}
            <DateRangePicker
              active={timeframe === 'custom'}
              value={customRange}
              onApply={(next) => {
                setCustomRange(next);
                setTimeframe('custom');
              }}
            />
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-[#667085] dark:text-[#94A3B8]">
            <Calendar className="h-3.5 w-3.5" />
            <span>
              {t.overview.showingLabel}:{' '}
              <strong
                className={cn(
                  'font-medium text-[#344054] dark:text-[#E2E8F0]',
                  timeframe === 'custom' && 'font-mono tabular-nums'
                )}
              >
                {activeTimeframeLabel}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {scope === 'finished' || view === 'table' ? (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr
                    key={hg.id}
                    className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]"
                  >
                    {hg.headers.map((header) => (
                      <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                        {header.column.getCanSort() && header.id !== 'toggle' && header.id !== 'actions' ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer dark:hover:text-[#F8FAFC]"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <ArrowUpDown className="h-3 w-3 opacity-60" />
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length}
                      className="px-4 py-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]"
                    >
                      {scope === 'open' ? t.tasks.emptyOpen : t.tasks.emptyFinished}
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40">
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-3 align-middle">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            variant="embedded"
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={filteredTasks.length}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </Surface>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(['todo', 'in_progress'] as const).map((status) => {
              const columnTasks = status === 'todo' ? boardTodoTasks : boardInProgressTasks;
              const pagedColumnTasks = columnTasks.slice(pagination.startIndex, pagination.endIndex);
              return (
                <Surface key={status} className="flex flex-col p-4">
                  <div className="mb-3 flex items-center justify-between border-b border-[#E4E7EC] pb-2.5 dark:border-[#1E293B]">
                    <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                      {t.taskStatus[status]}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-[#667085]">
                      {columnTasks.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {pagedColumnTasks.map((task) => {
                      const repeatSummary = formatRepeatSummary(task.repeat, lang);
                    return (
                      <div
                        key={task.id}
                        className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3 dark:border-[#1E293B] dark:bg-[#0F172A]"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                          <span>{t.taskCategory[task.category]}</span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={cn(
                                'capitalize font-medium',
                                task.priority === 'high' && 'text-[#B91C1C] dark:text-[#F87171]',
                                task.priority === 'medium' && 'text-[#B45309] dark:text-[#FBBF24]'
                              )}
                            >
                              {t.taskPriority[task.priority]}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditModal(task)}
                              aria-label={lang === 'zh' ? '编辑任务' : 'Edit task'}
                              className="rounded p-0.5 text-[#98A2B3] hover:text-[#101828] cursor-pointer dark:hover:text-[#F1F5F9]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1 text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                          {task.title}
                        </div>
                        {repeatSummary && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#475467] dark:text-[#94A3B8]">
                            <Repeat className="h-3 w-3 text-[#1D4ED8] dark:text-[#60A5FA]" />
                            {repeatSummary}
                          </div>
                        )}
                        {task.notes && (
                          <p className="mt-1 line-clamp-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                            {task.notes}
                          </p>
                        )}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E4E7EC] pt-2 dark:border-[#1E293B]">
                          <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                            {formatDateTimeInTz(
                              resolveEffectiveTaskDueAt(task, data.timezone),
                              data.timezone
                            )}
                          </span>
                          <Select
                            aria-label="Move task"
                            value={task.status}
                            onChange={(e) => handleTaskStatusChange(task, e.target.value as TaskStatus)}
                            className="py-0.5 px-1.5 text-[11px]"
                          >
                            <option value="todo">{t.taskStatus.todo}</option>
                            <option value="in_progress">{t.taskStatus.in_progress}</option>
                            <option value="done">{t.taskStatus.done}</option>
                          </Select>
                        </div>
                      </div>
                    );
                  })}
                  {columnTasks.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#667085] dark:text-[#64748B]">
                      {t.tasks.emptyCol} {t.taskStatus[status]}
                    </div>
                  )}
                  {columnTasks.length > 0 && pagedColumnTasks.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#667085] dark:text-[#64748B]">
                      {lang === 'zh' ? '当前页此列无任务' : 'No tasks in this column on this page'}
                    </div>
                  )}
                </div>
              </Surface>
            );
          })}
          </div>
          {openTasksInTimeframe.length > 0 && (
            <Pagination
              variant="standalone"
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={paginationTotal}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              summaryOverride={
                lang === 'zh'
                  ? `第 ${pagination.page} / ${pagination.totalPages} 页 · 每列最多 ${pagination.pageSize} 条 · 共 ${openTasksInTimeframe.length} 条待办`
                  : `Page ${pagination.page} of ${pagination.totalPages} · up to ${pagination.pageSize} per column · ${openTasksInTimeframe.length} open tasks`
              }
            />
          )}
        </div>
      )}

      {/* Add / Edit Task Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTask ? t.tasks.editTaskTitle : t.tasks.addTaskTitle}
        description={editingTask ? t.tasks.editTaskDesc : t.tasks.addTaskDesc}
      >
        <form onSubmit={handleSubmitTask} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.tasks.taskTitle}
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={lang === 'zh' ? '例如：每周内容数据复盘' : 'e.g. Weekly content metrics review'}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.tasks.colCategory}
              </label>
              <Select
                className="w-full"
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
              >
                <option value="Personal Focus">{t.taskCategory['Personal Focus']}</option>
                <option value="Campaign">{t.taskCategory.Campaign}</option>
                <option value="Content Review">{t.taskCategory['Content Review']}</option>
                <option value="Compliance">{t.taskCategory.Compliance}</option>
                <option value="Admin">{t.taskCategory.Admin}</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.tasks.colPriority}
              </label>
              <Select
                className="w-full"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                <option value="high">{t.common.high}</option>
                <option value="medium">{t.common.medium}</option>
                <option value="low">{t.common.low}</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.tasks.dueDateTime}
              </label>
              <DateTimePicker
                value={dueLocal}
                onChange={handleDueLocalChange}
                ariaLabel={t.tasks.dueDateTime}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.tasks.linkToPost}
              </label>
              <Select
                className="w-full"
                value={linkedPostId}
                onChange={(e) => setLinkedPostId(e.target.value)}
              >
                <option value="">{t.common.none}</option>
                {data.posts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Repeat Schedule */}
          <div className="space-y-3 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.tasks.repeatLabel}
              </label>
              <Select
                className="w-full"
                value={repeatFrequency}
                onChange={(e) => setRepeatFrequency(e.target.value as TaskRepeatFrequency)}
              >
                <option value="none">{t.tasks.repeatNone}</option>
                <option value="weekly">{t.tasks.repeatWeekly}</option>
                <option value="monthly">{t.tasks.repeatMonthly}</option>
                <option value="yearly">{t.tasks.repeatYearly}</option>
              </Select>
            </div>

            {repeatFrequency === 'weekly' && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.tasks.repeatWeekdaysLabel}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {MONDAY_FIRST_WEEKDAYS.map((wd) => {
                    const active = repeatWeekdays.includes(wd);
                    return (
                      <button
                        key={wd}
                        type="button"
                        onClick={() => toggleWeekday(wd)}
                        aria-pressed={active}
                        className={cn(
                          'rounded-md border py-1.5 text-xs font-medium transition-colors cursor-pointer',
                          active
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-[#D0D5DD] bg-white text-[#475467] hover:bg-[#F2F4F7] dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]'
                        )}
                      >
                        {lang === 'zh' ? WEEKDAY_BTN_ZH[wd] : WEEKDAY_BTN_EN[wd]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {repeatFrequency === 'monthly' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.tasks.repeatMonthDayLabel}
                </label>
                <Select
                  className="w-full"
                  value={String(repeatMonthDay)}
                  onChange={(e) => {
                    setRepeatCustomized(true);
                    setRepeatMonthDay(Number(e.target.value));
                  }}
                >
                  {Array.from({ length: 31 }, (_, idx) => idx + 1).map((dayNum) => (
                    <option key={dayNum} value={String(dayNum)}>
                      {lang === 'zh' ? `${dayNum} 日` : `Day ${dayNum}`}
                    </option>
                  ))}
                </Select>
                {repeatMonthDay >= 29 && (
                  <p className="mt-1 text-[11px] text-[#667085] dark:text-[#94A3B8]">
                    {t.tasks.repeatMonthDayHint}
                  </p>
                )}
              </div>
            )}

            {repeatFrequency === 'yearly' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.repeatYearMonthLabel}
                  </label>
                  <Select
                    className="w-full"
                    value={String(repeatYearMonth)}
                    onChange={(e) => {
                      setRepeatCustomized(true);
                      setRepeatYearMonth(Number(e.target.value));
                    }}
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((mNum) => (
                      <option key={mNum} value={String(mNum)}>
                        {lang === 'zh' ? `${mNum} 月` : MONTH_NAMES_EN[mNum - 1]}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.repeatYearDayLabel}
                  </label>
                  <Select
                    className="w-full"
                    value={String(repeatYearDay)}
                    onChange={(e) => {
                      setRepeatCustomized(true);
                      setRepeatYearDay(Number(e.target.value));
                    }}
                  >
                    {Array.from({ length: 31 }, (_, idx) => idx + 1).map((dNum) => (
                      <option key={dNum} value={String(dNum)}>
                        {lang === 'zh' ? `${dNum} 日` : String(dNum)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}

            {repeatFrequency !== 'none' && (
              <p className="text-[11px] text-[#667085] dark:text-[#94A3B8]">
                {t.tasks.repeatAutoHint}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.tasks.notes}
            </label>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={lang === 'zh' ? '补充背景、链接或核对清单...' : 'Context, links, or checklist details...'}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary">
              {editingTask ? t.tasks.saveTask : t.tasks.newTask}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(pendingDeleteTask)}
        onClose={() => setPendingDeleteTask(null)}
        onConfirm={() => {
          if (pendingDeleteTask) {
            deleteTask(pendingDeleteTask.id);
          }
          setPendingDeleteTask(null);
        }}
        title={lang === 'zh' ? '确认删除任务？' : 'Delete task?'}
        description={
          pendingDeleteTask
            ? lang === 'zh'
              ? `确定要删除任务“${pendingDeleteTask.title}”吗？此操作无法撤销。`
              : `Are you sure you want to delete "${pendingDeleteTask.title}"? This cannot be undone.`
            : ''
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
      />
    </div>
  );
}
