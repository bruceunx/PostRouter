import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  Code2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  FolderKanban,
  Globe,
  Link2,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  Trash2,
  Users,
} from 'lucide-react';
import { DateRangePicker, type DateRangeValue } from '@/src/components/DateRangePicker';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { Button, Input, Modal, Select, Surface } from '@/src/components/ui';
import {
  buildAnalyticsSnippet,
  createAnalyticsSite,
  deleteAnalyticsSite,
  fetchAnalyticsStats,
  listAnalyticsSites,
  type AnalyticsBreakdownItem,
  type AnalyticsSite,
} from '@/src/lib/analyticsApi';
import { PaymentRevenueSection } from '@/src/components/PaymentRevenueSection';
import {
  formatCurrencyCents,
  listPaymentConnections,
  type PaymentConnectionPublic,
} from '@/src/lib/paymentsApi';
import { addDaysToDateKey, getTodayDateKey } from '@/src/lib/datePickerUtils';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn } from '@/src/lib/utils';

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h ${rm}m`;
}

function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

function buildSafeSiteUrl(domain: string, pagePath = ''): string | null {
  const cleanDomain = (domain || '').trim().toLowerCase();
  if (!cleanDomain) return null;
  const isLocal = cleanDomain === 'localhost' || cleanDomain === '127.0.0.1';
  if (!isLocal && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(cleanDomain)) {
    return null;
  }
  const safePath = pagePath && pagePath.startsWith('/') && !pagePath.startsWith('//') ? pagePath : '';
  return `${isLocal ? 'http' : 'https'}://${cleanDomain}${safePath}`;
}

function InstallSnippetModal({
  site,
  onClose,
  onRequestDelete,
}: {
  site: AnalyticsSite | null;
  onClose: () => void;
  onRequestDelete: (site: AnalyticsSite) => void;
}) {
  const { lang, t } = useI18n();
  const { notify } = useWorkspace();
  const [copied, setCopied] = useState(false);

  const handleCopySnippet = async (siteKey: string) => {
    try {
      await navigator.clipboard.writeText(buildAnalyticsSnippet(siteKey));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify(
        lang === 'zh' ? '复制失败，请手动选中复制' : 'Could not copy — select and copy manually.',
        'warning'
      );
    }
  };

  return (
    <Modal
      open={Boolean(site)}
      onClose={() => {
        setCopied(false);
        onClose();
      }}
      title={site ? `${t.analytics.installTitle} — ${site.name}` : t.analytics.installTitle}
    >
      {site && (
        <div className="space-y-4">
          <p className="text-sm text-[#52525B] dark:text-[#D4D4D8]">{t.analytics.installDesc}</p>
          <div className="rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] p-3 font-mono text-xs break-all text-[#18181B] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7]">
            {buildAnalyticsSnippet(site.siteKey)}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <span>
              {t.analytics.siteKeyLabel}: <code className="font-mono">{site.siteKey}</code>
            </span>
            <Button variant="primary" size="sm" onClick={() => handleCopySnippet(site.siteKey)}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t.analytics.copied : t.analytics.copySnippet}
            </Button>
          </div>
          <p className="rounded-lg bg-[#FAF9F7] px-3 py-2 text-xs text-[#71717A] dark:bg-[#121215]/70 dark:text-[#A1A1AA]">
            {t.analytics.retentionNote}
          </p>
          <div className="flex items-center justify-between border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => onRequestDelete(site)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.analytics.deleteSite}
            </Button>
            <div className="flex items-center gap-2">
              {(() => {
                const snippetUrl = buildSafeSiteUrl(site.domain);
                return snippetUrl ? (
                  <a
                    href={snippetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-[#27272A]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t.analytics.openSite}
                  </a>
                ) : null;
              })()}
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                {lang === 'zh' ? '关闭' : 'Close'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/**
 * Cards overview page at `/analytics`, mirroring the Projects hub.
 */
export function AnalyticsPage() {
  const { lang, t } = useI18n();
  const { data, notify } = useWorkspace();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [snippetSite, setSnippetSite] = useState<AnalyticsSite | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnalyticsSite | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sitesQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
  });

  const sites = sitesQuery.data ?? [];

  const paymentsSummaryQuery = useQuery({
    queryKey: ['payment-connections', 'summary'],
    queryFn: () => listPaymentConnections({ autoRefresh: false }),
    staleTime: 60_000,
    retry: false,
  });

  const projectBySiteId = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const p of data.projects ?? []) {
      if (p.analyticsSiteId && !map.has(p.analyticsSiteId)) {
        map.set(p.analyticsSiteId, { id: p.id, name: p.name });
      }
    }
    return map;
  }, [data.projects]);

  const paymentSummaryBySiteId = useMemo(() => {
    const map = new Map<
      string,
      {
        mrrCents: number;
        rev30dCents: number;
        currency: string;
        activeSubs: number;
        paidCount30d: number;
        hasSubs: boolean;
      }
    >();
    const conns: PaymentConnectionPublic[] = paymentsSummaryQuery.data?.connections ?? [];
    for (const site of sites) {
      const linkedProj = projectBySiteId.get(site.id);
      const matched = conns.filter(
        (c) => c.siteId === site.id || (linkedProj && c.projectId === linkedProj.id)
      );
      if (matched.length === 0) continue;
      let mrrCents = 0;
      let rev30dCents = 0;
      let activeSubs = 0;
      let paidCount30d = 0;
      let hasSubs = false;
      let currency = 'USD';
      let hasSnap = false;
      for (const c of matched) {
        if (c.snapshot) {
          hasSnap = true;
          mrrCents += c.snapshot.mrrCents;
          rev30dCents += c.snapshot.revenue30dCents;
          activeSubs += c.snapshot.activeSubscribers;
          paidCount30d += c.snapshot.paidCount30d;
          if (c.snapshot.totalSubscriptionsKnown > 0 || c.snapshot.mrrCents > 0) {
            hasSubs = true;
          }
          currency = c.snapshot.currency || currency;
        }
      }
      if (hasSnap) {
        map.set(site.id, { mrrCents, rev30dCents, currency, activeSubs, paidCount30d, hasSubs });
      }
    }
    return map;
  }, [paymentsSummaryQuery.data?.connections, sites, projectBySiteId]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) => s.name.toLowerCase().includes(q) || s.domain.toLowerCase().includes(q)
    );
  }, [sites, search]);

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setCreating(true);
    try {
      const site = await createAnalyticsSite({ name: newName, domain: newDomain });
      await queryClient.invalidateQueries({ queryKey: ['analytics-sites'] });
      setAddOpen(false);
      setNewName('');
      setNewDomain('');
      setSnippetSite(site);
      notify(lang === 'zh' ? `已添加网站：${site.domain}` : `Added site: ${site.domain}`, 'success');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to create site.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSite = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAnalyticsSite(deleteTarget.id);
      await queryClient.invalidateQueries({ queryKey: ['analytics-sites'] });
      if (snippetSite?.id === deleteTarget.id) setSnippetSite(null);
      notify(lang === 'zh' ? '已删除统计站点' : 'Deleted analytics site', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.analytics.title}
          </h1>
          <p className="mt-0.5 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            {t.analytics.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sites.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void sitesQuery.refetch();
              }}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', sitesQuery.isFetching && 'animate-spin')} />
              {t.analytics.refresh}
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setAddError(null);
              setAddOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {t.analytics.addSite}
          </Button>
        </div>
      </div>

      {/* Loading / Empty / Cards */}
      {sitesQuery.isLoading ? (
        <Surface className="flex items-center justify-center py-16 text-sm text-[#71717A] dark:text-[#A1A1AA]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {lang === 'zh' ? '正在加载站点…' : 'Loading sites…'}
        </Surface>
      ) : sites.length === 0 ? (
        <Surface className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/30 dark:text-[#F6A082]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.analytics.emptyTitle}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#71717A] dark:text-[#A1A1AA]">
            {t.analytics.emptyDesc}
          </p>
          <Button
            variant="primary"
            className="mt-5"
            onClick={() => {
              setAddError(null);
              setAddOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.analytics.addSite}
          </Button>
        </Surface>
      ) : (
        <>
          {/* Search Bar */}
          {sites.length > 1 && (
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.analytics.searchPlaceholder}
                className="pl-9"
              />
            </div>
          )}

          {filteredSites.length === 0 ? (
            <Surface className="py-12 text-center text-sm text-[#71717A] dark:text-[#71717A]">
              {t.analytics.noMatchingSites}
            </Surface>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredSites.map((site) => {
                const siteUrl = buildSafeSiteUrl(site.domain);
                const linkedProject = projectBySiteId.get(site.id);
                return (
                  <Surface
                    key={site.id}
                    className="flex flex-col justify-between p-5 transition-colors hover:border-[#F4C8B8] dark:hover:border-[#E4643E]/50"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <Link
                          to="/analytics/$siteId"
                          params={{ siteId: site.id }}
                          className="group min-w-0 flex-1"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/35 dark:text-[#F6A082]">
                              <Globe className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <h2 className="truncate text-base font-semibold text-[#18181B] group-hover:text-[#C94B26] dark:text-[#FAFAFA] dark:group-hover:text-[#F6A082]">
                                {site.name}
                              </h2>
                              <p className="truncate font-mono text-xs text-[#71717A] dark:text-[#A1A1AA]">
                                {site.domain}
                              </p>
                            </div>
                          </div>
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSnippetSite(site)}
                          className="shrink-0 rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
                          title={t.analytics.installScript}
                          aria-label={t.analytics.installScript}
                        >
                          <Code2 className="h-4 w-4" />
                        </button>
                      </div>

                      {/* 24h KPI Strip */}
                      <div className="mt-4 grid grid-cols-2 gap-2.5">
                        <div className="rounded-lg bg-[#FAF9F7] px-3 py-2.5 dark:bg-[#121215]/80">
                          <div className="text-[12px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            {t.analytics.last24h} · {t.analytics.visitors}
                          </div>
                          <div className="mt-0.5 text-lg font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                            {(site.visitors24h ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#FAF9F7] px-3 py-2.5 dark:bg-[#121215]/80">
                          <div className="text-[12px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            {t.analytics.last24h} · {t.analytics.pageviews}
                          </div>
                          <div className="mt-0.5 text-lg font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                            {(site.pageviews24h ?? 0).toLocaleString()}
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const rev = paymentSummaryBySiteId.get(site.id);
                        if (!rev) return null;
                        return (
                          <div className="mt-2.5 flex items-center justify-between rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-xs tabular-nums dark:border-[#27272A] dark:bg-[#121215]/80">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#52525B] dark:text-[#D4D4D8]">
                              <CreditCard className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                              {rev.hasSubs ? t.payments.mrrCardSuffix : t.payments.rev30dCardSuffix}
                            </span>
                            <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                              {formatCurrencyCents(
                                rev.hasSubs ? rev.mrrCents : rev.rev30dCents,
                                rev.currency
                              )}{' '}
                              <span className="font-normal text-[#71717A] dark:text-[#A1A1AA]">
                                ·{' '}
                                {rev.hasSubs
                                  ? `${rev.activeSubs} ${t.payments.subsCardSuffix}`
                                  : `${rev.paidCount30d} ${t.payments.salesShort}`}
                              </span>
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 text-xs dark:border-[#27272A]">
                      <div className="flex min-w-0 items-center gap-3">
                        {linkedProject ? (
                          <Link
                            to="/projects/$projectId"
                            params={{ projectId: linkedProject.id }}
                            className="inline-flex min-w-0 items-center gap-1 font-medium text-[#52525B] hover:text-[#C94B26] dark:text-[#D4D4D8] dark:hover:text-[#F6A082]"
                            title={`${t.analytics.linkedProject}: ${linkedProject.name}`}
                          >
                            <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{linkedProject.name}</span>
                          </Link>
                        ) : siteUrl ? (
                          <a
                            href={siteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[#52525B] hover:text-[#C94B26] dark:text-[#D4D4D8] dark:hover:text-[#F6A082]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {t.analytics.openSite}
                          </a>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        {linkedProject && siteUrl && (
                          <a
                            href={siteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[#71717A] hover:text-[#C94B26] dark:text-[#A1A1AA] dark:hover:text-[#F6A082]"
                            title={t.analytics.openSite}
                            aria-label={t.analytics.openSite}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <Link
                          to="/analytics/$siteId"
                          params={{ siteId: site.id }}
                          className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline dark:text-[#F6A082]"
                        >
                          {t.analytics.viewStats}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </Surface>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Add Site Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={t.analytics.addSiteTitle}>
        <form onSubmit={handleCreateSite} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.analytics.siteNameLabel}
            </label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t.analytics.siteNamePlaceholder}
              required
              maxLength={80}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.analytics.domainLabel}
            </label>
            <Input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder={t.analytics.domainPlaceholder}
              required
              maxLength={253}
            />
            <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.analytics.domainHint}
            </p>
          </div>
          {addError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {addError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
              {t.analytics.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creating}>
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {creating ? t.analytics.creating : t.analytics.createSiteBtn}
            </Button>
          </div>
        </form>
      </Modal>

      <InstallSnippetModal
        site={snippetSite}
        onClose={() => setSnippetSite(null)}
        onRequestDelete={(site) => setDeleteTarget(site)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          void handleDeleteSite();
        }}
        title={t.analytics.deleteConfirmTitle}
        description={t.analytics.deleteConfirmDesc}
        details={
          deleteTarget ? (
            <div className="rounded-lg bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
              {deleteTarget.name} ({deleteTarget.domain})
            </div>
          ) : undefined
        }
        confirmLabel={t.analytics.delete}
        cancelLabel={t.analytics.cancel}
        loading={deleting}
      />
    </div>
  );
}

/**
 * Single-website analytics dashboard at `/analytics/$siteId`.
 */
export function AnalyticsSiteDetailPage({ siteId }: { siteId: string }) {
  const navigate = useNavigate();
  const { lang, t } = useI18n();
  const { data, notify } = useWorkspace();
  const queryClient = useQueryClient();

  const [dateRange, setDateRange] = useState<DateRangeValue>(() => {
    const today = getTodayDateKey();
    return { start: addDaysToDateKey(today, -6), end: today };
  });
  const [locationTab, setLocationTab] = useState<'country' | 'region'>('country');
  const [techTab, setTechTab] = useState<'device' | 'browser' | 'os'>('device');
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const [snippetSite, setSnippetSite] = useState<AnalyticsSite | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnalyticsSite | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sitesQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
  });

  const sites = sitesQuery.data ?? [];
  const activeSite = useMemo(
    () => sites.find((s) => s.id === siteId) ?? null,
    [sites, siteId]
  );

  const linkedProject = useMemo(
    () => (activeSite ? (data.projects ?? []).find((p) => p.analyticsSiteId === activeSite.id) ?? null : null),
    [activeSite, data.projects]
  );

  const statsQuery = useQuery({
    queryKey: ['analytics-stats', activeSite?.id, dateRange.start, dateRange.end],
    queryFn: () =>
      fetchAnalyticsStats({
        siteId: activeSite!.id,
        start: dateRange.start,
        end: dateRange.end,
      }),
    enabled: Boolean(activeSite?.id),
  });

  const countryNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([lang === 'zh' ? 'zh-CN' : 'en'], { type: 'region' });
    } catch {
      return null;
    }
  }, [lang]);

  const formatCountryLabel = (code: string): string => {
    if (!code || code === 'XX') return t.analytics.unknown;
    try {
      return countryNames?.of(code) || code;
    } catch {
      return code;
    }
  };

  const formatDeviceLabel = (device: string): string => {
    if (device === 'mobile') return t.analytics.mobile;
    if (device === 'tablet') return t.analytics.tablet;
    return t.analytics.desktop;
  };

  const handleDeleteSite = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAnalyticsSite(deleteTarget.id);
      await queryClient.invalidateQueries({ queryKey: ['analytics-sites'] });
      notify(lang === 'zh' ? '已删除统计站点' : 'Deleted analytics site', 'success');
      setDeleteTarget(null);
      setSnippetSite(null);
      navigate({ to: '/analytics' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const stats = statsQuery.data;
  const maxSeriesVal = useMemo(() => {
    if (!stats?.series?.length) return 1;
    return Math.max(1, ...stats.series.map((p) => p.pageviews));
  }, [stats?.series]);

  const activeHoveredPoint = useMemo(
    () => stats?.series.find((p) => p.date === hoveredDay) ?? null,
    [stats?.series, hoveredDay]
  );

  const renderBreakdownList = (
    items: AnalyticsBreakdownItem[],
    labelFn: (item: AnalyticsBreakdownItem) => string,
    opts?: {
      showDuration?: boolean;
      iconFn?: (item: AnalyticsBreakdownItem) => React.ReactNode;
      hrefFn?: (item: AnalyticsBreakdownItem) => string | null;
    }
  ) => {
    if (!items.length) {
      return (
        <div className="py-8 text-center text-xs text-[#71717A] dark:text-[#71717A]">
          {t.analytics.noTrafficYet}
        </div>
      );
    }
    const maxCount = Math.max(1, ...items.map((i) => (opts?.showDuration ? i.pageviews : i.visitors)));
    return (
      <div className="space-y-2">
        {items.map((item) => {
          const val = opts?.showDuration ? item.pageviews : item.visitors;
          const pct = Math.max(4, Math.round((val / maxCount) * 100));
          const href = opts?.hrefFn?.(item) ?? null;
          return (
            <div key={`${item.country ?? ''}:${item.name}`} className="relative overflow-hidden rounded-lg">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 rounded-lg bg-[#FDF1EC] dark:bg-[#431A0F]/25"
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-3 px-2.5 py-1.5 text-sm">
                <div className="flex min-w-0 items-center gap-2 text-[#18181B] dark:text-[#F4F4F5]">
                  {opts?.iconFn?.(item)}
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-w-0 items-center gap-1.5 font-medium hover:text-[#C94B26] hover:underline dark:hover:text-[#F6A082]"
                      title={href}
                    >
                      <span className="truncate">{labelFn(item)}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                    </a>
                  ) : (
                    <span className="truncate font-medium" title={labelFn(item)}>
                      {labelFn(item)}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3 tabular-nums text-xs">
                  {opts?.showDuration && typeof item.avgDurationSec === 'number' && (
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {formatDuration(item.avgDurationSec)}
                    </span>
                  )}
                  <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                    {val.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (sitesQuery.isLoading) {
    return (
      <Surface className="flex items-center justify-center py-16 text-sm text-[#71717A] dark:text-[#A1A1AA]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        {lang === 'zh' ? '正在加载站点…' : 'Loading sites…'}
      </Surface>
    );
  }

  if (!activeSite) {
    return (
      <Surface className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">{t.analytics.siteNotFound}</p>
        <Link to="/analytics" className="mt-4">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.analytics.backToAnalytics}
          </Button>
        </Link>
      </Surface>
    );
  }

  const siteUrl = buildSafeSiteUrl(activeSite.domain);

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="space-y-3">
        <Link
          to="/analytics"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.analytics.backToAnalytics}
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-2xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {activeSite.name}
              </h1>
              {sites.length > 1 && (
                <Select
                  value={activeSite.id}
                  onChange={(e) => {
                    navigate({ to: '/analytics/$siteId', params: { siteId: e.target.value } });
                  }}
                  aria-label={t.analytics.siteNameLabel}
                  className="py-1 text-xs"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.domain})
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <span className="font-mono">{activeSite.domain}</span>
              <span className="tabular-nums">
                {t.analytics.last24h}: {(activeSite.visitors24h ?? 0).toLocaleString()} {t.analytics.visitorsShort} ·{' '}
                {(activeSite.pageviews24h ?? 0).toLocaleString()} {t.analytics.viewsShort}
              </span>
              {linkedProject && (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: linkedProject.id }}
                  className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline dark:text-[#F6A082]"
                >
                  <FolderKanban className="h-3.5 w-3.5" />
                  {linkedProject.name}
                </Link>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {siteUrl && (
              <a
                href={siteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-[#27272A]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t.analytics.openSite}
              </a>
            )}
            <Button variant="secondary" size="sm" onClick={() => setSnippetSite(activeSite)}>
              <Code2 className="h-3.5 w-3.5" />
              {t.analytics.installScript}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void sitesQuery.refetch();
                void statsQuery.refetch();
              }}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', statsQuery.isFetching && 'animate-spin')} />
              {t.analytics.refresh}
            </Button>
            <DateRangePicker
              active
              value={dateRange}
              onApply={(next) => setDateRange(next)}
            />
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: t.analytics.visitors, value: (stats?.summary.visitors ?? 0).toLocaleString(), icon: Users },
          { label: t.analytics.pageviews, value: (stats?.summary.pageviews ?? 0).toLocaleString(), icon: Eye },
          { label: t.analytics.avgDuration, value: formatDuration(stats?.summary.avgDurationSec ?? 0), icon: Clock },
          { label: t.analytics.bounceRate, value: `${stats?.summary.bounceRate ?? 0}%`, icon: Activity },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Surface key={card.label} className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                <span>{card.label}</span>
                <Icon className="h-4 w-4 text-[#A1A1AA] dark:text-[#71717A]" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                {statsQuery.isLoading ? '—' : card.value}
              </div>
            </Surface>
          );
        })}
      </div>

      {/* Traffic Over Time Chart */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.analytics.trafficOverTime}
          </h2>
          <div className="flex items-center gap-4 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {activeHoveredPoint ? (
              <span className="tabular-nums font-medium text-[#18181B] dark:text-[#F4F4F5]">
                {activeHoveredPoint.date}: {activeHoveredPoint.visitors} {t.analytics.visitorsShort} ·{' '}
                {activeHoveredPoint.pageviews} {t.analytics.viewsShort}
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#C94B26] dark:bg-[#E4643E]" />
                  {t.analytics.visitors}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#F4C8B8] dark:bg-[#431A0F]" />
                  {t.analytics.pageviews}
                </span>
              </>
            )}
          </div>
        </div>

        {stats && stats.summary.pageviews === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">{t.analytics.noTrafficYet}</p>
            <Button variant="secondary" size="sm" onClick={() => setSnippetSite(activeSite)}>
              <Code2 className="h-3.5 w-3.5" />
              {t.analytics.openSnippetBtn}
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="flex h-44 min-w-[360px] items-end gap-1.5 border-b border-[#E6E4E0] px-1 pt-2 dark:border-[#27272A]">
              {(stats?.series ?? []).map((point) => {
                const pvHeight = point.pageviews > 0 ? Math.max(6, Math.round((point.pageviews / maxSeriesVal) * 100)) : 2;
                const vHeight = point.visitors > 0 ? Math.max(6, Math.round((point.visitors / maxSeriesVal) * 100)) : 0;
                const isHovered = hoveredDay === point.date;
                return (
                  <div
                    key={point.date}
                    onMouseEnter={() => setHoveredDay(point.date)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  >
                    <div className="relative flex h-full w-full max-w-[34px] items-end">
                      <div
                        className={cn(
                          'w-full rounded-t-sm transition-all',
                          point.pageviews > 0
                            ? isHovered
                              ? 'bg-[#F6A082] dark:bg-[#D95833]/60'
                              : 'bg-[#F4C8B8] dark:bg-[#431A0F]'
                            : 'bg-[#F0EEEA] dark:bg-[#27272A]/60'
                        )}
                        style={{ height: `${pvHeight}%` }}
                      />
                      {vHeight > 0 && (
                        <div
                          className={cn(
                            'absolute inset-x-0 bottom-0 rounded-t-sm transition-all',
                            isHovered
                              ? 'bg-[#B03E1E] dark:bg-[#F07C56]'
                              : 'bg-[#C94B26] dark:bg-[#E4643E]'
                          )}
                          style={{ height: `${vHeight}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex min-w-[360px] items-center justify-between gap-1 px-1 text-[12px] text-[#71717A] tabular-nums dark:text-[#71717A]">
              {(() => {
                const list = stats?.series ?? [];
                if (list.length === 0) return null;
                if (list.length <= 10) {
                  return list.map((p) => (
                    <span key={p.date} className="flex-1 text-center">
                      {formatShortDate(p.date)}
                    </span>
                  ));
                }
                return (
                  <>
                    <span>{formatShortDate(list[0].date)}</span>
                    <span>{formatShortDate(list[Math.floor(list.length / 2)].date)}</span>
                    <span>{formatShortDate(list[list.length - 1].date)}</span>
                  </>
                );
              })()}
            </div>
          </div>
        )}
      </Surface>

      {/* Stripe & Creem Revenue + Payment Status */}
      <PaymentRevenueSection
        siteId={activeSite.id}
        projectId={linkedProject?.id ?? null}
        projects={data.projects ?? []}
        analyticsSites={sites}
        visitorsPeriodCount={stats?.summary.visitors}
        defaultLabel={activeSite.name}
        timezone={data.timezone}
        onNotify={notify}
      />

      {/* Breakdown Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Location */}
        <Surface className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              <Globe className="h-4 w-4 text-[#71717A] dark:text-[#A1A1AA]" />
              {t.analytics.location}
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#F0EEEA] p-0.5 text-xs dark:bg-[#27272A]">
              {(['country', 'region'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setLocationTab(tab)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                    locationTab === tab
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  )}
                >
                  {t.analytics[tab]}
                </button>
              ))}
            </div>
          </div>
          {locationTab === 'country'
            ? renderBreakdownList(stats?.countries ?? [], (item) => formatCountryLabel(item.name))
            : renderBreakdownList(stats?.regions ?? [], (item) => {
                const name = item.name === 'Unknown' ? t.analytics.unknown : item.name;
                const c = item.country && item.country !== 'XX' ? ` · ${item.country}` : '';
                return `${name}${c}`;
              })}
        </Surface>

        {/* Devices & Tech */}
        <Surface className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              <Monitor className="h-4 w-4 text-[#71717A] dark:text-[#A1A1AA]" />
              {t.analytics.devicesTech}
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#F0EEEA] p-0.5 text-xs dark:bg-[#27272A]">
              {(['device', 'browser', 'os'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTechTab(tab)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                    techTab === tab
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  )}
                >
                  {t.analytics[tab]}
                </button>
              ))}
            </div>
          </div>
          {techTab === 'device'
            ? renderBreakdownList(stats?.devices ?? [], (item) => formatDeviceLabel(item.name), {
                iconFn: (item) =>
                  item.name === 'mobile' ? (
                    <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA]" />
                  ) : item.name === 'tablet' ? (
                    <Tablet className="h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA]" />
                  ) : (
                    <Monitor className="h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA]" />
                  ),
              })
            : techTab === 'browser'
              ? renderBreakdownList(stats?.browsers ?? [], (item) => item.name)
              : renderBreakdownList(stats?.oses ?? [], (item) => item.name)}
        </Surface>

        {/* Top Pages */}
        <Surface className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              <Eye className="h-4 w-4 text-[#71717A] dark:text-[#A1A1AA]" />
              {t.analytics.topPages}
            </div>
            <span className="text-xs text-[#71717A] dark:text-[#71717A]">
              {t.analytics.avgTimeShort} · {t.analytics.viewsShort}
            </span>
          </div>
          {renderBreakdownList(stats?.pages ?? [], (item) => item.name, {
            showDuration: true,
            hrefFn: (item) => buildSafeSiteUrl(activeSite.domain, item.name),
          })}
        </Surface>

        {/* Referrers */}
        <Surface className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              <Link2 className="h-4 w-4 text-[#71717A] dark:text-[#A1A1AA]" />
              {t.analytics.referrers}
            </div>
          </div>
          {renderBreakdownList(stats?.referrers ?? [], (item) =>
            item.name === 'Direct' ? t.analytics.direct : item.name
          )}
        </Surface>
      </div>

      <InstallSnippetModal
        site={snippetSite}
        onClose={() => setSnippetSite(null)}
        onRequestDelete={(site) => setDeleteTarget(site)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          void handleDeleteSite();
        }}
        title={t.analytics.deleteConfirmTitle}
        description={t.analytics.deleteConfirmDesc}
        details={
          deleteTarget ? (
            <div className="rounded-lg bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
              {deleteTarget.name} ({deleteTarget.domain})
            </div>
          ) : undefined
        }
        confirmLabel={t.analytics.delete}
        cancelLabel={t.analytics.cancel}
        loading={deleting}
      />
    </div>
  );
}
