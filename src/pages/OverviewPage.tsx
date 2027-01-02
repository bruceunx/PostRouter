import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  GitCommitHorizontal,
  Github,
  RefreshCw,
  Repeat,
  Settings,
  Star,
  Users,
} from 'lucide-react';
import {
  buildDirectIntentUrl,
  formatCopyPack,
  getEffectiveVariantSchedule,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  VARIANT_STATUS_TONE,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import {
  fetchGithubStatsApi,
  normalizeGithubUsername,
  useGithubStats,
} from '@/src/lib/githubApi';
import { listMediaAssets, type ServerMediaAsset } from '@/src/lib/mediaApi';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { formatRepeatSummary } from '@/src/lib/taskRepeat';
import { cn, copyToClipboard, formatDateTimeInTz, formatNumber } from '@/src/lib/utils';
import { Button, PageHeader, Surface } from '@/src/components/ui';
import {
  getDefaultCustomRange,
  getYearMonthInTz,
  isInTimeframe,
  type TimeframeValue,
} from '@/src/lib/timeframe';
import { DateRangePicker, type DateRangeValue } from '@/src/components/DateRangePicker';

export function OverviewPage() {
  const { data, updateTask, recordPublishEvent, notify } = useWorkspace();
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();
  const [timeframe, setTimeframe] = useState<TimeframeValue>('30d');
  const [showAllChannels, setShowAllChannels] = useState(false);
  const [serverMedia, setServerMedia] = useState<ServerMediaAsset[]>([]);
  const [githubRefreshing, setGithubRefreshing] = useState(false);

  const githubUsername = useMemo(
    () => normalizeGithubUsername(data.githubUsername),
    [data.githubUsername]
  );
  const githubQuery = useGithubStats(githubUsername);
  const githubStats = githubQuery.data;
  const maxDailyCommits = useMemo(() => {
    if (!githubStats?.dailyCommits?.length) return 1;
    return Math.max(1, ...githubStats.dailyCommits.map((d) => d.count));
  }, [githubStats]);

  const handleRefreshGithub = async () => {
    if (!githubUsername || githubRefreshing) return;
    setGithubRefreshing(true);
    try {
      const fresh = await fetchGithubStatsApi(githubUsername, { force: true });
      queryClient.setQueryData(['github-stats', githubUsername.toLowerCase()], fresh);
      notify(lang === 'zh' ? 'GitHub 数据已刷新' : 'GitHub stats refreshed', 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : lang === 'zh'
            ? '刷新 GitHub 数据失败'
            : 'Could not refresh GitHub stats.',
        'error'
      );
    } finally {
      setGithubRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    void listMediaAssets().then((res) => {
      if (active && res.ok) {
        setServerMedia(res.assets);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const { nowMs, currentYearMonth, defaultCustomRange } = useMemo(() => {
    const now = new Date();
    return {
      nowMs: now.getTime(),
      currentYearMonth: getYearMonthInTz(now, data.timezone),
      defaultCustomRange: getDefaultCustomRange(data.timezone, 30),
    };
  }, [data.timezone]);

  const [customRange, setCustomRange] = useState<DateRangeValue>(defaultCustomRange);

  const allVariants = useMemo(
    () =>
      data.posts
        .filter((post) => post.status !== 'archived')
        .flatMap((post) => post.variants.map((variant) => ({ post, variant }))),
    [data.posts]
  );

  const filteredVariants = useMemo(() => {
    return allVariants.filter(({ post, variant }) => {
      const scheduled = getEffectiveVariantSchedule(variant, post);
      const refIso =
        variant.status === 'published'
          ? variant.publishedAt || variant.updatedAt || post.updatedAt
          : scheduled || variant.updatedAt || post.updatedAt;
      const allowFuture = variant.status !== 'published';
      return isInTimeframe(refIso, timeframe, nowMs, currentYearMonth, data.timezone, allowFuture, customRange);
    });
  }, [allVariants, currentYearMonth, customRange, data.timezone, nowMs, timeframe]);

  const filteredSyncedPosts = useMemo(() => {
    return data.syncedPosts
      .filter((item) =>
        isInTimeframe(
          item.publishedAt || item.syncedAt || null,
          timeframe,
          nowMs,
          currentYearMonth,
          data.timezone,
          false,
          customRange
        )
      )
      .sort((a, b) => {
        const ta = new Date(a.publishedAt || a.syncedAt || 0).getTime() || 0;
        const tb = new Date(b.publishedAt || b.syncedAt || 0).getTime() || 0;
        return tb - ta;
      });
  }, [currentYearMonth, customRange, data.syncedPosts, data.timezone, nowMs, timeframe]);

  const filteredOpenTasks = useMemo(() => {
    return data.tasks
      .filter((task) => {
        if (task.status === 'done') return false;
        if (timeframe === 'all' || !task.dueAt) return true;
        return isInTimeframe(task.dueAt, timeframe, nowMs, currentYearMonth, data.timezone, true, customRange);
      })
      .sort((a, b) => {
        const prio = { high: 0, medium: 1, low: 2 };
        return prio[a.priority] - prio[b.priority];
      });
  }, [currentYearMonth, customRange, data.tasks, data.timezone, nowMs, timeframe]);

  const dueQueueAll = useMemo(() => {
    return filteredVariants
      .filter(
        ({ variant }) =>
          !variant.publishedUrl?.trim() &&
          ['ready', 'reminded', 'filled', 'opened'].includes(variant.status)
      )
      .sort((a, b) => {
        const aIso = getEffectiveVariantSchedule(a.variant, a.post);
        const bIso = getEffectiveVariantSchedule(b.variant, b.post);
        const ta = aIso ? new Date(aIso).getTime() : Infinity;
        const tb = bIso ? new Date(bIso).getTime() : Infinity;
        return ta - tb;
      });
  }, [filteredVariants]);

  const dueQueue = useMemo(() => dueQueueAll.slice(0, 6), [dueQueueAll]);

  const dueQueuePostCount = useMemo(
    () => new Set(dueQueueAll.map(({ post }) => post.id)).size,
    [dueQueueAll]
  );

  const openTasks = useMemo(() => filteredOpenTasks.slice(0, 5), [filteredOpenTasks]);

  const pendingAiChecks = useMemo(
    () =>
      filteredVariants.filter(
        ({ variant }) =>
          variant.aiDisclosureRequired &&
          !variant.aiDisclosureConfirmed &&
          !['published', 'skipped'].includes(variant.status)
      ).length,
    [filteredVariants]
  );

  const { publishedCount, extraSyncedPosts } = useMemo(() => {
    const publishedVariants = filteredVariants.filter(
      ({ variant }) => variant.status === 'published' || Boolean(variant.publishedUrl?.trim())
    );
    const linkedVariantIds = new Set(publishedVariants.map(({ variant }) => variant.id));
    const publishedUrls = new Set(
      publishedVariants
        .map(({ variant }) => (variant.publishedUrl || '').trim().replace(/\/+$/, '').toLowerCase())
        .filter(Boolean)
    );
    const extraSynced = filteredSyncedPosts.filter((sp) => {
      if (sp.linkedVariantId && linkedVariantIds.has(sp.linkedVariantId)) return false;
      const normUrl = (sp.externalUrl || '').trim().replace(/\/+$/, '').toLowerCase();
      if (normUrl && publishedUrls.has(normUrl)) return false;
      return true;
    });
    return {
      publishedCount: publishedVariants.length + extraSynced.length,
      extraSyncedPosts: extraSynced,
    };
  }, [filteredSyncedPosts, filteredVariants]);

  const platformCoverage = useMemo(() => {
    const rows = PLATFORM_VALUES.map((platform) => {
      const spec = PLATFORM_SPECS[platform];
      const platformAccounts = data.accounts.filter((a) => a.platform === platform);
      const account = platformAccounts[0];
      const variants = filteredVariants.filter(({ variant }) => variant.platform === platform);
      const needsAi = variants.filter(
        ({ variant }) =>
          variant.aiDisclosureRequired &&
          !variant.aiDisclosureConfirmed &&
          !['published', 'skipped'].includes(variant.status)
      ).length;
      const drafts = variants.filter(
        ({ variant }) => !variant.publishedUrl?.trim() && variant.status === 'draft'
      ).length;
      const readyOrFilled = variants.filter(
        ({ variant }) =>
          !variant.publishedUrl?.trim() &&
          ['ready', 'reminded', 'filled', 'opened'].includes(variant.status)
      ).length;
      const publishedLocal = variants.filter(
        ({ variant }) => variant.status === 'published' || Boolean(variant.publishedUrl?.trim())
      ).length;
      const publishedExtra = extraSyncedPosts.filter((sp) => sp.platform === platform).length;
      const published = publishedLocal + publishedExtra;
      const hasActivity = Boolean(account) || drafts > 0 || readyOrFilled > 0 || published > 0 || needsAi > 0;
      const targetRoute: '/posts' | '/feed' | '/platforms' =
        drafts > 0 || readyOrFilled > 0
          ? '/posts'
          : published > 0
            ? '/feed'
            : '/platforms';
      return {
        platform,
        spec,
        account,
        accountCount: platformAccounts.length,
        drafts,
        readyOrFilled,
        published,
        needsAi,
        hasActivity,
        targetRoute,
      };
    });
    return rows.sort((a, b) => {
      if (a.hasActivity !== b.hasActivity) return a.hasActivity ? -1 : 1;
      const scoreA = a.readyOrFilled * 3 + a.published * 2 + a.drafts;
      const scoreB = b.readyOrFilled * 3 + b.published * 2 + b.drafts;
      if (scoreB !== scoreA) return scoreB - scoreA;
      if (Boolean(a.account) !== Boolean(b.account)) return a.account ? -1 : 1;
      return 0;
    });
  }, [data.accounts, extraSyncedPosts, filteredVariants]);

  const activeChannelCount = useMemo(
    () => platformCoverage.filter((row) => row.hasActivity).length,
    [platformCoverage]
  );
  const visibleChannels = useMemo(
    () =>
      showAllChannels || activeChannelCount === 0
        ? platformCoverage
        : platformCoverage.filter((row) => row.hasActivity),
    [activeChannelCount, platformCoverage, showAllChannels]
  );


  const modeHeading = t.overview.headingUnified;
  const modeDesc = t.overview.descMarketing;

  const timeframeOptions: Array<{ value: TimeframeValue; label: string }> = [
    { value: '7d', label: t.overview.filter7d },
    { value: '30d', label: t.overview.filter30d },
    { value: 'month', label: t.overview.filterMonth },
    { value: 'all', label: t.overview.filterAll },
  ];

  const activeTimeframeLabel =
    timeframe === 'custom'
      ? `${customRange.start} – ${customRange.end}`
      : timeframeOptions.find((o) => o.value === timeframe)?.label ?? t.overview.filter30d;

  return (
    <div className="space-y-6">
      <PageHeader
        title={modeHeading}
        description={modeDesc}
      />

      {/* Timeframe Filter Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-fit flex-wrap items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
          {timeframeOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTimeframe(opt.value)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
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
            <strong className={cn('font-medium text-[#3F3F46] dark:text-[#E4E4E7]', timeframe === 'custom' && 'font-mono tabular-nums')}>
              {activeTimeframeLabel}
            </strong>
            {timeframe === 'month' ? ` (${currentYearMonth})` : ''}
          </span>
        </div>
      </div>

      {/* Full-width 4-Column KPI Strip */}
      <Surface className="grid grid-cols-2 divide-y divide-[#E6E4E0] lg:grid-cols-4 lg:divide-x lg:divide-y-0 dark:divide-[#27272A]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            {t.overview.kpiReady}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
            {dueQueueAll.length}
          </div>
          <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A]">
            {dueQueueAll.length === 0
              ? t.overview.kpiReadySub
              : lang === 'zh'
                ? `${dueQueuePostCount} 篇内容 · ${dueQueueAll.length} 个平台版本`
                : `${dueQueuePostCount} ${dueQueuePostCount === 1 ? 'post' : 'posts'} · ${dueQueueAll.length} platform ${dueQueueAll.length === 1 ? 'draft' : 'drafts'}`}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            {t.overview.kpiAi}
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-2xl font-semibold tabular-nums',
              pendingAiChecks > 0
                ? 'text-[#B45309] dark:text-[#FBBF24]'
                : 'text-[#18181B] dark:text-[#FAFAFA]'
            )}
          >
            {pendingAiChecks}
          </div>
          <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A]">
            {t.overview.kpiAiSub}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            {t.overview.kpiPublished}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
            {publishedCount}
          </div>
          <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A]">
            {t.overview.kpiPublishedSub}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            {t.overview.kpiTasks}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
            {filteredOpenTasks.length}
          </div>
          <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A]">
            {filteredOpenTasks.filter((tItem) => tItem.priority === 'high').length}{' '}
            {t.overview.kpiHighPriority}
          </div>
        </div>
      </Surface>

      {/* Main 2-Column Balanced Grid */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
        {/* Left Column: Publishing Queue & Tasks */}
        <div className="flex flex-col gap-6 xl:col-span-7">
          <Surface className="flex flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                    {t.overview.queueTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    {dueQueueAll.length > dueQueue.length
                      ? lang === 'zh'
                        ? `显示前 ${dueQueue.length} / ${dueQueueAll.length} 项 · ${t.overview.timesIn} ${data.timezone}`
                        : `Showing ${dueQueue.length} of ${dueQueueAll.length} · ${t.overview.timesIn} ${data.timezone}`
                      : `${t.overview.timesIn} ${data.timezone}`}
                  </p>
                </div>
                <Link
                  to="/posts"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] hover:underline whitespace-nowrap dark:text-[#F07C56]"
                >
                  {t.overview.allPosts}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {dueQueue.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-[#71717A] dark:text-[#A1A1AA]">
                  {t.overview.emptyQueue}
                </div>
              ) : (
                <ul className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                  {dueQueue.map(({ post, variant }) => {
                    const spec = PLATFORM_SPECS[variant.platform];
                    const intentUrl = buildDirectIntentUrl(variant);
                    return (
                      <li
                        key={variant.id}
                        className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAF9F7] sm:flex-row sm:items-center sm:justify-between dark:hover:bg-[#27272A]/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                            <span className="font-medium text-[#18181B] dark:text-[#E4E4E7]">
                              {lang === 'zh' ? spec.nativeName : spec.name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={VARIANT_STATUS_TONE[variant.status]}>
                              {t.variantStatus[variant.status]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTimeInTz(
                                getEffectiveVariantSchedule(variant, post),
                                data.timezone
                              )}
                            </span>
                            {variant.aiDisclosureRequired && !variant.aiDisclosureConfirmed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                                  {t.overview.aiLabelNeeded}
                                </span>
                              </>
                            )}
                          </div>
                          <Link
                            to="/posts/$postId"
                            params={{ postId: post.id }}
                            search={{ platform: variant.platform }}
                            className="mt-1 block truncate text-sm font-medium text-[#18181B] hover:text-[#C94B26] dark:text-[#F4F4F5] dark:hover:text-[#F07C56]"
                          >
                            {variant.title || post.title}
                          </Link>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const mediaItems = variant.mediaAssetIds
                                .map((id) => {
                                  const serverItem = serverMedia.find(
                                    (m) => m.id === id && !m.deletedAt && !m.storageDeletedAt
                                  );
                                  if (serverItem) {
                                    const rawUrl = serverItem.externalUrl || serverItem.previewUrl;
                                    const absUrl =
                                      rawUrl && rawUrl.startsWith('/') && typeof window !== 'undefined'
                                        ? `${window.location.origin}${rawUrl}`
                                        : rawUrl;
                                    return {
                                      name: serverItem.originalFilename,
                                      url: absUrl,
                                      externalProvider: serverItem.externalProvider,
                                      mediaType: serverItem.mediaType,
                                    };
                                  }
                                  const localItem = data.media.find((m) => m.id === id && !m.deletedAt);
                                  if (!localItem) return null;
                                  const rawUrl = localItem.previewUrl;
                                  const absUrl =
                                    rawUrl && rawUrl.startsWith('/') && typeof window !== 'undefined'
                                      ? `${window.location.origin}${rawUrl}`
                                      : rawUrl;
                                  return {
                                    name: localItem.originalFilename,
                                    url: absUrl,
                                    mediaType: localItem.mediaType,
                                  };
                                })
                                .filter((item): item is NonNullable<typeof item> => Boolean(item));
                              await copyToClipboard(formatCopyPack(variant, mediaItems));
                              recordPublishEvent({
                                postId: post.id,
                                variantId: variant.id,
                                platform: variant.platform,
                                actorType: 'user',
                                eventType: 'copy_pack_used',
                                note: 'Copied formatted pack from overview queue.',
                              });
                              notify(`${t.common.copied} ${spec.shortName}`, 'success');
                            }}
                            title={t.common.copy}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4E0] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {t.common.copy}
                          </button>
                          {intentUrl && (
                            <a
                              href={intentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                recordPublishEvent({
                                  postId: post.id,
                                  variantId: variant.id,
                                  platform: variant.platform,
                                  actorType: 'user',
                                  eventType: 'intent_opened',
                                  note: 'Opened direct intent link from overview queue.',
                                  nextStatus: 'opened',
                                })
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4E0] bg-white px-2.5 text-xs font-medium text-[#C94B26] hover:bg-[#FDF1EC] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F07C56] dark:hover:bg-[#431A0F]/30"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t.overview.intent}
                            </a>
                          )}
                          <Link
                            to="/posts/$postId"
                            params={{ postId: post.id }}
                            search={{ platform: variant.platform }}
                            className="inline-flex h-8 items-center rounded-md px-2 text-xs font-medium text-[#52525B] hover:bg-[#F0EEEA] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                          >
                            {t.common.open}
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
          </Surface>

          <Surface>
              <div className="flex items-center justify-between border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
                <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {t.overview.tasksTitle}
                </h2>
                <Link
                  to="/tasks"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] hover:underline whitespace-nowrap dark:text-[#F07C56]"
                >
                  {t.overview.openBoard}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {openTasks.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-[#71717A] dark:text-[#A1A1AA]">
                  {t.overview.emptyTasks}
                </div>
              ) : (
                <ul className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                  {openTasks.map((task) => {
                    const repeatSummary = formatRepeatSummary(task.repeat, lang);
                    return (
                      <li
                        key={task.id}
                        className="flex items-start gap-3 px-5 py-3 hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const res = updateTask(task.id, { status: 'done' });
                            if (res.rolledOver && res.nextDueAt) {
                              const nextLabel = formatDateTimeInTz(res.nextDueAt, data.timezone);
                              notify(
                                lang === 'zh'
                                  ? `已完成，下次重复已安排至 ${nextLabel}`
                                  : `Completed — next repeat: ${nextLabel}`,
                                'success'
                              );
                            } else {
                              notify(lang === 'zh' ? '任务已完成' : 'Task marked done', 'success');
                            }
                          }}
                          aria-label={task.title}
                          className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-[#A1A1AA] text-transparent hover:border-[#C94B26] hover:text-[#C94B26] cursor-pointer dark:border-[#475569] dark:hover:border-[#F07C56]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {task.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                            <span>{t.taskCategory[task.category]}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                task.priority === 'high' && 'font-medium text-[#B91C1C] dark:text-[#F87171]',
                                task.priority === 'medium' && 'text-[#B45309] dark:text-[#FBBF24]'
                              )}
                            >
                              {t.taskPriority[task.priority]} {t.overview.priorityLabel}
                            </span>
                            {task.dueAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatDateTimeInTz(task.dueAt, data.timezone)}
                                </span>
                              </>
                            )}
                            {repeatSummary && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#D4D4D8]">
                                  <Repeat className="h-3 w-3 text-[#C94B26] dark:text-[#F07C56]" />
                                  {repeatSummary}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
          </Surface>
        </div>

        {/* Right Column: Active Channels Snapshot */}
        <Surface className="flex flex-col xl:col-span-5">
            <div className="flex items-center justify-between border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {t.overview.channelReadiness}
                </h2>
                <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {activeChannelCount > 0 && activeChannelCount < platformCoverage.length
                    ? lang === 'zh'
                      ? `${activeChannelCount} 个活跃平台 · 共 ${platformCoverage.length} 个`
                      : `${activeChannelCount} active of ${platformCoverage.length} platforms`
                    : t.overview.channelSub}
                </p>
              </div>
              <Link
                to="/platforms"
                className="text-xs font-medium text-[#C94B26] hover:underline whitespace-nowrap dark:text-[#F07C56]"
              >
                {t.overview.capabilities}
              </Link>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E6E4E0] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:text-[#A1A1AA]">
                    <th className="px-5 py-2.5">{t.overview.colPlatform}</th>
                    <th className="px-3 py-2.5 text-right">{lang === 'zh' ? '草稿' : 'Drafts'}</th>
                    <th className="px-3 py-2.5 text-right">{t.overview.colQueued}</th>
                    <th className="px-5 py-2.5 text-right">{t.overview.kpiPublished}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                  {visibleChannels.map(({ platform, spec, account, accountCount, drafts, readyOrFilled, published, needsAi, targetRoute }) => (
                    <tr
                      key={platform}
                      className="transition-colors hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40"
                    >
                      <td className="px-5 py-2.5">
                        <Link
                          to={targetRoute}
                          className="group block focus-visible:outline-none focus-visible:underline"
                        >
                          <div className="font-medium text-[#18181B] group-hover:text-[#C94B26] dark:text-[#F4F4F5] dark:group-hover:text-[#F07C56]">
                            {lang === 'zh' ? spec.nativeName : spec.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#71717A] dark:text-[#71717A]">
                            <span>
                              {account
                                ? accountCount > 1
                                  ? `${account.handle} +${accountCount - 1}`
                                  : account.handle
                                : t.overview.notLinked}
                            </span>
                            {needsAi > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                                  {lang === 'zh'
                                    ? `${needsAi} 项需确认 AI 标识`
                                    : `${needsAi} AI label due`}
                                </span>
                              </>
                            )}
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {drafts > 0 ? drafts : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right font-mono text-xs tabular-nums',
                          readyOrFilled > 0
                            ? 'font-medium text-[#C94B26] dark:text-[#F07C56]'
                            : 'text-[#71717A] dark:text-[#71717A]'
                        )}
                      >
                        {readyOrFilled > 0 ? readyOrFilled : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-5 py-2.5 text-right font-mono text-xs tabular-nums',
                          published > 0
                            ? 'font-medium text-[#15803D] dark:text-[#4ADE80]'
                            : 'text-[#71717A] dark:text-[#71717A]'
                        )}
                      >
                        {published > 0 ? published : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {activeChannelCount > 0 && activeChannelCount < platformCoverage.length && (
              <div className="border-t border-[#E6E4E0] px-5 py-2.5 dark:border-[#27272A]">
                <button
                  type="button"
                  onClick={() => setShowAllChannels((prev) => !prev)}
                  className="text-xs font-medium text-[#52525B] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
                >
                  {showAllChannels
                    ? lang === 'zh'
                      ? `仅显示活跃平台 (${activeChannelCount})`
                      : `Show active only (${activeChannelCount})`
                    : lang === 'zh'
                      ? `显示全部 ${platformCoverage.length} 个平台`
                      : `Show all ${platformCoverage.length} platforms`}
                </button>
              </div>
            )}
        </Surface>
      </div>

      {/* GitHub Activity */}
      <Surface className="overflow-hidden">
        {!githubUsername ? (
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] text-[#3F3F46] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#D4D4D8]">
                <Github className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {lang === 'zh' ? 'GitHub 活动统计' : 'GitHub Activity'}
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {lang === 'zh'
                    ? '在设置中绑定 GitHub 用户名或主页链接，即可在总览中查看提交与仓库动态。'
                    : 'Link your GitHub username or profile URL in Settings to track commits, repos, and stars here.'}
                </p>
              </div>
            </div>
            <Link to="/settings" className="shrink-0">
              <Button variant="secondary" size="sm">
                <Settings className="h-3.5 w-3.5" />
                {lang === 'zh' ? '前往设置' : 'Configure in Settings'}
              </Button>
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
              <div className="flex items-center gap-3 min-w-0">
                {githubStats?.avatarUrl ? (
                  <img
                    src={githubStats.avatarUrl}
                    alt={githubStats.username}
                    className="h-9 w-9 shrink-0 rounded-full border border-[#E6E4E0] object-cover dark:border-[#3F3F46]"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E6E4E0] bg-[#FAF9F7] text-[#3F3F46] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#D4D4D8]">
                    <Github className="h-4.5 w-4.5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {lang === 'zh' ? 'GitHub 活动统计' : 'GitHub Activity'}
                    </h2>
                    <a
                      href={
                        githubStats?.profileUrl ||
                        `https://github.com/${encodeURIComponent(githubUsername)}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                    >
                      @{githubStats?.username || githubUsername}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    {githubStats
                      ? githubStats.commitsSource === 'graphql' || githubStats.commitsSource === 'github_web'
                        ? lang === 'zh'
                          ? `贡献日历统计 · 更新于 ${formatDateTimeInTz(githubStats.fetchedAt, data.timezone)}`
                          : `Contribution calendar · Updated ${formatDateTimeInTz(githubStats.fetchedAt, data.timezone)}`
                        : lang === 'zh'
                          ? `基于公开 Push 事件 · 更新于 ${formatDateTimeInTz(githubStats.fetchedAt, data.timezone)}`
                          : `Based on recent public push events · Updated ${formatDateTimeInTz(githubStats.fetchedAt, data.timezone)}`
                      : lang === 'zh'
                        ? '正在加载 GitHub 数据...'
                        : 'Fetching live profile activity...'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={githubRefreshing || githubQuery.isLoading}
                  onClick={() => void handleRefreshGithub()}
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', githubRefreshing && 'animate-spin')} />
                  {lang === 'zh' ? '刷新' : 'Refresh'}
                </Button>
                <Link to="/settings">
                  <Button variant="ghost" size="sm">
                    <Settings className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '设置' : 'Settings'}
                  </Button>
                </Link>
              </div>
            </div>

            {githubQuery.isLoading && !githubStats ? (
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="space-y-2">
                      <div className="h-3 w-20 animate-pulse rounded bg-[#E6E4E0] dark:bg-[#27272A]" />
                      <div className="h-7 w-14 animate-pulse rounded bg-[#E6E4E0] dark:bg-[#27272A]" />
                      <div className="h-3 w-24 animate-pulse rounded bg-[#F0EEEA] dark:bg-[#1F1F23]" />
                    </div>
                  ))}
                </div>
                <div className="h-16 w-full animate-pulse rounded-lg bg-[#F0EEEA] dark:bg-[#1F1F23]" />
              </div>
            ) : githubQuery.isError && !githubStats ? (
              <div className="flex flex-col items-start justify-between gap-3 px-5 py-6 sm:flex-row sm:items-center">
                <p className="text-sm text-[#991B1B] dark:text-[#FCA5A5]">
                  {githubQuery.error instanceof Error
                    ? githubQuery.error.message
                    : lang === 'zh'
                      ? '无法加载 GitHub 数据。'
                      : 'Could not load GitHub stats.'}
                </p>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void githubQuery.refetch()}>
                    {lang === 'zh' ? '重试' : 'Retry'}
                  </Button>
                  <Link to="/settings">
                    <Button variant="ghost" size="sm">
                      {lang === 'zh' ? '检查用户名' : 'Edit Profile'}
                    </Button>
                  </Link>
                </div>
              </div>
            ) : githubStats ? (
              <div>
                {/* 4-column KPI strip */}
                <div className="grid grid-cols-2 divide-y divide-[#E6E4E0] border-b border-[#E6E4E0] lg:grid-cols-4 lg:divide-x lg:divide-y-0 dark:divide-[#27272A] dark:border-[#27272A]">
                  <div className="p-4 sm:p-5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <GitCommitHorizontal className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      {githubStats.commitsSource === 'graphql' || githubStats.commitsSource === 'github_web'
                        ? lang === 'zh'
                          ? '贡献 (30 天)'
                          : 'Contributions (30d)'
                        : lang === 'zh'
                          ? '提交 (30 天)'
                          : 'Commits (30d)'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {formatNumber(githubStats.recentCommits30d)}
                    </div>
                    <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A] tabular-nums">
                      {githubStats.totalCommitsYear !== undefined
                        ? lang === 'zh'
                          ? `近 7 天 ${formatNumber(githubStats.recentCommits7d)} · 年度 ${formatNumber(githubStats.totalCommitsYear)}`
                          : `${formatNumber(githubStats.recentCommits7d)} last 7d · ${formatNumber(githubStats.totalCommitsYear)} / yr`
                        : lang === 'zh'
                          ? `近 7 天 ${formatNumber(githubStats.recentCommits7d)} · PR ${githubStats.recentPrs30d} · Issue ${githubStats.recentIssues30d}`
                          : `${formatNumber(githubStats.recentCommits7d)} last 7d · ${githubStats.recentPrs30d} PRs · ${githubStats.recentIssues30d} issues`}
                    </div>
                  </div>
                  <div className="p-4 sm:p-5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <BookOpen className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      {lang === 'zh' ? '公开仓库' : 'Public Repos'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {formatNumber(githubStats.publicRepos)}
                    </div>
                    <div className="mt-1 truncate text-xs text-[#71717A] dark:text-[#71717A]">
                      {githubStats.lastPushAt
                        ? /^\d{4}-\d{2}-\d{2}$/.test(githubStats.lastPushAt)
                          ? lang === 'zh'
                            ? `最近活跃 ${githubStats.lastPushAt}`
                            : `Last active ${githubStats.lastPushAt}`
                          : lang === 'zh'
                            ? `最近推送 ${formatDateTimeInTz(githubStats.lastPushAt, data.timezone)}`
                            : `Last push ${formatDateTimeInTz(githubStats.lastPushAt, data.timezone)}`
                        : lang === 'zh'
                          ? '暂无近期推送记录'
                          : 'No recent push date'}
                    </div>
                  </div>
                  <div className="p-4 sm:p-5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <Star className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      {(githubStats.starsSource ?? (githubStats.commitsSource === 'github_web' ? 'pinned_repos' : 'all_repos')) === 'pinned_repos'
                        ? lang === 'zh'
                          ? '精选 Stars'
                          : 'Pinned Stars'
                        : lang === 'zh'
                          ? '累计 Stars'
                          : 'Total Stars'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {formatNumber(githubStats.totalStars)}
                    </div>
                    <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A]">
                      {(githubStats.starsSource ?? (githubStats.commitsSource === 'github_web' ? 'pinned_repos' : 'all_repos')) === 'pinned_repos'
                        ? lang === 'zh'
                          ? '主页精选/热门仓库合计'
                          : 'Across featured profile repos'
                        : lang === 'zh'
                          ? '非 Fork 公开仓库合计'
                          : 'Across non-fork public repos'}
                    </div>
                  </div>
                  <div className="p-4 sm:p-5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <Users className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      {lang === 'zh' ? '关注者' : 'Followers'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {formatNumber(githubStats.followers)}
                    </div>
                    <div className="mt-1 text-xs text-[#71717A] dark:text-[#71717A] tabular-nums">
                      {lang === 'zh'
                        ? `正在关注 ${formatNumber(githubStats.following)}`
                        : `${formatNumber(githubStats.following)} following`}
                    </div>
                  </div>
                </div>

                {/* 14-Day Activity Chart & Top Repositories */}
                <div className="grid grid-cols-1 divide-y divide-[#E6E4E0] lg:grid-cols-12 lg:divide-x lg:divide-y-0 dark:divide-[#27272A]">
                  <div className="p-5 lg:col-span-7">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
                        {githubStats.commitsSource === 'graphql' || githubStats.commitsSource === 'github_web'
                          ? lang === 'zh'
                            ? '近 14 天贡献分布'
                            : 'Daily contributions (last 14 days)'
                          : lang === 'zh'
                            ? '近 14 天提交分布 (UTC)'
                            : 'Daily commits (last 14 days, UTC)'}
                      </span>
                      <span className="font-mono text-xs text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                        {lang === 'zh'
                          ? `峰值 ${maxDailyCommits === 1 && githubStats.dailyCommits.every((d) => d.count === 0) ? 0 : maxDailyCommits}/天`
                          : `Peak ${githubStats.dailyCommits.every((d) => d.count === 0) ? 0 : maxDailyCommits}/day`}
                      </span>
                    </div>
                    <div className="flex h-20 items-end gap-1.5">
                      {githubStats.dailyCommits.map((day) => {
                        const pct = day.count > 0 ? Math.max(12, Math.round((day.count / maxDailyCommits) * 100)) : 4;
                        const isContrib = githubStats.commitsSource === 'graphql' || githubStats.commitsSource === 'github_web';
                        const unit = isContrib
                          ? day.count === 1
                            ? 'contribution'
                            : 'contributions'
                          : day.count === 1
                            ? 'commit'
                            : 'commits';
                        return (
                          <div
                            key={day.date}
                            title={`${day.date}: ${day.count} ${unit}`}
                            className="group flex h-full flex-1 flex-col items-center justify-end"
                          >
                            <div
                              style={{ height: `${pct}%` }}
                              className={cn(
                                'w-full rounded-t-sm transition-colors',
                                day.count > 0
                                  ? 'bg-[#C94B26]/85 group-hover:bg-[#B03E1E] dark:bg-[#F07C56]/85 dark:group-hover:bg-[#F6A082]'
                                  : 'bg-[#E6E4E0] dark:bg-[#27272A]'
                              )}
                            />
                          </div>
                        );
                      })}
                    </div>
                    {githubStats.dailyCommits.length > 0 && (
                      <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#71717A] tabular-nums dark:text-[#71717A]">
                        <span>{githubStats.dailyCommits[0]?.date.slice(5)}</span>
                        <span>{githubStats.dailyCommits[githubStats.dailyCommits.length - 1]?.date.slice(5)}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-5 lg:col-span-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
                        {lang === 'zh' ? '热门仓库' : 'Top Repositories'}
                      </span>
                      <a
                        href={`${githubStats.profileUrl}?tab=repositories`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                      >
                        {lang === 'zh' ? '全部仓库' : 'View all'}
                      </a>
                    </div>
                    {githubStats.topRepos.length === 0 ? (
                      <p className="py-4 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        {lang === 'zh' ? '暂无公开非 Fork 仓库。' : 'No public non-fork repositories found.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                        {githubStats.topRepos.map((repo) => (
                          <li key={repo.url} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                            <div className="min-w-0 flex-1">
                              <a
                                href={repo.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1 truncate text-sm font-medium text-[#18181B] hover:text-[#C94B26] dark:text-[#F4F4F5] dark:hover:text-[#F07C56]"
                              >
                                <span className="truncate">{repo.name}</span>
                                <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                              </a>
                              {repo.language && (
                                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                                  {repo.language}
                                </div>
                              )}
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-[#52525B] tabular-nums dark:text-[#D4D4D8]">
                              <Star className="h-3 w-3 text-[#C94B26] dark:text-[#F07C56]" />
                              {formatNumber(repo.stars)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </Surface>
    </div>
  );
}
