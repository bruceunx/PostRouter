import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  BookmarkCheck,
  BookmarkPlus,
  ExternalLink,
  FilePlus2,
  Languages,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_FEED_SUBSCRIPTIONS,
  FEED_PROVIDER_META,
  FEED_SECTION_PRESETS,
  type FeedArticleItem,
  type FeedProvider,
  type FeedSubscriptionConfig,
} from '../../shared/newsFeeds';
import { requestAiAssist, TARGET_LANGUAGES } from '@/src/lib/aiApi';
import { fetchFeedsFromServer } from '@/src/lib/feedsApi';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, EmptyState, Input, Modal, PageHeader, SafeImage, Select, Surface } from '@/src/components/ui';
import { Pagination, usePagination } from '@/src/components/Pagination';

const PROVIDERS: FeedProvider[] = [
  'wsj',
  'bloomberg',
  'hacker_news',
  'google_trends',
  'github_trending',
];

function normalizeUrlKey(raw: string): string {
  try {
    const p = new URL(raw.trim());
    p.hash = '';
    return p.toString().replace(/\/+$/, '').toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const p = new URL(raw.trim());
    if (p.protocol === 'https:' || p.protocol === 'http:') return p.toString();
    return null;
  } catch {
    return null;
  }
}

function safeThumbnailUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const p = new URL(raw.trim());
    if (p.protocol === 'https:') return p.toString();
    return null;
  } catch {
    return null;
  }
}

function getBloombergSectionName(label: string): string {
  const cleaned = label.replace(/^Bloomberg\s*·\s*/i, '').trim();
  return cleaned || 'News';
}

function FeedArticleThumbnail({
  item,
  thumb,
  href,
}: {
  item: FeedArticleItem;
  thumb: string | null;
  href: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isBloomberg = item.provider === 'bloomberg';
  const isGitHub = item.provider === 'github_trending';
  const usesDirectFallbackImg = isBloomberg || isGitHub;

  if (thumb && !imgFailed) {
    return (
      <a
        href={href || '#'}
        target="_blank"
        rel="noopener noreferrer"
        className="hidden sm:block shrink-0 overflow-hidden rounded-lg border border-[#E4E7EC] dark:border-[#334155]"
      >
        {usesDirectFallbackImg ? (
          <img
            src={thumb}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={cn(
              'h-20 w-28',
              isGitHub ? 'bg-[#F6F8FA] object-cover dark:bg-[#0D1117]' : 'object-cover'
            )}
          />
        ) : (
          <SafeImage
            src={thumb}
            alt={item.title}
            className="h-20 w-28 object-cover"
          />
        )}
      </a>
    );
  }

  if (isBloomberg) {
    return (
      <a
        href={href || '#'}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={item.title}
        className="hidden sm:flex h-20 w-28 shrink-0 flex-col items-center justify-center rounded-lg border border-[#1E293B] bg-[#0B0F17] px-2 text-center text-white transition-colors hover:bg-[#111827]"
      >
        <span className="font-display text-sm font-bold tracking-tight text-white">
          Bloomberg
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[#94A3B8] truncate max-w-full">
          {getBloombergSectionName(item.subscriptionLabel)}
        </span>
      </a>
    );
  }

  if (isGitHub) {
    return (
      <a
        href={href || '#'}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={item.title}
        className="hidden sm:flex h-20 w-28 shrink-0 flex-col items-center justify-center rounded-lg border border-[#30363D] bg-[#0D1117] px-2 text-center text-white transition-colors hover:bg-[#161B22]"
      >
        <span className="font-display text-sm font-semibold tracking-tight text-white">
          GitHub
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[#8B949E] truncate max-w-full">
          {item.title.split('/')[1] || 'Repo'}
        </span>
      </a>
    );
  }

  return null;
}

export function FeedsPage() {
  const navigate = useNavigate();
  const { lang, t } = useI18n();
  const {
    data,
    addMaterial,
    addFeedSubscription,
    updateFeedSubscription,
    deleteFeedSubscription,
    applyFeedFetchResults,
    dismissFeedItem,
    resetFeedSubscriptions,
    clearFeedItems,
    notify,
  } = useWorkspace();

  const subscriptions = useMemo(
    () =>
      (data.feedSubscriptions ?? DEFAULT_FEED_SUBSCRIPTIONS).filter(
        (s) => (s.provider as string) !== 'google_news'
      ),
    [data.feedSubscriptions]
  );
  const feedItems = useMemo(
    () => (data.feedItems ?? []).filter((item) => (item.provider as string) !== 'google_news'),
    [data.feedItems]
  );
  const materials = data.materials ?? [];

  const [providerFilter, setProviderFilter] = useState<'all' | FeedProvider>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unsaved' | 'saved'>('all');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncingSubId, setSyncingSubId] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);

  const [translateLang, setTranslateLang] = useState(() =>
    lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'
  );
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<
    Record<string, { lang: string; title: string; summary: string; showTranslated: boolean }>
  >({});

  // Add subscription form state
  const [newProvider, setNewProvider] = useState<FeedProvider>('hacker_news');
  const [newSection, setNewSection] = useState('search');
  const [newQuery, setNewQuery] = useState('');
  const [newMinPoints, setNewMinPoints] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const availableSections = useMemo(
    () => FEED_SECTION_PRESETS.filter((p) => p.provider === newProvider && !p.legacy),
    [newProvider]
  );

  const selectedPreset = useMemo(
    () => availableSections.find((p) => p.section === newSection) ?? availableSections[0],
    [availableSections, newSection]
  );

  const savedMaterialByUrl = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of materials) {
      map.set(normalizeUrlKey(m.sourceUrl), m.id);
    }
    return map;
  }, [materials]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feedItems.filter((item) => {
      if (providerFilter !== 'all' && item.provider !== providerFilter) return false;
      const isSaved = savedMaterialByUrl.has(normalizeUrlKey(item.url));
      if (statusFilter === 'unsaved' && isSaved) return false;
      if (statusFilter === 'saved' && !isSaved) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.sourceName} ${item.subscriptionLabel} ${item.author}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [feedItems, providerFilter, savedMaterialByUrl, search, statusFilter]);

  const pagination = usePagination(filteredItems.length, {
    defaultPageSize: 20,
    resetKey: `${providerFilter}|${statusFilter}|${search}`,
  });

  const pagedItems = useMemo(
    () => filteredItems.slice(pagination.startIndex, pagination.endIndex),
    [filteredItems, pagination.endIndex, pagination.startIndex]
  );

  const countsByProvider = useMemo(() => {
    const counts: Record<'all' | FeedProvider, number> = {
      all: feedItems.length,
      wsj: 0,
      bloomberg: 0,
      hacker_news: 0,
      google_trends: 0,
      github_trending: 0,
    };
    for (const item of feedItems) {
      counts[item.provider]++;
    }
    return counts;
  }, [feedItems]);

  const handleSyncSubscriptions = async (targets: FeedSubscriptionConfig[], singleId?: string) => {
    const active = targets.filter((s) => s.enabled || singleId);
    if (active.length === 0) {
      notify(
        lang === 'zh' ? '请先在“管理订阅”中启用至少一个订阅源' : 'Enable at least one feed in Manage Feeds first.',
        'warning'
      );
      return;
    }
    if (singleId) setSyncingSubId(singleId);
    else setSyncing(true);

    const res = await fetchFeedsFromServer(active);

    if (singleId) setSyncingSubId(null);
    else setSyncing(false);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    const stats = applyFeedFetchResults(res.results);
    if (stats.failed > 0 && stats.added === 0 && stats.updated === 0) {
      notify(
        lang === 'zh'
          ? `同步失败（${stats.failed} 个订阅源出错）`
          : `Sync failed for ${stats.failed} feed(s). Check Manage Feeds for details.`,
        'error'
      );
      return;
    }
    if (stats.failed > 0) {
      notify(
        lang === 'zh'
          ? `新增 ${stats.added} 条，更新 ${stats.updated} 条（${stats.failed} 个失败）`
          : `Added ${stats.added} new, updated ${stats.updated} (${stats.failed} failed)`,
        'warning'
      );
    } else {
      notify(
        lang === 'zh'
          ? `已同步：新增 ${stats.added} 条，更新 ${stats.updated} 条`
          : `Synced: ${stats.added} new, ${stats.updated} updated`,
        'success'
      );
    }
  };

  const handleSaveToMaterials = (item: FeedArticleItem): string => {
    const existingId = savedMaterialByUrl.get(normalizeUrlKey(item.url));
    if (existingId) {
      return existingId;
    }
    const tr = translations[item.id];
    const hasTranslation = Boolean(tr && tr.showTranslated);
    const title = hasTranslation && tr?.title ? tr.title : item.title;
    const summaryText = hasTranslation && tr?.summary ? tr.summary : item.summary;
    const extraParts: string[] = [];
    if (item.discussionUrl) {
      extraParts.push(`Discussion: ${item.discussionUrl}`);
    }
    const content = [summaryText, ...extraParts].filter(Boolean).join('\n\n').slice(0, 30000);
    const thumb = safeThumbnailUrl(item.thumbnailUrl) ?? undefined;
    const tagSeed = [FEED_PROVIDER_META[item.provider].shortName.toLowerCase().replace(/\s+/g, '-')];
    const created = addMaterial({
      title: title.slice(0, 200),
      content,
      excerpt: summaryText.slice(0, 700),
      sourceUrl: item.url.slice(0, 1000),
      sourceType: 'blog',
      siteName: (item.sourceName || FEED_PROVIDER_META[item.provider].shortName).slice(0, 120),
      author: (item.author || '').slice(0, 120),
      thumbnailUrl: thumb,
      imageUrls: thumb ? [thumb] : undefined,
      mediaType: thumb ? 'image' : 'text',
      publishedAt: item.publishedAt,
      metrics:
        typeof item.points === 'number' || typeof item.commentsCount === 'number'
          ? {
              likes: item.points,
              comments: item.commentsCount,
            }
          : undefined,
      tags: tagSeed,
      notes: '',
    });
    return created.id;
  };

  const handleCreatePost = (item: FeedArticleItem) => {
    const matId = handleSaveToMaterials(item);
    navigate({ to: '/posts/new', search: { materialId: matId } });
  };

  const handleTranslateItem = async (item: FeedArticleItem) => {
    if (translatingId) return;
    const existing = translations[item.id];
    if (existing && existing.lang === translateLang) {
      setTranslations((prev) => ({
        ...prev,
        [item.id]: { ...existing, showTranslated: !existing.showTranslated },
      }));
      return;
    }

    setTranslatingId(item.id);
    const res = await requestAiAssist({
      action: 'translate',
      title: item.title,
      body: item.summary || item.title,
      targetLanguage: translateLang,
      platform: 'general',
    });
    setTranslatingId(null);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    setTranslations((prev) => ({
      ...prev,
      [item.id]: {
        lang: translateLang,
        title: res.title || item.title,
        summary: item.summary ? res.body || item.summary : '',
        showTranslated: true,
      },
    }));
  };

  const handleAddSubscription = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPreset) return;
    const query = newQuery.trim();
    if (selectedPreset.supportsQuery && !query) {
      notify(
        lang === 'zh' ? '请填写订阅关键词' : 'Please enter a keyword or topic.',
        'warning'
      );
      return;
    }
    const providerShort = FEED_PROVIDER_META[newProvider].shortName;
    const sectionText = lang === 'zh' ? selectedPreset.labelZh : selectedPreset.labelEn;
    const autoLabel = query
      ? `${providerShort} · ${query}`
      : `${providerShort} · ${sectionText}`;
    const minPtsNum = newMinPoints.trim() ? Number(newMinPoints.trim()) : undefined;
    const created = addFeedSubscription({
      provider: newProvider,
      section: selectedPreset.section,
      label: (newLabel.trim() || autoLabel).slice(0, 120),
      query: selectedPreset.supportsQuery ? query.slice(0, 120) : undefined,
      minPoints:
        newProvider === 'hacker_news' && Number.isFinite(minPtsNum) && (minPtsNum ?? 0) > 0
          ? Math.round(minPtsNum!)
          : undefined,
      enabled: true,
    });
    setNewQuery('');
    setNewMinPoints('');
    setNewLabel('');
    void handleSyncSubscriptions([created], created.id);
  };

  const showPaywallNote =
    providerFilter === 'all' || providerFilter === 'wsj' || providerFilter === 'bloomberg';

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.feeds.title}
        description={t.feeds.desc}
        actions={
          <>
            <Button variant="secondary" onClick={() => setManageOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" />
              {t.feeds.manageFeeds}
              <span className="font-mono text-xs text-[#667085] tabular-nums dark:text-[#94A3B8]">
                ({subscriptions.filter((s) => s.enabled).length})
              </span>
            </Button>
            <Button
              variant="primary"
              disabled={syncing}
              onClick={() => void handleSyncSubscriptions(subscriptions)}
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {syncing ? t.feeds.refreshing : t.feeds.refreshAll}
            </Button>
          </>
        }
      />

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F2F4F7] p-1 dark:bg-[#1E293B]/60">
            <button
              type="button"
              onClick={() => setProviderFilter('all')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                providerFilter === 'all'
                  ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                  : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
              )}
            >
              {t.feeds.allSources}
              <span className="font-mono text-[11px] opacity-65 tabular-nums">
                {countsByProvider.all}
              </span>
            </button>
            {PROVIDERS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setProviderFilter(p)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  providerFilter === p
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                )}
              >
                {FEED_PROVIDER_META[p].shortName}
                <span className="font-mono text-[11px] opacity-65 tabular-nums">
                  {countsByProvider[p]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F2F4F7] p-1 dark:bg-[#1E293B]/60">
              {(['all', 'unsaved', 'saved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                    statusFilter === st
                      ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                      : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                  )}
                >
                  {st === 'all'
                    ? t.feeds.statusAll
                    : st === 'unsaved'
                      ? t.feeds.statusUnsaved
                      : t.feeds.statusSaved}
                </button>
              ))}
            </div>

            <Select
              aria-label={t.feeds.targetLangLabel}
              value={translateLang}
              onChange={(e) => setTranslateLang(e.target.value)}
              className="h-9 py-1 text-xs"
            >
              {TARGET_LANGUAGES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {lang === 'zh' ? opt.labelZh : opt.labelEn}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085] dark:text-[#64748B]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.feeds.searchPlaceholder}
              className="pl-9 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828] cursor-pointer dark:text-[#64748B] dark:hover:text-[#F1F5F9]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {showPaywallNote && (
            <p className="text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.feeds.paywallReminder}
            </p>
          )}
        </div>
      </div>

      {/* Article List */}
      {feedItems.length === 0 ? (
        <EmptyState
          title={t.feeds.emptyTitle}
          description={t.feeds.emptyDesc}
          action={
            <Button
              variant="primary"
              disabled={syncing}
              onClick={() => void handleSyncSubscriptions(subscriptions)}
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {syncing ? t.feeds.refreshing : t.feeds.refreshAll}
            </Button>
          }
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState title={t.feeds.noMatchesTitle} description={t.feeds.noMatchesDesc} />
      ) : (
        <Surface className="overflow-hidden">
          <div className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
          {pagedItems.map((item) => {
            const href = safeExternalUrl(item.url);
            const discussionHref = safeExternalUrl(item.discussionUrl);
            const thumb = safeThumbnailUrl(item.thumbnailUrl);
            const isSaved = savedMaterialByUrl.has(normalizeUrlKey(item.url));
            const tr = translations[item.id];
            const showingTranslated = Boolean(tr && tr.showTranslated);
            const displayTitle = showingTranslated && tr?.title ? tr.title : item.title;
            const displaySummary = showingTranslated && tr ? tr.summary : item.summary;
            const isTranslating = translatingId === item.id;

            return (
              <article
                key={item.id}
                className="flex flex-col gap-3 p-4 sm:p-5 transition-colors hover:bg-[#F9FAFB]/70 dark:hover:bg-[#1E293B]/30"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {/* Quiet inline metadata kicker */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                      <span className="font-semibold text-[#101828] dark:text-[#E2E8F0]">
                        {FEED_PROVIDER_META[item.provider].shortName}
                      </span>
                      {item.sourceName &&
                        item.sourceName !== FEED_PROVIDER_META[item.provider].shortName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]">{item.sourceName}</span>
                          </>
                        )}
                      {item.author && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[140px]">{item.author}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] tabular-nums">
                        {formatDateTimeInTz(item.publishedAt, data.timezone)}
                      </span>
                      {typeof item.points === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {item.points.toLocaleString()}{' '}
                            {item.provider === 'github_trending'
                              ? t.feeds.starsLabel
                              : t.feeds.pointsLabel}
                          </span>
                        </>
                      )}
                      {typeof item.commentsCount === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {item.commentsCount} {t.feeds.commentsLabel}
                          </span>
                        </>
                      )}
                      {showingTranslated && tr && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                            {tr.lang}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Headline */}
                    <h2 className="font-display text-base font-semibold leading-snug text-[#101828] dark:text-[#F8FAFC]">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                        >
                          {displayTitle}
                        </a>
                      ) : (
                        displayTitle
                      )}
                    </h2>

                    {/* Plain-text summary */}
                    {displaySummary && (
                      <p className="line-clamp-3 text-sm leading-relaxed text-[#475467] dark:text-[#94A3B8]">
                        {displaySummary}
                      </p>
                    )}
                  </div>

                  <FeedArticleThumbnail
                    key={`${item.id}:${thumb ?? ''}`}
                    item={item}
                    thumb={thumb}
                    href={href}
                  />
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={isSaved ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => {
                        if (isSaved) {
                          navigate({ to: '/materials' });
                        } else {
                          handleSaveToMaterials(item);
                        }
                      }}
                    >
                      {isSaved ? (
                        <BookmarkCheck className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
                      ) : (
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      )}
                      {isSaved ? t.feeds.savedInMaterials : t.feeds.saveToMaterials}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCreatePost(item)}
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      {t.feeds.createPost}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isTranslating}
                      onClick={() => void handleTranslateItem(item)}
                    >
                      {isTranslating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Languages className="h-3.5 w-3.5" />
                      )}
                      {isTranslating
                        ? t.feeds.translating
                        : showingTranslated
                          ? t.feeds.showOriginal
                          : t.feeds.translate}
                    </Button>

                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#344054] whitespace-nowrap hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t.feeds.openArticle}
                      </a>
                    )}

                    {discussionHref && discussionHref !== href && (
                      <a
                        href={discussionHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#344054] whitespace-nowrap hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        {item.provider === 'google_trends'
                          ? t.feeds.viewTrend
                          : t.feeds.hnComments}
                      </a>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => dismissFeedItem(item.id)}
                    aria-label={t.feeds.dismiss}
                    title={t.feeds.dismiss}
                    className="rounded-lg p-1.5 text-[#667085] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#450A0A]/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
          </div>
          <Pagination
            variant="embedded"
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={filteredItems.length}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </Surface>
      )}

      {/* Manage Subscriptions Modal */}
      <Modal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        title={t.feeds.manageTitle}
        description={t.feeds.manageDesc}
        wide
      >
        <div className="space-y-6">
          {/* Add Subscription Form */}
          <form
            onSubmit={handleAddSubscription}
            className="space-y-4 rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]/70"
          >
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.feeds.addFeedHeading}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.feeds.providerLabel}
                </label>
                <Select
                  value={newProvider}
                  onChange={(e) => {
                    const nextP = e.target.value as FeedProvider;
                    setNewProvider(nextP);
                    const first = FEED_SECTION_PRESETS.find((p) => p.provider === nextP && !p.legacy);
                    if (first) setNewSection(first.section);
                  }}
                  className="w-full"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {lang === 'zh' ? FEED_PROVIDER_META[p].nameZh : FEED_PROVIDER_META[p].nameEn}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.feeds.sectionLabel}
                </label>
                <Select
                  value={selectedPreset?.section ?? ''}
                  onChange={(e) => setNewSection(e.target.value)}
                  className="w-full"
                >
                  {availableSections.map((sec) => (
                    <option key={sec.section} value={sec.section}>
                      {lang === 'zh' ? sec.labelZh : sec.labelEn}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {selectedPreset?.supportsQuery && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.feeds.queryLabel}
                  </label>
                  <Input
                    value={newQuery}
                    onChange={(e) => setNewQuery(e.target.value)}
                    placeholder={t.feeds.queryPlaceholder}
                    required
                  />
                </div>
              )}
              {newProvider === 'hacker_news' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                    {t.feeds.minPointsLabel}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={5000}
                    value={newMinPoints}
                    onChange={(e) => setNewMinPoints(e.target.value)}
                    placeholder="e.g. 100"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                  {t.feeds.customLabel}
                </label>
                <Input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Optional display name"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.feeds.addFeedBtn}
              </Button>
            </div>
          </form>

          {/* Current Subscriptions List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
                {t.feeds.activeSubsHeading} ({subscriptions.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    resetFeedSubscriptions();
                    void handleSyncSubscriptions(DEFAULT_FEED_SUBSCRIPTIONS);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '重置为默认订阅' : 'Reset Defaults'}
                </Button>
                {feedItems.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => clearFeedItems()}
                  >
                    {t.feeds.clearInbox}
                  </Button>
                )}
              </div>
            </div>

            {subscriptions.length === 0 ? (
              <p className="text-sm text-[#667085] dark:text-[#94A3B8]">{t.feeds.noSubs}</p>
            ) : (
              <div className="divide-y divide-[#E4E7EC] rounded-xl border border-[#E4E7EC] dark:divide-[#1E293B] dark:border-[#334155]">
                {subscriptions.map((sub) => {
                  const isRowSyncing = syncingSubId === sub.id;
                  return (
                    <div
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sub.enabled}
                          onChange={(e) =>
                            updateFeedSubscription(sub.id, { enabled: e.target.checked })
                          }
                          className="mt-1 h-4 w-4 rounded border-[#D0D5DD] text-[#1D4ED8] focus:ring-[#1D4ED8]"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                            {sub.label}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                            <span>{FEED_PROVIDER_META[sub.provider].shortName}</span>
                            {sub.query && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>&ldquo;{sub.query}&rdquo;</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {sub.lastFetchedAt
                                ? `${t.feeds.lastSynced} ${formatDateTimeInTz(sub.lastFetchedAt, data.timezone)}`
                                : t.feeds.neverSynced}
                            </span>
                          </div>
                          {sub.lastError && (
                            <p className="mt-0.5 text-xs text-[#B91C1C] dark:text-[#F87171]">
                              {sub.lastError}
                            </p>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isRowSyncing || syncing}
                          onClick={() => void handleSyncSubscriptions([sub], sub.id)}
                        >
                          {isRowSyncing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          {t.feeds.syncNow}
                        </Button>
                        <button
                          type="button"
                          onClick={() => deleteFeedSubscription(sub.id)}
                          aria-label={t.common.delete}
                          title={t.common.delete}
                          className="rounded-lg p-1.5 text-[#667085] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#450A0A]/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
