import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  BookmarkCheck,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FilePlus2,
  Languages,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_FEED_SUBSCRIPTIONS,
  FEED_PROVIDER_META,
  FEED_SECTION_PRESETS,
  validatePublicFeedUrl,
  type FeedArticleItem,
  type FeedCurationProfileId,
  type FeedProvider,
  type FeedSubscriptionConfig,
} from '../../shared/newsFeeds';
import {
  DEFAULT_FEED_CURATION_CONFIG,
  FEED_CURATION_PROFILES,
  type FeedBriefingLanguage,
} from '../../shared/feedCuration';
import { requestAiAssist, TARGET_LANGUAGES, useAiSettings } from '@/src/lib/aiApi';
import { curateFeedsOnServer, fetchFeedsFromServer } from '@/src/lib/feedsApi';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, EmptyState, Input, LoadingSkeleton, Modal, PageHeader, SafeImage, Select, Surface } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { Pagination, usePagination } from '@/src/components/Pagination';

const PROVIDERS: FeedProvider[] = [
  'horizon',
  'wsj',
  'bloomberg',
  'hacker_news',
  'google_trends',
  'github_trending',
  'custom_rss',
];

const PROFILE_IDS: FeedCurationProfileId[] = ['ai_creator', 'tech_news', 'finance_news'];
const MIN_SCORE_OPTIONS = [5, 6, 7, 8, 9] as const;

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
        className="hidden sm:block shrink-0 overflow-hidden rounded-lg border border-[#E6E4E0] dark:border-[#3F3F46]"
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
        className="hidden sm:flex h-20 w-28 shrink-0 flex-col items-center justify-center rounded-lg border border-[#27272A] bg-[#0C0C0E] px-2 text-center text-white transition-colors hover:bg-[#161619]"
      >
        <span className="font-display text-sm font-bold tracking-tight text-white">
          Bloomberg
        </span>
        <span className="mt-0.5 text-[12px] font-medium text-[#A1A1AA] truncate max-w-full">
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
        <span className="mt-0.5 text-[12px] font-medium text-[#8B949E] truncate max-w-full">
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
  const { settings: aiSettings, isLoading: aiSettingsLoading } = useAiSettings();
  const {
    data,
    isLoading,
    addMaterial,
    addFeedSubscription,
    updateFeedSubscription,
    deleteFeedSubscription,
    applyFeedFetchResults,
    setFeedCurationConfig,
    applyFeedCurationResults,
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

  const curationConfig = useMemo(
    () => ({
      ...DEFAULT_FEED_CURATION_CONFIG,
      language: (lang === 'zh' ? 'zh' : 'en') as FeedBriefingLanguage,
      ...(data.feedCurationConfig ?? {}),
    }),
    [data.feedCurationConfig, lang]
  );
  const briefing = data.feedBriefing ?? null;
  const hasAnyScoredItems = useMemo(
    () => feedItems.some((item) => typeof item.score === 'number'),
    [feedItems]
  );

  const userToggledViewRef = useRef(false);
  const [viewMode, setViewMode] = useState<'ranked' | 'chronological'>(() =>
    hasAnyScoredItems ? 'ranked' : 'chronological'
  );
  useEffect(() => {
    if (!userToggledViewRef.current && hasAnyScoredItems) {
      setViewMode('ranked');
    }
  }, [hasAnyScoredItems]);
  const [providerFilter, setProviderFilter] = useState<'all' | FeedProvider>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unsaved' | 'saved'>('all');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncingSubId, setSyncingSubId] = useState<string | null>(null);
  const [curating, setCurating] = useState(false);
  const [curationStage, setCurationStage] = useState<'score' | 'brief'>('score');
  const [curationError, setCurationError] = useState<string | null>(null);
  const [briefingCollapsed, setBriefingCollapsed] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [confirmResetFeedsOpen, setConfirmResetFeedsOpen] = useState(false);
  const [confirmClearInboxOpen, setConfirmClearInboxOpen] = useState(false);
  const [pendingDeleteSub, setPendingDeleteSub] = useState<FeedSubscriptionConfig | null>(null);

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
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [newQuery, setNewQuery] = useState('');
  const [newMinPoints, setNewMinPoints] = useState('');
  const [newLabel, setNewLabel] = useState('');

  useEffect(() => {
    if (!curating) {
      setCurationStage('score');
      return;
    }
    const timer = window.setTimeout(() => {
      setCurationStage('brief');
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [curating]);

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

  const baseFilteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feedItems.filter((item) => {
      if (providerFilter !== 'all' && item.provider !== providerFilter) return false;
      const isSaved = savedMaterialByUrl.has(normalizeUrlKey(item.url));
      if (statusFilter === 'unsaved' && isSaved) return false;
      if (statusFilter === 'saved' && !isSaved) return false;
      if (q) {
        const hay = [
          item.title,
          item.summary,
          item.aiSummary,
          item.whyNow,
          item.contentAngle,
          item.sourceName,
          item.subscriptionLabel,
          item.author,
          ...(item.tags ?? []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [feedItems, providerFilter, savedMaterialByUrl, search, statusFilter]);

  const filteredItems = useMemo(() => {
    if (viewMode === 'ranked') {
      return [...baseFilteredItems]
        .filter((item) => typeof item.score === 'number' && item.score >= curationConfig.minScore)
        .sort((a, b) => {
          const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
          if (scoreDiff !== 0) return scoreDiff;
          return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
        });
    }
    return [...baseFilteredItems].sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    );
  }, [baseFilteredItems, curationConfig.minScore, viewMode]);

  const pagination = usePagination(filteredItems.length, {
    defaultPageSize: 20,
    resetKey: `${viewMode}|${curationConfig.minScore}|${providerFilter}|${statusFilter}|${search}`,
  });

  const pagedItems = useMemo(
    () => filteredItems.slice(pagination.startIndex, pagination.endIndex),
    [filteredItems, pagination.endIndex, pagination.startIndex]
  );

  const countsByProvider = useMemo(() => {
    const counts: Record<'all' | FeedProvider, number> = {
      all: feedItems.length,
      horizon: 0,
      wsj: 0,
      bloomberg: 0,
      hacker_news: 0,
      google_trends: 0,
      github_trending: 0,
      custom_rss: 0,
    };
    for (const item of feedItems) {
      counts[item.provider] = (counts[item.provider] ?? 0) + 1;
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
    const mergedSuffix =
      stats.urlMerged > 0
        ? lang === 'zh'
          ? `，合并 ${stats.urlMerged} 条同链接重复`
          : `, ${stats.urlMerged} cross-source dupes merged`
        : '';
    if (stats.failed > 0) {
      notify(
        lang === 'zh'
          ? `新增 ${stats.added} 条，更新 ${stats.updated} 条${mergedSuffix}（${stats.failed} 个失败）`
          : `Added ${stats.added} new, updated ${stats.updated}${mergedSuffix} (${stats.failed} failed)`,
        'warning'
      );
    } else {
      notify(
        lang === 'zh'
          ? `已同步：新增 ${stats.added} 条，更新 ${stats.updated} 条${mergedSuffix}`
          : `Synced: ${stats.added} new, ${stats.updated} updated${mergedSuffix}`,
        'success'
      );
    }
  };

  const handleRunCuration = async () => {
    if (curating) return;
    if (feedItems.length === 0) {
      notify(
        lang === 'zh' ? '请先同步订阅源获取文章。' : 'Sync your feeds first before running AI curation.',
        'warning'
      );
      return;
    }
    if (!aiSettingsLoading && !aiSettings.hasApiKey) {
      notify(t.feeds.noAiKeyHint, 'warning');
      navigate({ to: '/settings' });
      return;
    }

    setCurationError(null);
    setCurating(true);
    setCurationStage('score');

    const candidates = [...feedItems]
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      .slice(0, 40)
      .map((item) => ({
        id: item.id,
        provider: item.provider,
        subscriptionId: item.subscriptionId,
        subscriptionLabel: item.subscriptionLabel,
        title: item.title,
        summary: item.summary,
        url: item.url,
        discussionUrl: item.discussionUrl,
        sourceName: item.sourceName,
        author: item.author,
        publishedAt: item.publishedAt,
        points: item.points,
        commentsCount: item.commentsCount,
        mergedSources: item.mergedSources,
        relatedUrls: item.relatedUrls,
      }));

    const res = await curateFeedsOnServer({
      items: candidates,
      profileId: curationConfig.profileId,
      minScore: curationConfig.minScore,
      language: curationConfig.language,
      focusKeywords: curationConfig.focusKeywords,
    });

    setCurating(false);

    if (!res.ok) {
      setCurationError(res.error);
      notify(res.error, 'error');
      return;
    }

    applyFeedCurationResults(res.result);
    setBriefingCollapsed(false);
    setViewMode('ranked');

    const b = res.result.briefing;
    notify(
      lang === 'zh'
        ? `已完成筛选：${b.scoredCount} 条评分，${b.selectedCount} 条入选，合并 ${b.mergedDuplicates} 条同事件重复`
        : `Curated ${b.scoredCount} items: ${b.selectedCount} selected, ${b.mergedDuplicates} duplicate events merged`,
      'success'
    );
  };

  const handleSaveToMaterials = (item: FeedArticleItem): string => {
    const existingId = savedMaterialByUrl.get(normalizeUrlKey(item.url));
    if (existingId) {
      return existingId;
    }
    const tr = translations[item.id];
    const hasTranslation = Boolean(tr && tr.showTranslated);
    const title = hasTranslation && tr?.title ? tr.title : item.title;
    const summaryText =
      hasTranslation && tr?.summary
        ? tr.summary
        : item.aiSummary || item.summary;

    const noteParts: string[] = [];
    if (typeof item.score === 'number') {
      noteParts.push(`Score: ${item.score}/10${item.scoreReason ? ` — ${item.scoreReason}` : ''}`);
    }
    if (item.whyNow) {
      noteParts.push(`Why now: ${item.whyNow}`);
    }
    if (item.contentAngle) {
      noteParts.push(`Content angle: ${item.contentAngle}`);
    }

    const extraParts: string[] = [];
    if (item.discussionUrl) {
      extraParts.push(`Discussion: ${item.discussionUrl}`);
    }
    if (item.relatedUrls && item.relatedUrls.length > 0) {
      extraParts.push(
        `Related coverage:\n${item.relatedUrls.map((r) => `- ${r.source}: ${r.url}`).join('\n')}`
      );
    }

    const content = [summaryText, ...extraParts].filter(Boolean).join('\n\n').slice(0, 30000);
    const thumb = safeThumbnailUrl(item.thumbnailUrl) ?? undefined;
    const baseTag = FEED_PROVIDER_META[item.provider].shortName.toLowerCase().replace(/\s+/g, '-');
    const tagSeed = Array.from(
      new Set([baseTag, ...(item.tags ?? []).map((tg) => tg.toLowerCase().replace(/\s+/g, '-'))])
    )
      .filter(Boolean)
      .slice(0, 8);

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
      notes: noteParts.join('\n').slice(0, 2000),
    });
    return created.id;
  };

  const handleCreatePost = (item: FeedArticleItem) => {
    const matId = handleSaveToMaterials(item);
    navigate({ to: '/posts/new', search: { materialId: matId } });
  };

  const handleDraftRoundupFromBriefing = () => {
    if (!briefing || briefing.highlights.length === 0) return;
    const profileMeta = FEED_CURATION_PROFILES[briefing.profileId];
    const profileTitle = briefing.language === 'zh' ? profileMeta.nameZh : profileMeta.nameEn;
    const dateLabel = briefing.generatedAt.slice(0, 10);
    const title =
      briefing.language === 'zh'
        ? `${dateLabel} ${profileTitle}要点速递`
        : `${dateLabel} ${profileTitle} Briefing`;

    const lines: string[] = [briefing.overview, ''];
    briefing.highlights.forEach((h, idx) => {
      lines.push(`${idx + 1}. ${h.headline} (${h.score}/10 · ${h.sourceName})`);
      if (h.takeaway) lines.push(`   ${h.takeaway}`);
      if (h.contentAngle) lines.push(`   Angle: ${h.contentAngle}`);
      lines.push(`   ${h.url}`);
      lines.push('');
    });

    const primaryUrl = briefing.highlights[0]?.url || 'https://news.ycombinator.com';
    const created = addMaterial({
      title: title.slice(0, 200),
      content: lines.join('\n').trim().slice(0, 30000),
      excerpt: briefing.overview.slice(0, 700),
      sourceUrl: primaryUrl.slice(0, 1000),
      sourceType: 'blog',
      siteName: 'Feeds Briefing',
      author: '',
      mediaType: 'text',
      publishedAt: briefing.generatedAt,
      tags: ['briefing', briefing.profileId.replace('_', '-')],
      notes:
        briefing.language === 'zh'
          ? '由 Feeds 每日简报生成，可直接改编为合集帖或串联长文。'
          : 'Generated from Daily Editorial Briefing. Ready to shape into a roundup post or thread.',
    });
    navigate({ to: '/posts/new', search: { materialId: created.id } });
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
    const bodySource = item.aiSummary || item.summary || item.title;
    const res = await requestAiAssist({
      action: 'translate',
      title: item.title,
      body: bodySource,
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
        summary: bodySource ? res.body || bodySource : '',
        showTranslated: true,
      },
    }));
  };

  const handleAddSubscription = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPreset) return;

    if (newProvider === 'custom_rss') {
      const checked = validatePublicFeedUrl(newFeedUrl);
      if (!checked.ok) {
        notify(checked.error, 'warning');
        return;
      }
      let hostLabel = 'Custom RSS';
      try {
        hostLabel = new URL(checked.url).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      const created = addFeedSubscription({
        provider: 'custom_rss',
        section: 'custom',
        label: (newLabel.trim() || `RSS · ${hostLabel}`).slice(0, 120),
        feedUrl: checked.url,
        enabled: true,
      });
      setNewFeedUrl('');
      setNewLabel('');
      void handleSyncSubscriptions([created], created.id);
      return;
    }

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

  const handleAddHorizonPack = () => {
    const horizonPresets = FEED_SECTION_PRESETS.filter(
      (p) => p.provider === 'horizon' && !p.legacy
    );
    const existingSections = new Set(
      subscriptions.filter((s) => s.provider === 'horizon').map((s) => s.section)
    );
    const createdSubs: FeedSubscriptionConfig[] = [];
    for (const preset of horizonPresets) {
      if (existingSections.has(preset.section)) continue;
      const sectionText = lang === 'zh' ? preset.labelZh : preset.labelEn;
      const created = addFeedSubscription({
        provider: 'horizon',
        section: preset.section,
        label:
          preset.section === 'daily_digest'
            ? 'Horizon · Daily Digest'
            : `Horizon · ${sectionText}`.slice(0, 120),
        enabled: true,
      });
      createdSubs.push(created);
    }

    if (createdSubs.length === 0) {
      const existingHorizon = subscriptions.filter((s) => s.provider === 'horizon');
      notify(t.feeds.horizonPackExists, 'neutral');
      if (existingHorizon.length > 0) {
        void handleSyncSubscriptions(existingHorizon);
      }
      return;
    }

    notify(`${t.feeds.horizonPackAdded} (+${createdSubs.length})`, 'success');
    void handleSyncSubscriptions(createdSubs);
  };

  const showPaywallNote =
    providerFilter === 'all' || providerFilter === 'wsj' || providerFilter === 'bloomberg';

  const itemById = useMemo(
    () => new Map(feedItems.map((item) => [item.id, item])),
    [feedItems]
  );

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
              <span className="font-mono text-xs text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                ({subscriptions.filter((s) => s.enabled).length})
              </span>
            </Button>
            <Button
              variant={feedItems.length === 0 ? 'primary' : 'secondary'}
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
            {feedItems.length > 0 && (
              <Button
                variant="primary"
                disabled={curating}
                onClick={() => void handleRunCuration()}
              >
                {curating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {curating ? t.feeds.curating : t.feeds.curateBtn}
              </Button>
            )}
          </>
        }
      />

      {/* Horizon Curation Controls Bar */}
      {feedItems.length > 0 && (
        <Surface className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.feeds.profileLabel}
                </label>
                <Select
                  value={curationConfig.profileId}
                  onChange={(e) =>
                    setFeedCurationConfig({ profileId: e.target.value as FeedCurationProfileId })
                  }
                  className="h-9 w-full py-1 text-xs sm:w-44"
                >
                  {PROFILE_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {lang === 'zh'
                        ? FEED_CURATION_PROFILES[pid].nameZh
                        : FEED_CURATION_PROFILES[pid].nameEn}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.feeds.minScoreLabel}
                </label>
                <Select
                  value={String(curationConfig.minScore)}
                  onChange={(e) =>
                    setFeedCurationConfig({ minScore: Number(e.target.value) })
                  }
                  className="h-9 w-full py-1 text-xs font-mono tabular-nums sm:w-28"
                >
                  {MIN_SCORE_OPTIONS.map((val) => (
                    <option key={val} value={val}>
                      {val}.0+ / 10
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.feeds.briefingLangLabel}
                </label>
                <Select
                  value={curationConfig.language}
                  onChange={(e) =>
                    setFeedCurationConfig({
                      language: e.target.value === 'zh' ? 'zh' : 'en',
                    })
                  }
                  className="h-9 w-full py-1 text-xs sm:w-32"
                >
                  <option value="en">English</option>
                  <option value="zh">简体中文</option>
                </Select>
              </div>

              <div className="sm:col-span-2 lg:w-64">
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.feeds.focusLabel}
                </label>
                <Input
                  value={curationConfig.focusKeywords}
                  onChange={(e) => setFeedCurationConfig({ focusKeywords: e.target.value })}
                  placeholder={t.feeds.focusPlaceholder}
                  className="h-9 py-1 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {!aiSettingsLoading && !aiSettings.hasApiKey ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t.feeds.noAiKeyHint}</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate({ to: '/settings' })}
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {t.feeds.openAiSettings}
                  </Button>
                </div>
              ) : (
                <span>
                  {lang === 'zh'
                    ? FEED_CURATION_PROFILES[curationConfig.profileId].descZh
                    : FEED_CURATION_PROFILES[curationConfig.profileId].descEn}
                </span>
              )}
            </div>
          </div>

          {curating && (
            <div className="mt-3 flex items-center gap-2 border-t border-[#E6E4E0] pt-3 text-xs text-[#C94B26] dark:border-[#27272A] dark:text-[#F07C56]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>
                {curationStage === 'score'
                  ? t.feeds.curatingStepScore
                  : t.feeds.curatingStepBrief}
              </span>
            </div>
          )}

          {curationError && !curating && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#FECACA] pt-3 text-xs text-[#B91C1C] dark:border-[#7F1D1D] dark:text-[#F87171]">
              <span>{curationError}</span>
              <Button variant="secondary" size="sm" onClick={() => void handleRunCuration()}>
                <RefreshCw className="h-3 w-3" />
                {t.feeds.curateBtn}
              </Button>
            </div>
          )}
        </Surface>
      )}

      {/* Daily Editorial Briefing Panel */}
      {briefing && (
        <Surface className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {lang === 'zh'
                    ? FEED_CURATION_PROFILES[briefing.profileId].nameZh
                    : FEED_CURATION_PROFILES[briefing.profileId].nameEn}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[12px] tabular-nums">
                  {formatDateTimeInTz(briefing.generatedAt, data.timezone)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[12px] tabular-nums">
                  {briefing.totalScanned} {t.feeds.scannedLabel}
                </span>
                {briefing.mergedDuplicates > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[12px] tabular-nums">
                      {briefing.mergedDuplicates} {t.feeds.mergedDupLabel}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[12px] tabular-nums">
                  {briefing.highlights.length} {t.feeds.selectedPicksLabel}
                </span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.feeds.briefingTitle}
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {briefing.highlights.length > 0 && (
                <Button variant="secondary" size="sm" onClick={handleDraftRoundupFromBriefing}>
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {t.feeds.draftBriefingPost}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setBriefingCollapsed((v) => !v)}
              >
                {briefingCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
                {briefingCollapsed ? t.feeds.briefingExpand : t.feeds.briefingCollapse}
              </Button>
            </div>
          </div>

          {!briefingCollapsed && (
            <div className="mt-3 space-y-4">
              <p className="text-sm leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                {briefing.overview}
              </p>

              {briefing.highlights.length > 0 && (
                <div className="divide-y divide-[#E6E4E0] border-t border-[#E6E4E0] dark:divide-[#27272A] dark:border-[#27272A]">
                  {briefing.highlights.map((h, idx) => {
                    const matchedItem = itemById.get(h.itemId);
                    const href = safeExternalUrl(h.url);
                    return (
                      <div
                        key={h.itemId}
                        className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-mono text-xs font-semibold text-[#C94B26] tabular-nums dark:text-[#F07C56]">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            {href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sm font-semibold text-[#18181B] hover:text-[#C94B26] dark:text-[#FAFAFA] dark:hover:text-[#F07C56]"
                              >
                                {h.headline}
                              </a>
                            ) : (
                              <span className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                                {h.headline}
                              </span>
                            )}
                            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                              {h.sourceName}
                            </span>
                            <span aria-hidden="true" className="text-xs text-[#A1A1AA]">
                              ·
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#15803D] tabular-nums dark:text-[#4ADE80]">
                              {h.score.toFixed(1)}/10
                            </span>
                          </div>
                          {h.takeaway && (
                            <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                              {h.takeaway}
                            </p>
                          )}
                          {h.contentAngle && (
                            <p className="text-xs text-[#3F3F46] dark:text-[#D4D4D8]">
                              <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                                {t.feeds.contentAngleLabel}:{' '}
                              </span>
                              {h.contentAngle}
                            </p>
                          )}
                        </div>

                        {matchedItem && (
                          <div className="shrink-0">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleCreatePost(matchedItem)}
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                              {t.feeds.createPost}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Surface>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F0EEEA] p-1 dark:bg-[#27272A]/60">
              <button
                type="button"
                onClick={() => {
                  userToggledViewRef.current = true;
                  setViewMode('ranked');
                }}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  viewMode === 'ranked'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                {t.feeds.viewRanked}
              </button>
              <button
                type="button"
                onClick={() => {
                  userToggledViewRef.current = true;
                  setViewMode('chronological');
                }}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  viewMode === 'chronological'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                {t.feeds.viewChronological}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F0EEEA] p-1 dark:bg-[#27272A]/60">
              <button
                type="button"
                onClick={() => setProviderFilter('all')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  providerFilter === 'all'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                {t.feeds.allSources}
                <span className="font-mono text-[12px] opacity-65 tabular-nums">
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
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  )}
                >
                  {FEED_PROVIDER_META[p].shortName}
                  <span className="font-mono text-[12px] opacity-65 tabular-nums">
                    {countsByProvider[p]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F0EEEA] p-1 dark:bg-[#27272A]/60">
              {(['all', 'unsaved', 'saved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                    statusFilter === st
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                      : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A] dark:text-[#71717A]" />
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
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] cursor-pointer dark:text-[#71717A] dark:hover:text-[#F4F4F5]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {showPaywallNote && (
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.feeds.paywallReminder}
            </p>
          )}
        </div>
      </div>

      {/* Article List */}
      {isLoading ? (
        <LoadingSkeleton variant="table" count={6} />
      ) : feedItems.length === 0 ? (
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
        viewMode === 'ranked' ? (
          <EmptyState
            title={t.feeds.rankedEmptyTitle}
            description={t.feeds.rankedEmptyDesc}
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    userToggledViewRef.current = true;
                    setViewMode('chronological');
                  }}
                >
                  {t.feeds.viewChronological}
                </Button>
                <Button
                  variant="primary"
                  disabled={curating}
                  onClick={() => void handleRunCuration()}
                >
                  <Sparkles className="h-4 w-4" />
                  {t.feeds.curateBtn}
                </Button>
              </div>
            }
          />
        ) : (
          <EmptyState title={t.feeds.noMatchesTitle} description={t.feeds.noMatchesDesc} />
        )
      ) : (
        <Surface className="overflow-hidden">
          <div className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
          {pagedItems.map((item) => {
            const href = safeExternalUrl(item.url);
            const discussionHref = safeExternalUrl(item.discussionUrl);
            const thumb = safeThumbnailUrl(item.thumbnailUrl);
            const isSaved = savedMaterialByUrl.has(normalizeUrlKey(item.url));
            const tr = translations[item.id];
            const showingTranslated = Boolean(tr && tr.showTranslated);
            const displayTitle = showingTranslated && tr?.title ? tr.title : item.title;
            const preferredSummary = item.aiSummary || item.summary;
            const displaySummary = showingTranslated && tr ? tr.summary : preferredSummary;
            const isTranslating = translatingId === item.id;

            const currentShort = FEED_PROVIDER_META[item.provider].shortName;
            const otherMerged = (item.mergedSources ?? []).filter(
              (s) => s !== currentShort && s !== item.sourceName
            );

            return (
              <article
                key={item.id}
                className="flex flex-col gap-3 p-4 sm:p-5 transition-colors hover:bg-[#FAF9F7]/70 dark:hover:bg-[#27272A]/30"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {/* Quiet inline metadata kicker */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      <span className="font-semibold text-[#18181B] dark:text-[#E4E4E7]">
                        {currentShort}
                      </span>
                      {item.sourceName && item.sourceName !== currentShort && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[180px]">{item.sourceName}</span>
                        </>
                      )}
                      {otherMerged.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#52525B] dark:text-[#D4D4D8]">
                            {t.feeds.mergedSourcesPrefix} {otherMerged.join(', ')}
                          </span>
                        </>
                      )}
                      {item.author && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[140px]">{item.author}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[12px] tabular-nums">
                        {formatDateTimeInTz(item.publishedAt, data.timezone)}
                      </span>
                      {typeof item.points === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[12px] tabular-nums">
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
                          <span className="font-mono text-[12px] tabular-nums">
                            {item.commentsCount} {t.feeds.commentsLabel}
                          </span>
                        </>
                      )}
                      {typeof item.score === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              'font-mono text-[12px] font-semibold tabular-nums',
                              item.score >= 8
                                ? 'text-[#15803D] dark:text-[#4ADE80]'
                                : item.score >= 6.5
                                  ? 'text-[#C94B26] dark:text-[#F07C56]'
                                  : 'text-[#71717A] dark:text-[#A1A1AA]'
                            )}
                          >
                            {t.feeds.scoreLabel} {item.score.toFixed(1)}/10
                          </span>
                        </>
                      )}
                      {showingTranslated && tr && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#C94B26] dark:text-[#F07C56]">
                            {tr.lang}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Headline */}
                    <h2 className="font-display text-base font-semibold leading-snug text-[#18181B] dark:text-[#FAFAFA]">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-[#C94B26] dark:hover:text-[#F07C56]"
                        >
                          {displayTitle}
                        </a>
                      ) : (
                        displayTitle
                      )}
                    </h2>

                    {/* Plain-text or curated summary */}
                    {displaySummary && (
                      <p className="line-clamp-3 text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                        {displaySummary}
                      </p>
                    )}

                    {/* Curated Why Now / Content Angle / Rubric Rationale */}
                    {(item.whyNow || item.contentAngle || item.scoreReason) && (
                      <div className="mt-2 space-y-1 rounded-lg bg-[#FAFAFA] px-3 py-2.5 text-xs text-[#3F3F46] dark:bg-[#121215]/70 dark:text-[#D4D4D8]">
                        {item.scoreReason && !item.whyNow && (
                          <p className="text-[#52525B] dark:text-[#A1A1AA]">{item.scoreReason}</p>
                        )}
                        {item.whyNow && (
                          <p>
                            <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                              {t.feeds.whyNowLabel}:{' '}
                            </span>
                            {item.whyNow}
                          </p>
                        )}
                        {item.contentAngle && (
                          <p>
                            <span className="font-semibold text-[#C94B26] dark:text-[#F07C56]">
                              {t.feeds.contentAngleLabel}:{' '}
                            </span>
                            {item.contentAngle}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Quiet inline tags & related duplicate coverage links */}
                    {(item.tags?.length || item.relatedUrls?.length) ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        {item.tags && item.tags.length > 0 && (
                          <span>
                            {item.tags.map((tag, idx) => (
                              <span key={tag}>
                                {idx > 0 && <span className="mx-1.5 text-[#D4D4D8] dark:text-[#475569]">·</span>}
                                #{tag}
                              </span>
                            ))}
                          </span>
                        )}
                        {item.relatedUrls && item.relatedUrls.length > 0 && (
                          <span className="flex flex-wrap items-center gap-x-2">
                            {item.relatedUrls.map((rel) => {
                              const safeRel = safeExternalUrl(rel.url);
                              if (!safeRel) return null;
                              return (
                                <a
                                  key={rel.url}
                                  href={safeRel}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="underline decoration-[#D8D5CF] underline-offset-2 hover:text-[#C94B26] dark:decoration-[#3F3F46] dark:hover:text-[#F07C56]"
                                >
                                  {rel.source}
                                </a>
                              );
                            })}
                          </span>
                        )}
                      </div>
                    ) : null}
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
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] whitespace-nowrap hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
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
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] whitespace-nowrap hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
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
                    className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#450A0A]/40"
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
            className="space-y-4 rounded-xl border border-[#E6E4E0] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#121215]/70"
          >
            <h3 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.feeds.addFeedHeading}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              {newProvider === 'custom_rss' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    {t.feeds.customUrlLabel}
                  </label>
                  <Input
                    type="url"
                    value={newFeedUrl}
                    onChange={(e) => setNewFeedUrl(e.target.value)}
                    placeholder={t.feeds.customUrlPlaceholder}
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {selectedPreset?.supportsQuery && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <h3 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.feeds.activeSubsHeading} ({subscriptions.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleAddHorizonPack}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {t.feeds.addHorizonPack}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmResetFeedsOpen(true)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '重置为默认订阅' : 'Reset Defaults'}
                </Button>
                {feedItems.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmClearInboxOpen(true)}
                  >
                    {t.feeds.clearInbox}
                  </Button>
                )}
              </div>
            </div>

            {subscriptions.length === 0 ? (
              <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">{t.feeds.noSubs}</p>
            ) : (
              <div className="divide-y divide-[#E6E4E0] rounded-xl border border-[#E6E4E0] dark:divide-[#27272A] dark:border-[#3F3F46]">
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
                          className="mt-1 h-4 w-4 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26]"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {sub.label}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                            <span>{FEED_PROVIDER_META[sub.provider].shortName}</span>
                            {sub.feedUrl && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[240px]">{sub.feedUrl}</span>
                              </>
                            )}
                            {sub.query && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>&ldquo;{sub.query}&rdquo;</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[12px] tabular-nums">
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
                          onClick={() => setPendingDeleteSub(sub)}
                          aria-label={t.common.delete}
                          title={t.common.delete}
                          className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#450A0A]/40"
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

      <ConfirmModal
        open={confirmResetFeedsOpen}
        onClose={() => setConfirmResetFeedsOpen(false)}
        onConfirm={() => {
          setConfirmResetFeedsOpen(false);
          resetFeedSubscriptions();
          void handleSyncSubscriptions(DEFAULT_FEED_SUBSCRIPTIONS);
        }}
        title={lang === 'zh' ? '重置为默认订阅？' : 'Reset feeds to defaults?'}
        description={
          lang === 'zh'
            ? `此操作会移除你当前的 ${subscriptions.length} 个订阅源并清空 ${feedItems.length} 条已拉取文章与简报，然后恢复默认订阅列表。`
            : `This will replace your ${subscriptions.length} current subscription${subscriptions.length === 1 ? '' : 's'} and clear ${feedItems.length} fetched article${feedItems.length === 1 ? '' : 's'} and your briefing, restoring the default starter feeds.`
        }
        confirmLabel={lang === 'zh' ? '确认重置' : 'Reset Defaults'}
        cancelLabel={t.common.cancel}
      />

      <ConfirmModal
        open={confirmClearInboxOpen}
        onClose={() => setConfirmClearInboxOpen(false)}
        onConfirm={() => {
          clearFeedItems();
          setConfirmClearInboxOpen(false);
        }}
        title={lang === 'zh' ? '清空订阅收件箱？' : 'Clear feed inbox?'}
        description={
          lang === 'zh'
            ? `将移除 ${feedItems.length} 条已拉取文章并清除当前简报摘要（保留你的订阅源列表）。`
            : `This will clear ${feedItems.length} fetched article${feedItems.length === 1 ? '' : 's'} and the current briefing digest. Your subscriptions will be kept.`
        }
        confirmLabel={t.feeds.clearInbox}
        cancelLabel={t.common.cancel}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteSub)}
        onClose={() => setPendingDeleteSub(null)}
        onConfirm={() => {
          if (pendingDeleteSub) {
            deleteFeedSubscription(pendingDeleteSub.id);
          }
          setPendingDeleteSub(null);
        }}
        title={lang === 'zh' ? '删除订阅源？' : 'Remove subscription?'}
        description={
          pendingDeleteSub
            ? lang === 'zh'
              ? `确定要删除“${pendingDeleteSub.label}”吗？属于该订阅源的 ${feedItems.filter((i) => i.subscriptionId === pendingDeleteSub.id).length} 条已拉取文章也会被移除。`
              : `Remove "${pendingDeleteSub.label}"? Its ${feedItems.filter((i) => i.subscriptionId === pendingDeleteSub.id).length} fetched article${feedItems.filter((i) => i.subscriptionId === pendingDeleteSub.id).length === 1 ? '' : 's'} will also be removed.`
            : ''
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
      />
    </div>
  );
}
