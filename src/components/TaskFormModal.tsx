import { useEffect, useState } from 'react';
import {
  PRIMARY_TASK_CATEGORIES,
  type TaskCategory,
  type TaskPriority,
  type TaskRepeatFrequency,
  type TaskRepeatRule,
  type WorkTask,
} from '@/src/lib/schemas';
import {
  computeNextRepeatDueAt,
  getTzDateTimeParts,
  isoToZonedInputValue,
  MONDAY_FIRST_WEEKDAYS,
  resolveEffectiveTaskDueAt,
  zonedDateTimeToIso,
  zonedInputValueToIso,
} from '@/src/lib/taskRepeat';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn } from '@/src/lib/utils';
import { DateTimePicker } from './DateTimePicker';
import { Button, Input, Modal, Select, Textarea } from './ui';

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

const MONTH_NAMES_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function getDefaultDueInput(timeZone: string): string {
  const parts = getTzDateTimeParts(new Date(), timeZone);
  const tomorrow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  const iso = zonedDateTimeToIso(
    tomorrow.getUTCFullYear(),
    tomorrow.getUTCMonth() + 1,
    tomorrow.getUTCDate(),
    9,
    0,
    timeZone
  );
  return isoToZonedInputValue(iso, timeZone);
}

function getAnchorPartsFromInput(dueLocal: string, timeZone: string) {
  const iso = zonedInputValueToIso(dueLocal, timeZone);
  const ref = iso ? new Date(iso) : new Date();
  return getTzDateTimeParts(ref, timeZone);
}

export function TaskFormModal({
  open,
  onClose,
  editingTask,
  defaultProjectId = null,
  defaultCategory = 'Personal Focus',
}: {
  open: boolean;
  onClose: () => void;
  editingTask: WorkTask | null;
  defaultProjectId?: string | null;
  defaultCategory?: TaskCategory;
}) {
  const { lang, t } = useI18n();
  const { data, addTask, updateTask, notify } = useWorkspace();

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<TaskCategory>(defaultCategory);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [linkedPostId, setLinkedPostId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [repeatFrequency, setRepeatFrequency] = useState<TaskRepeatFrequency>('none');
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[]>([1]);
  const [repeatMonthDay, setRepeatMonthDay] = useState<number>(1);
  const [repeatYearMonth, setRepeatYearMonth] = useState<number>(1);
  const [repeatYearDay, setRepeatYearDay] = useState<number>(1);
  const [repeatCustomized, setRepeatCustomized] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (editingTask) {
      const effectiveDueIso =
        editingTask.status === 'done'
          ? editingTask.dueAt
          : resolveEffectiveTaskDueAt(editingTask, data.timezone);
      const dueVal = effectiveDueIso ? isoToZonedInputValue(effectiveDueIso, data.timezone) : '';
      const anchor = dueVal
        ? getAnchorPartsFromInput(dueVal, data.timezone)
        : getTzDateTimeParts(new Date(), data.timezone);
      const freq = editingTask.repeat?.frequency ?? 'none';
      setTitle(editingTask.title);
      setNotes(editingTask.notes);
      setCategory(editingTask.category);
      setPriority(editingTask.priority);
      setDueLocal(dueVal);
      setLinkedPostId(editingTask.linkedPostId ?? '');
      setProjectId(editingTask.projectId ?? '');
      setRepeatFrequency(freq);
      setRepeatWeekdays(
        editingTask.repeat?.weekdays && editingTask.repeat.weekdays.length > 0
          ? editingTask.repeat.weekdays
          : [anchor.weekday]
      );
      setRepeatMonthDay(editingTask.repeat?.monthDay ?? anchor.day);
      setRepeatYearMonth(editingTask.repeat?.yearMonth ?? anchor.month);
      setRepeatYearDay(editingTask.repeat?.yearDay ?? anchor.day);
      setRepeatCustomized(freq !== 'none');
    } else {
      const defaultDue = getDefaultDueInput(data.timezone);
      const anchor = getAnchorPartsFromInput(defaultDue, data.timezone);
      setTitle('');
      setNotes('');
      setCategory(defaultCategory);
      setPriority('medium');
      setDueLocal(defaultDue);
      setLinkedPostId('');
      setProjectId(defaultProjectId ?? '');
      setRepeatFrequency('none');
      setRepeatWeekdays([anchor.weekday]);
      setRepeatMonthDay(anchor.day);
      setRepeatYearMonth(anchor.month);
      setRepeatYearDay(anchor.day);
      setRepeatCustomized(false);
    }
  }, [open, editingTask, data.timezone, defaultCategory, defaultProjectId]);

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

  const handleSubmit = (e: React.FormEvent) => {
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
        dueAt = computeNextRepeatDueAt(null, repeatRule, data.timezone);
      } else if (
        repeatRule.frequency === 'weekly' &&
        repeatRule.weekdays &&
        repeatRule.weekdays.length > 0
      ) {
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
        projectId: projectId || null,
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
        projectId: projectId || null,
        repeat: repeatRule,
      });
    }
    onClose();
  };

  const projects = data.projects ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTask ? t.tasks.editTaskTitle : t.tasks.addTaskTitle}
      description={editingTask ? t.tasks.editTaskDesc : t.tasks.addTaskDesc}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.tasks.colCategory}
            </label>
            <Select
              className="h-9 w-full py-1.5"
              value={category}
              onChange={(e) => setCategory(e.target.value as TaskCategory)}
            >
              {PRIMARY_TASK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t.taskCategory[cat]}
                </option>
              ))}
              {!PRIMARY_TASK_CATEGORIES.includes(category) && (
                <option value={category}>{t.taskCategory[category]}</option>
              )}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.tasks.colPriority}
            </label>
            <Select
              className="h-9 w-full py-1.5"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
            >
              <option value="high">{t.common.high}</option>
              <option value="medium">{t.common.medium}</option>
              <option value="low">{t.common.low}</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.tasks.dueDateTime}
            </label>
            <DateTimePicker
              value={dueLocal}
              onChange={handleDueLocalChange}
              ariaLabel={t.tasks.dueDateTime}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.tasks.linkToPost}
            </label>
            <Select
              className="h-9 w-full py-1.5"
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

        {projects.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {lang === 'zh' ? '所属项目' : 'Project'}
            </label>
            <Select
              className="h-9 w-full py-1.5"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">{t.common.none}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        )}

        {/* Repeat Schedule */}
        <div className="space-y-3 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 dark:border-[#27272A] dark:bg-[#121215]">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <div className="mb-1.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
                          ? 'border-[#C94B26] bg-[#C94B26] text-white'
                          : 'border-[#D8D5CF] bg-white text-[#52525B] hover:bg-[#F0EEEA] dark:border-[#3F3F46] dark:bg-[#161619] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]'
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
                <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t.tasks.repeatMonthDayHint}
                </p>
              )}
            </div>
          )}

          {repeatFrequency === 'yearly' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
            <p className="text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
              {t.tasks.repeatAutoHint}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
            {t.tasks.notes}
          </label>
          <Textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '补充背景、链接或核对清单...'
                : 'Context, links, or checklist details...'
            }
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary">
            {editingTask ? t.tasks.saveTask : t.tasks.newTask}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
