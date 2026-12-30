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
  type TaskStatus,
  type WorkTask,
} from '@/src/lib/schemas';
import {
  formatRepeatSummary,
  resolveEffectiveTaskDueAt,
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
import { Pagination, usePagination } from '@/src/components/Pagination';
import { Button, LoadingSkeleton, PageHeader, Select, Surface } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { TaskFormModal } from '@/src/components/TaskFormModal';

const col = createColumnHelper<WorkTask>();

export function TasksPage({ initialTaskId }: { initialTaskId?: string } = {}) {
  const { lang, t } = useI18n();
  const { data, isLoading, updateTask, deleteTask, notify } = useWorkspace();
  const [scope, setScope] = useState<'open' | 'finished'>('open');
  const [view, setView] = useState<'table' | 'board'>('table');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'project' | 'content' | 'personal' | 'admin'>('all');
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

  const openCreateModal = useCallback(() => {
    setEditingTask(null);
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((task: WorkTask) => {
    setEditingTask(task);
    setModalOpen(true);
  }, []);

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
        if (categoryFilter === 'project') {
          return task.category === 'Build' || task.category === 'Launch';
        }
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
                  : 'border-[#A1A1AA] text-transparent hover:border-[#C94B26]'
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
                  'font-medium text-[#18181B] dark:text-[#F4F4F5]',
                  task.status === 'done' && 'line-through opacity-55'
                )}
              >
                {task.title}
              </div>
              {(linkedPost || repeatSummary) && (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                  {repeatSummary && (
                    <span className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA]">
                      <Repeat className="h-3 w-3 text-[#C94B26] dark:text-[#F07C56]" />
                      {repeatSummary}
                    </span>
                  )}
                  {linkedPost && (
                    <Link
                      to="/posts/$postId"
                      params={{ postId: linkedPost.id }}
                      className="text-[#C94B26] hover:underline dark:text-[#F07C56]"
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
          <span className="text-xs text-[#52525B] dark:text-[#D4D4D8] whitespace-nowrap">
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
                p === 'low' && 'text-[#71717A] dark:text-[#A1A1AA]'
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
            <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap">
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
              className="rounded p-1 text-[#A1A1AA] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteTask(info.row.original)}
              aria-label={lang === 'zh' ? '删除任务' : 'Delete task'}
              className="rounded p-1 text-[#A1A1AA] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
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
            <div className="flex items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
              <button
                type="button"
                onClick={() => setScope('open')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                  scope === 'open'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
                )}
              >
                {t.tasks.tabOpen}
                <span className="font-mono text-[12px] opacity-65 tabular-nums">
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
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
                )}
              >
                {t.tasks.tabFinished}
                <span className="font-mono text-[12px] opacity-65 tabular-nums">
                  {finishedTasksInTimeframe.length}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
              {(
                [
                  { id: 'all', label: t.common.all },
                  { id: 'project', label: t.tasks.filterProject },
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
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {scope === 'open' && (
            <div className="flex w-fit items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
              {(['table', 'board'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap',
                    view === v
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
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
          <div className="flex w-fit flex-wrap items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
            {timeframeOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTimeframe(opt.value)}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                  timeframe === opt.value
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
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
          <div className="inline-flex items-center gap-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <Calendar className="h-3.5 w-3.5" />
            <span>
              {t.overview.showingLabel}:{' '}
              <strong
                className={cn(
                  'font-medium text-[#3F3F46] dark:text-[#E4E4E7]',
                  timeframe === 'custom' && 'font-mono tabular-nums'
                )}
              >
                {activeTimeframeLabel}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton variant="table" count={6} />
      ) : scope === 'finished' || view === 'table' ? (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr
                    key={hg.id}
                    className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]"
                  >
                    {hg.headers.map((header) => (
                      <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                        {header.column.getCanSort() && header.id !== 'toggle' && header.id !== 'actions' ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center gap-1 hover:text-[#18181B] cursor-pointer dark:hover:text-[#FAFAFA]"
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
              <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length}
                      className="px-4 py-10 text-center text-sm text-[#71717A] dark:text-[#A1A1AA]"
                    >
                      {scope === 'open' ? t.tasks.emptyOpen : t.tasks.emptyFinished}
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40">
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
                  <div className="mb-3 flex items-center justify-between border-b border-[#E6E4E0] pb-2.5 dark:border-[#27272A]">
                    <h3 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {t.taskStatus[status]}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-[#71717A]">
                      {columnTasks.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {pagedColumnTasks.map((task) => {
                      const repeatSummary = formatRepeatSummary(task.repeat, lang);
                    return (
                      <div
                        key={task.id}
                        className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 dark:border-[#27272A] dark:bg-[#121215]"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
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
                              className="rounded p-0.5 text-[#A1A1AA] hover:text-[#18181B] cursor-pointer dark:hover:text-[#F4F4F5]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1 text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                          {task.title}
                        </div>
                        {repeatSummary && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-[#52525B] dark:text-[#A1A1AA]">
                            <Repeat className="h-3 w-3 text-[#C94B26] dark:text-[#F07C56]" />
                            {repeatSummary}
                          </div>
                        )}
                        {task.notes && (
                          <p className="mt-1 line-clamp-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                            {task.notes}
                          </p>
                        )}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E6E4E0] pt-2 dark:border-[#27272A]">
                          <span className="font-mono text-[12px] tabular-nums text-[#71717A]">
                            {formatDateTimeInTz(
                              resolveEffectiveTaskDueAt(task, data.timezone),
                              data.timezone
                            )}
                          </span>
                          <Select
                            aria-label="Move task"
                            value={task.status}
                            onChange={(e) => handleTaskStatusChange(task, e.target.value as TaskStatus)}
                            className="py-0.5 px-1.5 text-[12px]"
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
                    <div className="py-6 text-center text-xs text-[#71717A] dark:text-[#71717A]">
                      {t.tasks.emptyCol} {t.taskStatus[status]}
                    </div>
                  )}
                  {columnTasks.length > 0 && pagedColumnTasks.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#71717A] dark:text-[#71717A]">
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

      <TaskFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editingTask={editingTask}
      />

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
