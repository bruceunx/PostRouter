import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bookmark,
  Check,
  CheckSquare,
  Cloud,
  Code2,
  ExternalLink,
  FileText,
  Globe,
  GripVertical,
  Link2,
  Palette,
  Pencil,
  Plus,
  Repeat,
  ShoppingBag,
  Trash2,
  Unlink,
} from 'lucide-react';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { DateTimePicker } from '@/src/components/DateTimePicker';
import { TaskFormModal } from '@/src/components/TaskFormModal';
import { PaymentRevenueSection } from '@/src/components/PaymentRevenueSection';
import { ProjectLaunchTab } from '@/src/components/ProjectLaunchTab';
import { Button, Input, LoadingSkeleton, Modal, Select, Surface, Textarea } from '@/src/components/ui';
import { fetchAnalyticsStats, listAnalyticsSites } from '@/src/lib/analyticsApi';
import { addDaysToDateKey, getTodayDateKey } from '@/src/lib/datePickerUtils';
import { resolveProjectLaunchChannels } from '@/src/lib/launchChannels';
import { formatRepeatSummary, resolveEffectiveTaskDueAt } from '@/src/lib/taskRepeat';
import { useI18n } from '@/src/lib/i18n';
import {
  computeProjectProgress,
  sanitizeProjectUrl,
  type ProjectLinkKind,
  type ProjectStatus,
  type WorkTask,
} from '@/src/lib/schemas';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';

const ALL_STATUSES: ProjectStatus[] = ['idea', 'building', 'launched', 'growing', 'paused'];
const ALL_LINK_KINDS: ProjectLinkKind[] = [
  'website',
  'github',
  'cloudflare',
  'docs',
  'design',
  'store',
  'other',
];

function renderLinkIcon(kind: ProjectLinkKind) {
  switch (kind) {
    case 'website':
      return <Globe className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />;
    case 'github':
      return <Code2 className="h-4 w-4 text-[#3F3F46] dark:text-[#D4D4D8]" />;
    case 'cloudflare':
      return <Cloud className="h-4 w-4 text-[#EA580C] dark:text-[#FB923C]" />;
    case 'docs':
      return <BookOpen className="h-4 w-4 text-[#027A48] dark:text-[#34D399]" />;
    case 'design':
      return <Palette className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />;
    case 'store':
      return <ShoppingBag className="h-4 w-4 text-[#DB2777] dark:text-[#F472B6]" />;
    default:
      return <Link2 className="h-4 w-4 text-[#71717A] dark:text-[#A1A1AA]" />;
  }
}

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const { lang, t } = useI18n();
  const {
    data,
    isLoading,
    updateProject,
    deleteProject,
    updatePost,
    addTask,
    updateTask,
    updateMaterial,
    notify,
  } = useWorkspace();

  const project = useMemo(
    () => (data.projects ?? []).find((p) => p.id === projectId) ?? null,
    [data.projects, projectId]
  );

  const [tab, setTab] = useState<'overview' | 'launch' | 'posts' | 'tasks' | 'materials'>('overview');
  const [notesDraft, setNotesDraft] = useState(project?.notes ?? '');
  const [newMilestone, setNewMilestone] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkKind, setNewLinkKind] = useState<ProjectLinkKind>('other');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [draggingLinkId, setDraggingLinkId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<WorkTask | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<ProjectStatus>('building');
  const [editUrl, setEditUrl] = useState('');
  const [editLaunchAt, setEditLaunchAt] = useState('');
  const [editAnalyticsId, setEditAnalyticsId] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    setNotesDraft(project?.notes ?? '');
  }, [project?.id, project?.notes]);

  const analyticsSitesQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
    staleTime: 60_000,
    retry: false,
  });
  const analyticsSites = analyticsSitesQuery.data ?? [];

  const statsRange = useMemo(() => {
    const today = getTodayDateKey();
    return { start: addDaysToDateKey(today, -6), end: today };
  }, []);

  const analyticsStatsQuery = useQuery({
    queryKey: ['analytics-stats', project?.analyticsSiteId, statsRange.start, statsRange.end],
    queryFn: () =>
      fetchAnalyticsStats({
        siteId: project!.analyticsSiteId!,
        start: statsRange.start,
        end: statsRange.end,
      }),
    enabled: Boolean(project?.analyticsSiteId),
    staleTime: 60_000,
    retry: false,
  });

  const {
    linkedPosts,
    unlinkedPosts,
    linkedTasks,
    unlinkedTasks,
    linkedMaterials,
    unlinkedMaterials,
  } = useMemo(() => {
    const lp: typeof data.posts = [];
    const up: typeof data.posts = [];
    for (const p of data.posts) {
      if (p.projectId === projectId) lp.push(p);
      else up.push(p);
    }
    const lt: typeof data.tasks = [];
    const ut: typeof data.tasks = [];
    for (const tk of data.tasks) {
      if (tk.projectId === projectId) lt.push(tk);
      else ut.push(tk);
    }
    const lm: NonNullable<typeof data.materials> = [];
    const um: NonNullable<typeof data.materials> = [];
    for (const m of data.materials ?? []) {
      if (m.projectId === projectId) lm.push(m);
      else um.push(m);
    }
    return {
      linkedPosts: lp,
      unlinkedPosts: up,
      linkedTasks: lt,
      unlinkedTasks: ut,
      linkedMaterials: lm,
      unlinkedMaterials: um,
    };
  }, [data.materials, data.posts, data.tasks, projectId]);

  if (isLoading) {
    return <LoadingSkeleton variant="detail" />;
  }

  if (!project) {
    return (
      <Surface className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">{t.projects.notFound}</p>
        <Link to="/projects" className="mt-4">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.projects.backToProjects}
          </Button>
        </Link>
      </Surface>
    );
  }

  const launchChannels = resolveProjectLaunchChannels(project);
  const launchLiveCount = launchChannels.filter((c) => c.status === 'live').length;
  const launchActiveTotal = launchChannels.filter((c) => c.status !== 'skipped').length;
  const progress = computeProjectProgress(project, linkedTasks);
  const safePrimaryUrl = sanitizeProjectUrl(project.primaryUrl);

  const statusLabel = (s: ProjectStatus): string => {
    switch (s) {
      case 'idea':
        return t.projects.statusIdea;
      case 'building':
        return t.projects.statusBuilding;
      case 'launched':
        return t.projects.statusLaunched;
      case 'growing':
        return t.projects.statusGrowing;
      case 'paused':
        return t.projects.statusPaused;
    }
  };

  const kindLabel = (k: ProjectLinkKind): string => {
    switch (k) {
      case 'website':
        return t.projects.kindWebsite;
      case 'github':
        return t.projects.kindGithub;
      case 'cloudflare':
        return t.projects.kindCloudflare;
      case 'docs':
        return t.projects.kindDocs;
      case 'design':
        return t.projects.kindDesign;
      case 'store':
        return t.projects.kindStore;
      default:
        return t.projects.kindOther;
    }
  };

  const openEditModal = () => {
    setEditName(project.name);
    setEditDesc(project.description);
    setEditStatus(project.status);
    setEditUrl(project.primaryUrl);
    const rawLaunch = project.targetLaunchAt ?? '';
    setEditLaunchAt(/^\d{4}-\d{2}-\d{2}$/.test(rawLaunch) ? `${rawLaunch}T09:00` : rawLaunch);
    setEditAnalyticsId(project.analyticsSiteId ?? '');
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    let cleanUrl = '';
    if (editUrl.trim()) {
      const parsed = sanitizeProjectUrl(editUrl);
      if (!parsed) {
        setEditError(t.projects.invalidUrl);
        return;
      }
      cleanUrl = parsed;
    }
    updateProject(project.id, {
      name: editName.trim() || project.name,
      description: editDesc.trim(),
      status: editStatus,
      primaryUrl: cleanUrl,
      targetLaunchAt: editLaunchAt || null,
      analyticsSiteId: editAnalyticsId || null,
    });
    setEditOpen(false);
    notify(t.projects.saveBtn, 'success');
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError(null);
    const parsedUrl = sanitizeProjectUrl(newLinkUrl);
    if (!parsedUrl) {
      setLinkError(t.projects.invalidUrl);
      return;
    }
    const label = newLinkLabel.trim() || kindLabel(newLinkKind);
    updateProject(project.id, {
      links: [
        ...project.links,
        { id: `plink_${Date.now()}`, label, url: parsedUrl, kind: newLinkKind },
      ],
    });
    setNewLinkLabel('');
    setNewLinkUrl('');
  };

  const handleRemoveLink = (linkId: string) => {
    updateProject(project.id, {
      links: project.links.filter((l) => l.id !== linkId),
    });
  };

  const handleReorderLink = (sourceId: string, targetId: string, position: 'before' | 'after') => {
    if (sourceId === targetId) return;
    const items = [...project.links];
    const fromIndex = items.findIndex((l) => l.id === sourceId);
    if (fromIndex === -1) return;
    const [moved] = items.splice(fromIndex, 1);
    const targetIndex = items.findIndex((l) => l.id === targetId);
    if (targetIndex === -1) return;
    const insertIndex = position === 'before' ? targetIndex : targetIndex + 1;
    items.splice(insertIndex, 0, moved);
    updateProject(project.id, { links: items });
  };

  const handleMoveLinkByOffset = (linkId: string, delta: -1 | 1) => {
    const items = [...project.links];
    const fromIndex = items.findIndex((l) => l.id === linkId);
    const toIndex = fromIndex + delta;
    if (fromIndex === -1 || toIndex < 0 || toIndex >= items.length) return;
    const [moved] = items.splice(fromIndex, 1);
    items.splice(toIndex, 0, moved);
    updateProject(project.id, { links: items });
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newMilestone.trim();
    if (!title) return;
    updateProject(project.id, {
      milestones: [
        ...project.milestones,
        { id: `ms_${Date.now()}`, title, done: false },
      ],
    });
    setNewMilestone('');
  };

  const handleToggleMilestone = (msId: string) => {
    updateProject(project.id, {
      milestones: project.milestones.map((m) => (m.id === msId ? { ...m, done: !m.done } : m)),
    });
  };

  const handleRemoveMilestone = (msId: string) => {
    updateProject(project.id, {
      milestones: project.milestones.filter((m) => m.id !== msId),
    });
  };

  const handleSaveNotes = () => {
    updateProject(project.id, { notes: notesDraft });
    notify(t.projects.notesSaved, 'success');
  };

  const handleAddProjectTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    addTask({
      title,
      notes: '',
      category: 'Build',
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      linkedPostId: null,
      projectId: project.id,
    });
    setNewTaskTitle('');
  };

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="space-y-3">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.projects.backToProjects}
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-2xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {project.name}
              </h1>
              <Select
                value={project.status}
                onChange={(e) =>
                  updateProject(project.id, { status: e.target.value as ProjectStatus })
                }
                aria-label={t.projects.statusLabel}
                className="py-1 text-xs"
              >
                {ALL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
            {project.description && (
              <p className="mt-1 max-w-2xl text-sm text-[#71717A] dark:text-[#A1A1AA]">
                {project.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {safePrimaryUrl && (
              <a
                href={safePrimaryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-[#27272A]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t.projects.openSite}
              </a>
            )}
            <Button variant="secondary" size="sm" onClick={openEditModal}>
              <Pencil className="h-3.5 w-3.5" />
              {t.projects.editProject}
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-3.5 w-3.5" />
              {t.projects.delete}
            </Button>
          </div>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Surface className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            <span>{t.projects.progress}</span>
            <span className="tabular-nums font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {progress.percent}%
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#F0EEEA] dark:bg-[#27272A]">
            <div
              className="h-full rounded-full bg-[#C94B26] transition-all dark:bg-[#E4643E]"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {progress.totalCount > 0
              ? t.projects.itemsDoneLabel
                  .replace('{done}', String(progress.doneCount))
                  .replace('{total}', String(progress.totalCount))
              : t.projects.noItemsLabel}
          </div>
        </Surface>

        <Surface className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            <span>{t.projects.traffic7d}</span>
            <BarChart3 className="h-4 w-4 text-[#A1A1AA]" />
          </div>
          {project.analyticsSiteId ? (
            <>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                {analyticsStatsQuery.data
                  ? analyticsStatsQuery.data.summary.visitors.toLocaleString()
                  : '—'}
              </div>
              <Link
                to="/analytics/$siteId"
                params={{ siteId: project.analyticsSiteId }}
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] hover:underline dark:text-[#F6A082]"
              >
                {t.projects.viewAnalytics}
              </Link>
            </>
          ) : (
            <button
              type="button"
              onClick={openEditModal}
              className="mt-2 text-xs font-medium text-[#C94B26] hover:underline cursor-pointer dark:text-[#F6A082]"
            >
              + {t.projects.analyticsSiteLabel}
            </button>
          )}
        </Surface>

        <Surface className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            <span>{t.projects.postsTab}</span>
            <FileText className="h-4 w-4 text-[#A1A1AA]" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
            {linkedPosts.length}
          </div>
          <button
            type="button"
            onClick={() => setTab('posts')}
            className="mt-0.5 text-xs font-medium text-[#C94B26] hover:underline cursor-pointer dark:text-[#F6A082]"
          >
            {t.projects.newPostForProject}
          </button>
        </Surface>

        <Surface className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            <span>{t.projects.tasksTab}</span>
            <CheckSquare className="h-4 w-4 text-[#A1A1AA]" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
            {linkedTasks.filter((tk) => tk.status === 'done').length}/{linkedTasks.length}
          </div>
          <div className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {t.projects.doneShort}
          </div>
        </Surface>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#E6E4E0] dark:border-[#27272A]">
        {(
          [
            { id: 'overview', label: t.projects.overviewTab },
            { id: 'launch', label: `${t.projects.launchTab} (${launchLiveCount}/${launchActiveTotal})` },
            { id: 'posts', label: `${t.projects.postsTab} (${linkedPosts.length})` },
            { id: 'tasks', label: `${t.projects.tasksTab} (${linkedTasks.length})` },
            { id: 'materials', label: `${t.projects.materialsTab} (${linkedMaterials.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              '-mb-px border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums',
              tab === item.id
                ? 'border-[#C94B26] text-[#C94B26] dark:border-[#F07C56] dark:text-[#F6A082]'
                : 'border-transparent text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Launch Tab */}
      {tab === 'launch' && (
        <ProjectLaunchTab
          project={project}
          timezone={data.timezone}
          onUpdateChannels={(nextChannels) =>
            updateProject(project.id, { launchChannels: nextChannels })
          }
          onNotify={notify}
        />
      )}

      {/* Overview Tab */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <PaymentRevenueSection
            projectId={project.id}
            siteId={project.analyticsSiteId ?? null}
            projects={data.projects ?? []}
            analyticsSites={analyticsSites}
            defaultLabel={project.name}
            timezone={data.timezone}
            onNotify={notify}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Key Links */}
          <Surface className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.projects.keyLinks}
            </h2>
            {project.links.length === 0 ? (
              <p className="text-xs text-[#71717A] dark:text-[#71717A]">{t.projects.noLinks}</p>
            ) : (
              <div className="space-y-2">
                {project.links.map((link) => {
                  const safeHref = sanitizeProjectUrl(link.url);
                  const canSort = project.links.length > 1;
                  const isDragging = draggingLinkId === link.id;
                  const showBefore = dropTarget?.id === link.id && dropTarget.position === 'before' && draggingLinkId !== link.id;
                  const showAfter = dropTarget?.id === link.id && dropTarget.position === 'after' && draggingLinkId !== link.id;
                  return (
                    <div
                      key={link.id}
                      draggable={canSort}
                      onDragStart={(e) => {
                        if (!canSort) return;
                        setDraggingLinkId(link.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', link.id);
                      }}
                      onDragOver={(e) => {
                        if (!draggingLinkId || draggingLinkId === link.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        if (dropTarget?.id !== link.id || dropTarget.position !== position) {
                          setDropTarget({ id: link.id, position });
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDropTarget((prev) => (prev?.id === link.id ? null : prev));
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const sourceId = draggingLinkId || e.dataTransfer.getData('text/plain');
                        const rect = e.currentTarget.getBoundingClientRect();
                        const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        if (sourceId) {
                          handleReorderLink(sourceId, link.id, position);
                        }
                        setDraggingLinkId(null);
                        setDropTarget(null);
                      }}
                      onDragEnd={() => {
                        setDraggingLinkId(null);
                        setDropTarget(null);
                      }}
                      className={cn(
                        'relative flex items-center justify-between gap-3 rounded-lg border border-[#E6E4E0] px-3 py-2 transition-opacity dark:border-[#27272A]',
                        isDragging && 'opacity-50',
                        showBefore && 'border-t-2 border-t-[#C94B26] dark:border-t-[#F07C56]',
                        showAfter && 'border-b-2 border-b-[#C94B26] dark:border-b-[#F07C56]'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {canSort && (
                          <button
                            type="button"
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                handleMoveLinkByOffset(link.id, -1);
                              } else if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                handleMoveLinkByOffset(link.id, 1);
                              }
                            }}
                            aria-label={lang === 'zh' ? '拖动排序（也可用上下方向键）' : 'Drag to reorder (or use Arrow Up/Down)'}
                            title={lang === 'zh' ? '拖动排序' : 'Drag to reorder'}
                            className="-ml-1 shrink-0 rounded p-0.5 text-[#A1A1AA] hover:bg-[#F0EEEA] hover:text-[#52525B] cursor-grab active:cursor-grabbing dark:text-[#71717A] dark:hover:bg-[#27272A] dark:hover:text-[#D4D4D8]"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {renderLinkIcon(link.kind)}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {link.label}
                          </div>
                          {safeHref ? (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              draggable={false}
                              className="block truncate text-xs text-[#C94B26] hover:underline dark:text-[#F6A082]"
                            >
                              {link.url}
                            </a>
                          ) : (
                            <span className="block truncate text-xs text-[#71717A]">{link.url}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {safeHref && (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            draggable={false}
                            className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#C94B26] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                            aria-label={t.projects.openSite}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveLink(link.id)}
                          className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#450A0A]/40"
                          aria-label={t.projects.delete}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <form onSubmit={handleAddLink} className="space-y-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Select
                  value={newLinkKind}
                  onChange={(e) => setNewLinkKind(e.target.value as ProjectLinkKind)}
                  className="text-xs"
                >
                  {ALL_LINK_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {kindLabel(k)}
                    </option>
                  ))}
                </Select>
                <Input
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                  placeholder={t.projects.linkLabelPlaceholder}
                  className="sm:col-span-2 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder={t.projects.linkUrlPlaceholder}
                  className="text-xs"
                  required
                />
                <Button type="submit" variant="secondary" size="sm">
                  <Plus className="h-3.5 w-3.5" />
                  {t.projects.addLink}
                </Button>
              </div>
              {linkError && <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{linkError}</p>}
            </form>
          </Surface>

          {/* Milestones */}
          <Surface className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.projects.milestones}
            </h2>
            {project.milestones.length === 0 ? (
              <p className="text-xs text-[#71717A] dark:text-[#71717A]">{t.projects.noMilestones}</p>
            ) : (
              <ul className="space-y-2">
                {project.milestones.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E4E0] px-3 py-2 dark:border-[#27272A]"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleMilestone(m.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                          m.done
                            ? 'border-[#C94B26] bg-[#C94B26] text-white dark:border-[#E4643E] dark:bg-[#E4643E]'
                            : 'border-[#D8D5CF] dark:border-[#475569]'
                        )}
                      >
                        {m.done && <Check className="h-3 w-3" />}
                      </span>
                      <span
                        className={cn(
                          'truncate text-sm',
                          m.done
                            ? 'text-[#71717A] line-through dark:text-[#71717A]'
                            : 'text-[#18181B] dark:text-[#F4F4F5]'
                        )}
                      >
                        {m.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveMilestone(m.id)}
                      className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
                      aria-label={t.projects.delete}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form
              onSubmit={handleAddMilestone}
              className="flex items-center gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]"
            >
              <Input
                value={newMilestone}
                onChange={(e) => setNewMilestone(e.target.value)}
                placeholder={t.projects.milestonePlaceholder}
                className="text-xs"
              />
              <Button type="submit" variant="secondary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.projects.addMilestone}
              </Button>
            </form>
          </Surface>

          {/* Notes */}
          <Surface className="p-5 lg:col-span-2 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.projects.notesTitle}
              </h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSaveNotes}
                disabled={notesDraft === project.notes}
              >
                {t.projects.saveNotes}
              </Button>
            </div>
            <Textarea
              rows={4}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder={t.projects.notesPlaceholder}
              maxLength={4000}
            />
          </Surface>
          </div>
        </div>
      )}

      {/* Posts Tab */}
      {tab === 'posts' && (
        <Surface className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/posts/new" search={{ projectId: project.id }}>
                <Button variant="primary" size="sm">
                  <Plus className="h-3.5 w-3.5" />
                  {t.projects.newPostForProject}
                </Button>
              </Link>
              {unlinkedPosts.length > 0 && (
                <Select
                  defaultValue=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) return;
                    updatePost(id, { projectId: project.id });
                    e.target.value = '';
                  }}
                  className="max-w-[260px] text-xs"
                >
                  <option value="">{t.projects.linkExistingPost}</option>
                  {unlinkedPosts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title || p.body.slice(0, 48) || p.id}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          </div>

          {linkedPosts.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#71717A] dark:text-[#71717A]">
              {t.projects.noLinkedPosts}
            </p>
          ) : (
            <div className="space-y-2">
              {linkedPosts.map((post) => {
                const pubCount = post.variants.filter((v) => v.status === 'published').length;
                return (
                  <div
                    key={post.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E6E4E0] px-3.5 py-2.5 dark:border-[#27272A]"
                  >
                    <Link
                      to="/posts/$postId"
                      params={{ postId: post.id }}
                      className="min-w-0 flex-1"
                    >
                      <div className="truncate text-sm font-medium text-[#18181B] hover:text-[#C94B26] dark:text-[#F4F4F5] dark:hover:text-[#F6A082]">
                        {post.title || post.body.slice(0, 72) || post.id}
                      </div>
                      <div className="mt-0.5 text-xs text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                        {pubCount}/{post.variants.length}{' '}
                        {lang === 'zh' ? '个平台已发布' : 'platforms published'}
                      </div>
                    </Link>
                    <button
                      type="button"
                      onClick={() => updatePost(post.id, { projectId: null })}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                      title={t.projects.unlink}
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      {t.projects.unlink}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      )}

      {/* Tasks Tab */}
      {tab === 'tasks' && (
        <Surface className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingTask(null);
                  setTaskModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {t.tasks.newTask}
              </Button>
              {unlinkedTasks.length > 0 && (
                <Select
                  defaultValue=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) return;
                    updateTask(id, { projectId: project.id });
                    e.target.value = '';
                  }}
                  className="h-8 max-w-[260px] py-1 text-xs"
                >
                  <option value="">{t.projects.linkExistingTask}</option>
                  {unlinkedTasks.map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.title}
                    </option>
                  ))}
                </Select>
              )}
            </div>

            <form
              onSubmit={handleAddProjectTask}
              className="flex w-full items-center gap-2 sm:w-auto sm:min-w-[260px]"
            >
              <Input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={t.projects.newTaskPlaceholder}
                className="h-8 py-1 text-xs"
              />
              <Button type="submit" variant="secondary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.projects.addTask}
              </Button>
            </form>
          </div>

          {linkedTasks.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#71717A] dark:text-[#71717A]">
              {t.projects.noLinkedTasks}
            </p>
          ) : (
            <div className="space-y-2">
              {linkedTasks.map((task) => {
                const isDone = task.status === 'done';
                const effectiveDue = isDone
                  ? task.dueAt
                  : resolveEffectiveTaskDueAt(task, data.timezone);
                const repeatText = task.repeat
                  ? formatRepeatSummary(task.repeat, lang)
                  : null;
                return (
                  <div
                    key={task.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-[#E6E4E0] px-3.5 py-2.5 dark:border-[#27272A]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const res = updateTask(task.id, { status: isDone ? 'todo' : 'done' });
                        if (res.rolledOver && res.nextDueAt) {
                          const nextLabel = formatDateTimeInTz(res.nextDueAt, data.timezone);
                          notify(
                            lang === 'zh'
                              ? `已完成，下次重复已安排至 ${nextLabel}`
                              : `Completed — next repeat: ${nextLabel}`,
                            'success'
                          );
                        }
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                          isDone
                            ? 'border-[#C94B26] bg-[#C94B26] text-white dark:border-[#E4643E] dark:bg-[#E4643E]'
                            : 'border-[#D8D5CF] dark:border-[#475569]'
                        )}
                      >
                        {isDone && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'truncate text-sm font-medium',
                            isDone
                              ? 'text-[#71717A] line-through dark:text-[#71717A]'
                              : 'text-[#18181B] dark:text-[#F4F4F5]'
                          )}
                        >
                          {task.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                          <span>{t.taskCategory[task.category]}</span>
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 font-medium',
                              task.priority === 'high'
                                ? 'bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]'
                                : task.priority === 'medium'
                                  ? 'bg-[#FEF3C7] text-[#B45309] dark:bg-[#78350F]/40 dark:text-[#FCD34D]'
                                  : 'bg-[#F0EEEA] text-[#52525B] dark:bg-[#27272A] dark:text-[#D4D4D8]'
                            )}
                          >
                            {t.common[task.priority]}
                          </span>
                          {effectiveDue && (
                            <span className="font-mono tabular-nums">
                              {formatDateTimeInTz(effectiveDue, data.timezone)}
                            </span>
                          )}
                          {repeatText && (
                            <span className="inline-flex items-center gap-1 text-[#C94B26] dark:text-[#F6A082]">
                              <Repeat className="h-3 w-3" />
                              {repeatText}
                            </span>
                          )}
                        </div>
                        {task.notes && (
                          <p className="mt-1 line-clamp-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                            {task.notes}
                          </p>
                        )}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(task);
                          setTaskModalOpen(true);
                        }}
                        className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
                        aria-label={lang === 'zh' ? '编辑任务' : 'Edit task'}
                        title={lang === 'zh' ? '编辑任务' : 'Edit task'}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTask(task.id, { projectId: null })}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                        title={t.projects.unlink}
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        {t.projects.unlink}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      )}

      {/* Materials Tab */}
      {tab === 'materials' && (
        <Surface className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {unlinkedMaterials.length > 0 && (
              <Select
                defaultValue=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) return;
                  updateMaterial(id, { projectId: project.id });
                  e.target.value = '';
                }}
                className="max-w-[300px] text-xs"
              >
                <option value="">{t.projects.linkExistingMaterial}</option>
                {unlinkedMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </Select>
            )}
            <Link
              to="/materials"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C94B26] hover:underline dark:text-[#F6A082]"
            >
              <Bookmark className="h-3.5 w-3.5" />
              {t.nav.materials}
            </Link>
          </div>

          {linkedMaterials.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#71717A] dark:text-[#71717A]">
              {t.projects.noLinkedMaterials}
            </p>
          ) : (
            <div className="space-y-2">
              {linkedMaterials.map((mat) => {
                const safeSource = sanitizeProjectUrl(mat.sourceUrl);
                return (
                  <div
                    key={mat.id}
                    className="flex flex-col gap-2 rounded-lg border border-[#E6E4E0] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#27272A]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                        {mat.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        {mat.siteName && <span>{mat.siteName}</span>}
                        {safeSource && (
                          <a
                            href={safeSource}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#C94B26] hover:underline dark:text-[#F6A082]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            {safeSource.slice(0, 48)}
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to="/posts/new"
                        search={{ materialId: mat.id, projectId: project.id }}
                      >
                        <Button variant="secondary" size="sm">
                          {t.projects.draftPost}
                        </Button>
                      </Link>
                      <button
                        type="button"
                        onClick={() => updateMaterial(mat.id, { projectId: null })}
                        className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                        title={t.projects.unlink}
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      )}

      {/* Edit Modal */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={t.projects.editProject}>
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.nameLabel}
            </label>
            <Input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              maxLength={80}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.descLabel}
            </label>
            <Textarea
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              maxLength={400}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.projects.statusLabel}
              </label>
              <Select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as ProjectStatus)}
                className="h-9 w-full py-1.5"
              >
                {ALL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.projects.targetLaunchLabel}
              </label>
              <DateTimePicker
                value={editLaunchAt}
                onChange={setEditLaunchAt}
                ariaLabel={t.projects.targetLaunchLabel}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.primaryUrlLabel}
            </label>
            <Input
              value={editUrl}
              onChange={(e) => setEditUrl(e.target.value)}
              placeholder={t.projects.primaryUrlPlaceholder}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.analyticsSiteLabel}
            </label>
            <Select
              value={editAnalyticsId}
              onChange={(e) => setEditAnalyticsId(e.target.value)}
              className="w-full"
            >
              <option value="">{t.projects.analyticsNone}</option>
              {analyticsSites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.domain})
                </option>
              ))}
            </Select>
          </div>
          {editError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {editError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditOpen(false)}>
              {t.projects.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {t.projects.saveBtn}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirm */}
      <ConfirmModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => {
          deleteProject(project.id);
          setDeleteOpen(false);
          navigate({ to: '/projects' });
        }}
        title={t.projects.deleteConfirmTitle}
        description={t.projects.deleteConfirmDesc}
        details={
          <div className="rounded-lg bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
            {project.name}
          </div>
        }
        confirmLabel={t.projects.delete}
        cancelLabel={t.projects.cancel}
      />

      <TaskFormModal
        open={taskModalOpen}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
        }}
        editingTask={editingTask}
        defaultProjectId={project.id}
        defaultCategory="Build"
      />
    </div>
  );
}
