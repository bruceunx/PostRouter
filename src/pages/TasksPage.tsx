import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useForm } from '@tanstack/react-form';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Check, Plus, Trash2 } from 'lucide-react';
import {
  type TaskCategory,
  type TaskPriority,
  type TaskStatus,
  type WorkTask,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, Input, Modal, PageHeader, Select, Surface, Textarea } from '@/src/components/ui';

const col = createColumnHelper<WorkTask>();

export function TasksPage() {
  const { lang, t } = useI18n();
  const { data, addTask, updateTask, deleteTask, notify } = useWorkspace();
  const [view, setView] = useState<'table' | 'board'>('table');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'content' | 'personal' | 'admin'>('all');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'dueAt', desc: false }]);
  const [modalOpen, setModalOpen] = useState(false);

  const form = useForm({
    defaultValues: {
      title: '',
      notes: '',
      category: 'Personal Focus' as TaskCategory,
      priority: 'medium' as TaskPriority,
      dueLocal: '2026-12-21T16:00',
      linkedPostId: '',
    },
    onSubmit: async ({ value }) => {
      if (!value.title.trim()) {
        notify('Please enter a task title', 'error');
        return;
      }
      addTask({
        title: value.title.trim(),
        notes: value.notes.trim(),
        category: value.category,
        priority: value.priority,
        status: 'todo',
        dueAt: value.dueLocal ? new Date(value.dueLocal).toISOString() : null,
        linkedPostId: value.linkedPostId || null,
      });
      form.reset();
      setModalOpen(false);
    },
  });

  const filteredTasks = useMemo(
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
              onClick={() =>
                updateTask(task.id, { status: isDone ? 'todo' : 'done' })
              }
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
              {linkedPost && (
                <Link
                  to="/posts/$postId"
                  params={{ postId: linkedPost.id }}
                  className="mt-0.5 inline-block text-xs text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
                >
                  {t.tasks.linked} {linkedPost.title}
                </Link>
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
              onChange={(e) => updateTask(task.id, { status: e.target.value as TaskStatus })}
              className="py-1 text-xs"
            >
              <option value="todo">{t.taskStatus.todo}</option>
              <option value="in_progress">{t.taskStatus.in_progress}</option>
              <option value="done">{t.taskStatus.done}</option>
            </Select>
          );
        },
      }),
      col.accessor('dueAt', {
        header: t.tasks.colDue,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-[#475467] dark:text-[#94A3B8] whitespace-nowrap">
            {formatDateTimeInTz(info.getValue(), data.timezone)}
          </span>
        ),
      }),
      col.display({
        id: 'actions',
        header: '',
        cell: (info) => (
          <button
            type="button"
            onClick={() => deleteTask(info.row.original.id)}
            aria-label="Delete task"
            className="rounded p-1 text-[#98A2B3] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ),
      }),
    ],
    [data.posts, data.timezone, deleteTask, t, updateTask]
  );

  const table = useReactTable({
    data: filteredTasks,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.tasks.title}
        description={t.tasks.desc}
        actions={
          <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            {t.tasks.newTask}
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
          {(
            [
              { id: 'all', label: t.common.all },
              { id: 'content', label: t.taskCategory.Campaign },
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

        <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
          {(['table', 'board'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                view === v
                  ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                  : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
              )}
            >
              {v === 'table' ? t.tasks.listTable : t.tasks.statusBoard}
            </button>
          ))}
        </div>
      </div>

      {view === 'table' ? (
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
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(['todo', 'in_progress', 'done'] as const).map((status) => {
            const columnTasks = filteredTasks.filter((t) => t.status === status);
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
                  {columnTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3 dark:border-[#1E293B] dark:bg-[#0F172A]"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                        <span>{t.taskCategory[task.category]}</span>
                        <span
                          className={cn(
                            'capitalize font-medium',
                            task.priority === 'high' && 'text-[#B91C1C] dark:text-[#F87171]',
                            task.priority === 'medium' && 'text-[#B45309] dark:text-[#FBBF24]'
                          )}
                        >
                          {t.taskPriority[task.priority]}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {task.title}
                      </div>
                      {task.notes && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                          {task.notes}
                        </p>
                      )}
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E4E7EC] pt-2 dark:border-[#1E293B]">
                        <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                          {formatDateTimeInTz(task.dueAt, data.timezone)}
                        </span>
                        <Select
                          aria-label="Move task"
                          value={task.status}
                          onChange={(e) => updateTask(task.id, { status: e.target.value as TaskStatus })}
                          className="py-0.5 px-1.5 text-[11px]"
                        >
                          <option value="todo">{t.taskStatus.todo}</option>
                          <option value="in_progress">{t.taskStatus.in_progress}</option>
                          <option value="done">{t.taskStatus.done}</option>
                        </Select>
                      </div>
                    </div>
                  ))}
                  {columnTasks.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#667085] dark:text-[#64748B]">
                      {t.tasks.emptyCol} {t.taskStatus[status]}
                    </div>
                  )}
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* New Task Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t.tasks.addTaskTitle}
        description={t.tasks.addTaskDesc}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            form.handleSubmit();
          }}
          className="space-y-4"
        >
          <form.Field name="title">
            {(field) => (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.tasks.taskTitle}
                </label>
                <Input
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder={lang === 'zh' ? '例如：核对抖音前5秒AI标识片头' : 'e.g. Confirm Douyin 5s AI notice clip'}
                  required
                />
              </div>
            )}
          </form.Field>
          <div className="grid grid-cols-2 gap-3">
            <form.Field name="category">
              {(field) => (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.colCategory}
                  </label>
                  <Select
                    className="w-full"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value as TaskCategory)}
                  >
                    <option value="Personal Focus">{t.taskCategory['Personal Focus']}</option>
                    <option value="Campaign">{t.taskCategory.Campaign}</option>
                    <option value="Admin">{t.taskCategory.Admin}</option>
                  </Select>
                </div>
              )}
            </form.Field>
            <form.Field name="priority">
              {(field) => (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.colPriority}
                  </label>
                  <Select
                    className="w-full"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value as TaskPriority)}
                  >
                    <option value="high">{t.common.high}</option>
                    <option value="medium">{t.common.medium}</option>
                    <option value="low">{t.common.low}</option>
                  </Select>
                </div>
              )}
            </form.Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <form.Field name="dueLocal">
              {(field) => (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.dueDateTime}
                  </label>
                  <Input
                    type="datetime-local"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </div>
              )}
            </form.Field>
            <form.Field name="linkedPostId">
              {(field) => (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.tasks.linkToPost}
                  </label>
                  <Select
                    className="w-full"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  >
                    <option value="">{t.common.none}</option>
                    {data.posts.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </Select>
                </div>
              )}
            </form.Field>
          </div>
          <form.Field name="notes">
            {(field) => (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.tasks.notes}
                </label>
                <Textarea
                  rows={3}
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder={lang === 'zh' ? '补充背景、链接或核对清单...' : 'Context, links, or checklist details...'}
                />
              </div>
            )}
          </form.Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>{t.common.cancel}</Button>
            <Button type="submit" variant="primary">{t.tasks.newTask}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
