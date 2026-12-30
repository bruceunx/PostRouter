import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  CheckSquare,
  CreditCard,
  ExternalLink,
  FileText,
  FolderKanban,
  Plus,
  Search,
} from 'lucide-react';
import { DateTimePicker } from '@/src/components/DateTimePicker';
import { Button, Input, LoadingSkeleton, Modal, Select, Surface, Textarea } from '@/src/components/ui';
import { listAnalyticsSites } from '@/src/lib/analyticsApi';
import { formatCurrencyCents, listPaymentConnections } from '@/src/lib/paymentsApi';
import { useI18n } from '@/src/lib/i18n';
import { createDefaultLaunchChannels } from '@/src/lib/launchChannels';
import {
  computeProjectProgress,
  sanitizeProjectUrl,
  type ProjectStatus,
} from '@/src/lib/schemas';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn } from '@/src/lib/utils';

const STATUS_BADGE_CLASSES: Record<ProjectStatus, string> = {
  idea: 'bg-[#F0EEEA] text-[#3F3F46] dark:bg-[#27272A] dark:text-[#D4D4D8]',
  building: 'bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/40 dark:text-[#F6A082]',
  launched: 'bg-[#ECFDF3] text-[#027A48] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7]',
  growing: 'bg-[#F5F3FF] text-[#6D28D9] dark:bg-[#4C1D95]/40 dark:text-[#C4B5FD]',
  paused: 'bg-[#FEF3C7] text-[#B45309] dark:bg-[#78350F]/40 dark:text-[#FCD34D]',
};

const ALL_STATUSES: ProjectStatus[] = ['idea', 'building', 'launched', 'growing', 'paused'];

export function ProjectsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { data, isLoading, addProject } = useWorkspace();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'all'>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('building');
  const [primaryUrl, setPrimaryUrl] = useState('');
  const [targetLaunchAt, setTargetLaunchAt] = useState('');
  const [analyticsSiteId, setAnalyticsSiteId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const analyticsQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
    staleTime: 60_000,
    retry: false,
  });

  const analyticsSites = analyticsQuery.data ?? [];
  const analyticsById = useMemo(
    () => new Map(analyticsSites.map((s) => [s.id, s])),
    [analyticsSites]
  );

  const paymentsSummaryQuery = useQuery({
    queryKey: ['payment-connections', 'summary'],
    queryFn: () => listPaymentConnections({ autoRefresh: false }),
    staleTime: 60_000,
    retry: false,
  });

  const paymentConns = paymentsSummaryQuery.data?.connections ?? [];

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

  const projects = data.projects ?? [];

  const linkedCountsByProject = useMemo(() => {
    const postMap = new Map<string, number>();
    const taskMap = new Map<string, typeof data.tasks>();
    const matMap = new Map<string, number>();
    for (const p of data.posts) {
      if (!p.projectId) continue;
      postMap.set(p.projectId, (postMap.get(p.projectId) ?? 0) + 1);
    }
    for (const tk of data.tasks) {
      if (!tk.projectId) continue;
      const arr = taskMap.get(tk.projectId);
      if (arr) arr.push(tk);
      else taskMap.set(tk.projectId, [tk]);
    }
    for (const m of data.materials ?? []) {
      if (!m.projectId) continue;
      matMap.set(m.projectId, (matMap.get(m.projectId) ?? 0) + 1);
    }
    return { postMap, taskMap, matMap };
  }, [data.materials, data.posts, data.tasks]);

  const paymentConnsByProject = useMemo(() => {
    const byProject = new Map<string, typeof paymentConns>();
    const bySite = new Map<string, typeof paymentConns>();
    for (const c of paymentConns) {
      if (!c.snapshot) continue;
      if (c.projectId) {
        const arr = byProject.get(c.projectId);
        if (arr) arr.push(c);
        else byProject.set(c.projectId, [c]);
      }
      if (c.siteId) {
        const arr = bySite.get(c.siteId);
        if (arr) arr.push(c);
        else bySite.set(c.siteId, [c]);
      }
    }
    return { byProject, bySite };
  }, [paymentConns]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.primaryUrl.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = name.trim();
    if (!cleanName) return;

    let cleanUrl = '';
    if (primaryUrl.trim()) {
      const parsed = sanitizeProjectUrl(primaryUrl);
      if (!parsed) {
        setFormError(t.projects.invalidUrl);
        return;
      }
      cleanUrl = parsed;
    }

    const created = addProject({
      name: cleanName,
      description: description.trim(),
      status,
      primaryUrl: cleanUrl,
      analyticsSiteId: analyticsSiteId || null,
      links: cleanUrl
        ? [
            {
              id: `plink_${Date.now()}`,
              label: t.projects.kindWebsite,
              url: cleanUrl,
              kind: 'website',
            },
          ]
        : [],
      milestones: [],
      launchChannels: createDefaultLaunchChannels(),
      notes: '',
      targetLaunchAt: targetLaunchAt || null,
    });

    setCreateOpen(false);
    setName('');
    setDescription('');
    setStatus('building');
    setPrimaryUrl('');
    setTargetLaunchAt('');
    setAnalyticsSiteId('');
    navigate({ to: '/projects/$projectId', params: { projectId: created.id } });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.projects.title}
          </h1>
          <p className="mt-0.5 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            {t.projects.subtitle}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          {t.projects.newProject}
        </Button>
      </div>

      {isLoading ? (
        <LoadingSkeleton variant="cards" count={6} />
      ) : projects.length === 0 ? (
        <Surface className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/30 dark:text-[#F6A082]">
            <FolderKanban className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.projects.emptyTitle}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#71717A] dark:text-[#A1A1AA]">
            {t.projects.emptyDesc}
          </p>
          <Button
            variant="primary"
            className="mt-5"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.projects.newProject}
          </Button>
        </Surface>
      ) : (
        <>
          {/* Filter Bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.projects.searchPlaceholder}
                className="pl-9"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | 'all')}
              aria-label={t.projects.statusLabel}
            >
              <option value="all">{t.projects.allStatuses}</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </Select>
          </div>

          {/* Project Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => {
              const linkedPostCount = linkedCountsByProject.postMap.get(project.id) ?? 0;
              const linkedTasks = linkedCountsByProject.taskMap.get(project.id) ?? [];
              const linkedMaterialCount = linkedCountsByProject.matMap.get(project.id) ?? 0;
              const progress = computeProjectProgress(project, linkedTasks);
              const safeUrl = sanitizeProjectUrl(project.primaryUrl);
              const site = project.analyticsSiteId ? analyticsById.get(project.analyticsSiteId) : undefined;
              const matchedConns = (() => {
                const seen = new Set<string>();
                const out: typeof paymentConns = [];
                for (const c of paymentConnsByProject.byProject.get(project.id) ?? []) {
                  if (!seen.has(c.id)) {
                    seen.add(c.id);
                    out.push(c);
                  }
                }
                if (project.analyticsSiteId) {
                  for (const c of paymentConnsByProject.bySite.get(project.analyticsSiteId) ?? []) {
                    if (!seen.has(c.id)) {
                      seen.add(c.id);
                      out.push(c);
                    }
                  }
                }
                return out;
              })();

              return (
                <Surface
                  key={project.id}
                  className="flex flex-col justify-between p-5 transition-colors hover:border-[#F4C8B8] dark:hover:border-[#E4643E]/50"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: project.id }}
                        className="min-w-0 flex-1"
                      >
                        <h2 className="truncate text-base font-semibold text-[#18181B] hover:text-[#C94B26] dark:text-[#FAFAFA] dark:hover:text-[#F6A082]">
                          {project.name}
                        </h2>
                      </Link>
                      <span
                        className={cn(
                          'shrink-0 rounded-md px-2 py-0.5 text-[12px] font-medium',
                          STATUS_BADGE_CLASSES[project.status]
                        )}
                      >
                        {statusLabel(project.status)}
                      </span>
                    </div>

                    {project.description && (
                      <p className="mt-1.5 line-clamp-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
                        {project.description}
                      </p>
                    )}

                    {/* Progress bar */}
                    <div className="mt-4">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="text-[#71717A] dark:text-[#A1A1AA]">
                          {progress.totalCount > 0
                            ? t.projects.itemsDoneLabel
                                .replace('{done}', String(progress.doneCount))
                                .replace('{total}', String(progress.totalCount))
                            : t.projects.noItemsLabel}
                        </span>
                        <span className="font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                          {progress.percent}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#F0EEEA] dark:bg-[#27272A]">
                        <div
                          className="h-full rounded-full bg-[#C94B26] transition-all dark:bg-[#E4643E]"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 text-xs text-[#71717A] dark:border-[#27272A] dark:text-[#A1A1AA]">
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1" title={t.projects.postsTab}>
                        <FileText className="h-3.5 w-3.5" />
                        {linkedPostCount}
                      </span>
                      <span className="inline-flex items-center gap-1" title={t.projects.tasksTab}>
                        <CheckSquare className="h-3.5 w-3.5" />
                        {linkedTasks.length}
                      </span>
                      <span className="inline-flex items-center gap-1" title={t.projects.materialsTab}>
                        <Bookmark className="h-3.5 w-3.5" />
                        {linkedMaterialCount}
                      </span>
                      {site && (
                        <Link
                          to="/analytics/$siteId"
                          params={{ siteId: site.id }}
                          className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline dark:text-[#F6A082]"
                          title={`${t.projects.traffic24h}: ${site.domain}`}
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          {(site.visitors24h ?? 0).toLocaleString()} ({t.projects.traffic24h})
                        </Link>
                      )}
                      {(() => {
                        if (matchedConns.length === 0) return null;
                        const hasSubs = matchedConns.some(
                          (c) =>
                            (c.snapshot?.totalSubscriptionsKnown ?? 0) > 0 ||
                            (c.snapshot?.mrrCents ?? 0) > 0
                        );
                        const totalAmount = matchedConns.reduce(
                          (sum, c) =>
                            sum +
                            (hasSubs
                              ? (c.snapshot?.mrrCents ?? 0)
                              : (c.snapshot?.revenue30dCents ?? 0)),
                          0
                        );
                        const cur = matchedConns[0].snapshot?.currency || 'USD';
                        return (
                          <Link
                            to="/projects/$projectId"
                            params={{ projectId: project.id }}
                            className="inline-flex items-center gap-1 font-medium text-[#027A48] hover:underline dark:text-[#4ADE80]"
                            title={hasSubs ? t.payments.mrrLabel : t.payments.revenue30dLabel}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            {formatCurrencyCents(totalAmount, cur)}{' '}
                            {hasSubs ? t.payments.mrrCardSuffix : t.payments.rev30dCardSuffix}
                          </Link>
                        );
                      })()}
                    </div>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#52525B] hover:text-[#C94B26] dark:text-[#D4D4D8] dark:hover:text-[#F6A082]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t.projects.openSite}
                      </a>
                    )}
                  </div>
                </Surface>
              );
            })}
          </div>
        </>
      )}

      {/* Create Project Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t.projects.newProject}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.nameLabel}
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.projects.namePlaceholder}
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
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.projects.descPlaceholder}
              maxLength={400}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.projects.statusLabel}
              </label>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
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
                value={targetLaunchAt}
                onChange={setTargetLaunchAt}
                ariaLabel={t.projects.targetLaunchLabel}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.projects.primaryUrlLabel}
            </label>
            <Input
              value={primaryUrl}
              onChange={(e) => setPrimaryUrl(e.target.value)}
              placeholder={t.projects.primaryUrlPlaceholder}
            />
          </div>
          {analyticsSites.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.projects.analyticsSiteLabel}
              </label>
              <Select
                value={analyticsSiteId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAnalyticsSiteId(id);
                  const chosen = analyticsById.get(id);
                  if (chosen && !primaryUrl.trim()) {
                    setPrimaryUrl(`https://${chosen.domain}`);
                  }
                }}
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
          )}
          {formError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {formError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t.projects.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {t.projects.createBtn}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
