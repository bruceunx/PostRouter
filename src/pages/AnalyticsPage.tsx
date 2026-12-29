import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Check,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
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

export function AnalyticsPage() {
  const { lang, t } = useI18n();
  const { notify } = useWorkspace();
  const queryClient = useQueryClient();

  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [dateRange, setDateRange] = useState<DateRangeValue>(() => {
    const today = getTodayDateKey();
    return { start: addDaysToDateKey(today, -6), end: today };
  });
  const [locationTab, setLocationTab] = useState<'country' | 'region'>('country');
  const [techTab, setTechTab] = useState<'device' | 'browser' | 'os'>('device');
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [snippetSite, setSnippetSite] = useState<AnalyticsSite | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AnalyticsSite | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sitesQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
  });

  const sites = sitesQuery.data ?? [];
  const activeSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0] ?? null,
    [sites, selectedSiteId]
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

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setCreating(true);
    try {
      const site = await createAnalyticsSite({ name: newName, domain: newDomain });
      await queryClient.invalidateQueries({ queryKey: ['analytics-sites'] });
      setSelectedSiteId(site.id);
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
      if (selectedSiteId === deleteTarget.id) setSelectedSiteId('');
      if (snippetSite?.id === deleteTarget.id) setSnippetSite(null);
      notify(lang === 'zh' ? '已删除统计站点' : 'Deleted analytics site', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopySnippet = async (siteKey: string) => {
    try {
      await navigator.clipboard.writeText(buildAnalyticsSnippet(siteKey));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify(lang === 'zh' ? '复制失败，请手动选中复制' : 'Could not copy — select and copy manually.', 'warning');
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
        <div className="py-8 text-center text-xs text-[#667085] dark:text-[#64748B]">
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
                className="pointer-events-none absolute inset-y-0 left-0 rounded-lg bg-[#EFF6FF] dark:bg-[#1E3A8A]/25"
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-3 px-2.5 py-1.5 text-sm">
                <div className="flex min-w-0 items-center gap-2 text-[#101828] dark:text-[#F1F5F9]">
                  {opts?.iconFn?.(item)}
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-w-0 items-center gap-1.5 font-medium hover:text-[#1D4ED8] hover:underline dark:hover:text-[#93C5FD]"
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
                    <span className="text-[#667085] dark:text-[#94A3B8]">
                      {formatDuration(item.avgDurationSec)}
                    </span>
                  )}
                  <span className="font-semibold text-[#101828] dark:text-[#F8FAFC]">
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.analytics.title}
          </h1>
          <p className="mt-0.5 text-sm text-[#667085] dark:text-[#94A3B8]">
            {t.analytics.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeSite && (
            <>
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
            </>
          )}
          <Button variant="primary" size="sm" onClick={() => { setAddError(null); setAddOpen(true); }}>
            <Plus className="h-3.5 w-3.5" />
            {t.analytics.addSite}
          </Button>
        </div>
      </div>

      {/* Loading sites */}
      {sitesQuery.isLoading ? (
        <Surface className="flex items-center justify-center py-16 text-sm text-[#667085] dark:text-[#94A3B8]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {lang === 'zh' ? '正在加载站点…' : 'Loading sites…'}
        </Surface>
      ) : sites.length === 0 ? (
        <Surface className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/30 dark:text-[#93C5FD]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.analytics.emptyTitle}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-[#667085] dark:text-[#94A3B8]">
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
          {/* Controls Row */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                value={activeSite?.id ?? ''}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                aria-label={t.analytics.siteNameLabel}
                className="min-w-[220px]"
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name} ({site.domain})
                  </option>
                ))}
              </Select>
              {activeSite && (() => {
                const siteUrl = buildSafeSiteUrl(activeSite.domain);
                return (
                  <div className="flex flex-wrap items-center gap-3">
                    {siteUrl && (
                      <a
                        href={siteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] hover:text-[#1D4ED8] dark:border-[#334155] dark:bg-[#111827] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B] dark:hover:text-[#93C5FD]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.analytics.openSite}</span>
                      </a>
                    )}
                    <span className="text-xs text-[#667085] tabular-nums dark:text-[#94A3B8]">
                      {t.analytics.last24h}: {(activeSite.visitors24h ?? 0).toLocaleString()} {t.analytics.visitorsShort} ·{' '}
                      {(activeSite.pageviews24h ?? 0).toLocaleString()} {t.analytics.viewsShort}
                    </span>
                  </div>
                );
              })()}
            </div>
            <div className="flex items-center gap-2">
              <DateRangePicker
                active
                value={dateRange}
                onApply={(next) => setDateRange(next)}
              />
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
                  <div className="flex items-center justify-between text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
                    <span>{card.label}</span>
                    <Icon className="h-4 w-4 text-[#98A2B3] dark:text-[#64748B]" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
                    {statsQuery.isLoading ? '—' : card.value}
                  </div>
                </Surface>
              );
            })}
          </div>

          {/* Traffic Over Time Chart */}
          <Surface className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                {t.analytics.trafficOverTime}
              </h2>
              <div className="flex items-center gap-4 text-xs text-[#667085] dark:text-[#94A3B8]">
                {activeHoveredPoint ? (
                  <span className="tabular-nums font-medium text-[#101828] dark:text-[#F1F5F9]">
                    {activeHoveredPoint.date}: {activeHoveredPoint.visitors} {t.analytics.visitorsShort} ·{' '}
                    {activeHoveredPoint.pageviews} {t.analytics.viewsShort}
                  </span>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#1D4ED8] dark:bg-[#3B82F6]" />
                      {t.analytics.visitors}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#BFDBFE] dark:bg-[#1E3A8A]" />
                      {t.analytics.pageviews}
                    </span>
                  </>
                )}
              </div>
            </div>

            {stats && stats.summary.pageviews === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                <p className="text-sm text-[#667085] dark:text-[#94A3B8]">{t.analytics.noTrafficYet}</p>
                {activeSite && (
                  <Button variant="secondary" size="sm" onClick={() => setSnippetSite(activeSite)}>
                    <Code2 className="h-3.5 w-3.5" />
                    {t.analytics.openSnippetBtn}
                  </Button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div className="flex h-44 min-w-[360px] items-end gap-1.5 border-b border-[#E4E7EC] px-1 pt-2 dark:border-[#1E293B]">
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
                                  ? 'bg-[#93C5FD] dark:bg-[#2563EB]/60'
                                  : 'bg-[#BFDBFE] dark:bg-[#1E3A8A]'
                                : 'bg-[#F2F4F7] dark:bg-[#1E293B]/60'
                            )}
                            style={{ height: `${pvHeight}%` }}
                          />
                          {vHeight > 0 && (
                            <div
                              className={cn(
                                'absolute inset-x-0 bottom-0 rounded-t-sm transition-all',
                                isHovered
                                  ? 'bg-[#1E40AF] dark:bg-[#60A5FA]'
                                  : 'bg-[#1D4ED8] dark:bg-[#3B82F6]'
                              )}
                              style={{ height: `${vHeight}%` }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex min-w-[360px] items-center justify-between gap-1 px-1 text-[11px] text-[#667085] tabular-nums dark:text-[#64748B]">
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

          {/* Breakdown Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Location */}
            <Surface className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  <Globe className="h-4 w-4 text-[#667085] dark:text-[#94A3B8]" />
                  {t.analytics.location}
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-[#F2F4F7] p-0.5 text-xs dark:bg-[#1E293B]">
                  {(['country', 'region'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setLocationTab(tab)}
                      className={cn(
                        'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                        locationTab === tab
                          ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                          : 'text-[#667085] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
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
                <div className="flex items-center gap-2 text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  <Monitor className="h-4 w-4 text-[#667085] dark:text-[#94A3B8]" />
                  {t.analytics.devicesTech}
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-[#F2F4F7] p-0.5 text-xs dark:bg-[#1E293B]">
                  {(['device', 'browser', 'os'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setTechTab(tab)}
                      className={cn(
                        'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                        techTab === tab
                          ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                          : 'text-[#667085] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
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
                        <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#667085] dark:text-[#94A3B8]" />
                      ) : item.name === 'tablet' ? (
                        <Tablet className="h-3.5 w-3.5 shrink-0 text-[#667085] dark:text-[#94A3B8]" />
                      ) : (
                        <Monitor className="h-3.5 w-3.5 shrink-0 text-[#667085] dark:text-[#94A3B8]" />
                      ),
                  })
                : techTab === 'browser'
                  ? renderBreakdownList(stats?.browsers ?? [], (item) => item.name)
                  : renderBreakdownList(stats?.oses ?? [], (item) => item.name)}
            </Surface>

            {/* Top Pages */}
            <Surface className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  <Eye className="h-4 w-4 text-[#667085] dark:text-[#94A3B8]" />
                  {t.analytics.topPages}
                </div>
                <span className="text-xs text-[#667085] dark:text-[#64748B]">
                  {t.analytics.avgTimeShort} · {t.analytics.viewsShort}
                </span>
              </div>
              {renderBreakdownList(stats?.pages ?? [], (item) => item.name, {
                showDuration: true,
                hrefFn: (item) => (activeSite ? buildSafeSiteUrl(activeSite.domain, item.name) : null),
              })}
            </Surface>

            {/* Referrers */}
            <Surface className="p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                <Link2 className="h-4 w-4 text-[#667085] dark:text-[#94A3B8]" />
                {t.analytics.referrers}
              </div>
              {renderBreakdownList(stats?.referrers ?? [], (item) =>
                item.name === 'Direct' ? t.analytics.direct : item.name
              )}
            </Surface>
          </div>
        </>
      )}

      {/* Add Site Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={t.analytics.addSiteTitle}>
        <form onSubmit={handleCreateSite} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#344054] dark:text-[#CBD5E1]">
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
            <label className="mb-1.5 block text-xs font-medium text-[#344054] dark:text-[#CBD5E1]">
              {t.analytics.domainLabel}
            </label>
            <Input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder={t.analytics.domainPlaceholder}
              required
              maxLength={253}
            />
            <p className="mt-1 text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.analytics.domainHint}
            </p>
          </div>
          {addError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {addError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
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

      {/* Install Snippet Modal */}
      <Modal
        open={Boolean(snippetSite)}
        onClose={() => {
          setSnippetSite(null);
          setCopied(false);
        }}
        title={snippetSite ? `${t.analytics.installTitle} — ${snippetSite.name}` : t.analytics.installTitle}
      >
        {snippetSite && (
          <div className="space-y-4">
            <p className="text-sm text-[#475467] dark:text-[#CBD5E1]">{t.analytics.installDesc}</p>
            <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-3 font-mono text-xs break-all text-[#101828] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]">
              {buildAnalyticsSnippet(snippetSite.siteKey)}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
              <span>
                {t.analytics.siteKeyLabel}: <code className="font-mono">{snippetSite.siteKey}</code>
              </span>
              <Button variant="primary" size="sm" onClick={() => handleCopySnippet(snippetSite.siteKey)}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? t.analytics.copied : t.analytics.copySnippet}
              </Button>
            </div>
            <p className="rounded-lg bg-[#F9FAFB] px-3 py-2 text-xs text-[#667085] dark:bg-[#0F172A]/70 dark:text-[#94A3B8]">
              {t.analytics.retentionNote}
            </p>
            <div className="flex items-center justify-between border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => setDeleteTarget(snippetSite)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t.analytics.deleteSite}
              </Button>
              <div className="flex items-center gap-2">
                {(() => {
                  const snippetUrl = buildSafeSiteUrl(snippetSite.domain);
                  return snippetUrl ? (
                    <a
                      href={snippetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#101828] transition-colors hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t.analytics.openSite}
                    </a>
                  ) : null;
                })()}
                <Button type="button" variant="secondary" size="sm" onClick={() => setSnippetSite(null)}>
                  {lang === 'zh' ? '关闭' : 'Close'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirm Modal */}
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
            <div className="rounded-lg bg-[#F9FAFB] px-3 py-2 text-xs font-medium text-[#344054] dark:bg-[#0F172A] dark:text-[#CBD5E1]">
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
