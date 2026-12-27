import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Repeat,
} from 'lucide-react';
import {
  buildDirectIntentUrl,
  formatCopyPack,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  VARIANT_STATUS_TONE,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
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
  const [timeframe, setTimeframe] = useState<TimeframeValue>('30d');
  const [showAllChannels, setShowAllChannels] = useState(false);
  const [serverMedia, setServerMedia] = useState<ServerMediaAsset[]>([]);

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
      const refIso =
        variant.status === 'published'
          ? variant.publishedAt || variant.updatedAt || post.updatedAt
          : variant.scheduledAt || variant.updatedAt || post.updatedAt;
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
      .filter(({ variant }) => ['ready', 'reminded', 'filled', 'opened'].includes(variant.status))
      .sort((a, b) => {
        const ta = a.variant.scheduledAt ? new Date(a.variant.scheduledAt).getTime() : Infinity;
        const tb = b.variant.scheduledAt ? new Date(b.variant.scheduledAt).getTime() : Infinity;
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
      ({ variant }) => variant.status === 'published'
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
      const drafts = variants.filter(({ variant }) => variant.status === 'draft').length;
      const readyOrFilled = variants.filter(({ variant }) =>
        ['ready', 'reminded', 'filled', 'opened'].includes(variant.status)
      ).length;
      const publishedLocal = variants.filter(({ variant }) => variant.status === 'published').length;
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
        actions={
          <>
            <Link to="/tasks">
              <Button variant="secondary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.overview.addTask}
              </Button>
            </Link>
            <Link to="/posts/new">
              <Button variant="primary" size="sm">
                {t.overview.composePost}
              </Button>
            </Link>
          </>
        }
      />

      {/* Timeframe Filter Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-fit flex-wrap items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
          {timeframeOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTimeframe(opt.value)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                timeframe === opt.value
                  ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                  : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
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
        <div className="inline-flex items-center gap-1.5 text-xs text-[#667085] dark:text-[#94A3B8]">
          <Calendar className="h-3.5 w-3.5" />
          <span>
            {t.overview.showingLabel}:{' '}
            <strong className={cn('font-medium text-[#344054] dark:text-[#E2E8F0]', timeframe === 'custom' && 'font-mono tabular-nums')}>
              {activeTimeframeLabel}
            </strong>
            {timeframe === 'month' ? ` (${currentYearMonth})` : ''}
          </span>
        </div>
      </div>

      {/* Full-width 4-Column KPI Strip */}
      <Surface className="grid grid-cols-2 divide-y divide-[#E4E7EC] lg:grid-cols-4 lg:divide-x lg:divide-y-0 dark:divide-[#1E293B]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            {t.overview.kpiReady}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {dueQueueAll.length}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            {dueQueueAll.length === 0
              ? t.overview.kpiReadySub
              : lang === 'zh'
                ? `${dueQueuePostCount} 篇内容 · ${dueQueueAll.length} 个平台版本`
                : `${dueQueuePostCount} ${dueQueuePostCount === 1 ? 'post' : 'posts'} · ${dueQueueAll.length} platform ${dueQueueAll.length === 1 ? 'draft' : 'drafts'}`}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            {t.overview.kpiAi}
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-2xl font-semibold tabular-nums',
              pendingAiChecks > 0
                ? 'text-[#B45309] dark:text-[#FBBF24]'
                : 'text-[#101828] dark:text-[#F8FAFC]'
            )}
          >
            {pendingAiChecks}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            {t.overview.kpiAiSub}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            {t.overview.kpiPublished}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {publishedCount}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            {t.overview.kpiPublishedSub}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            {t.overview.kpiTasks}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {filteredOpenTasks.length}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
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
              <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                    {t.overview.queueTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                    {dueQueueAll.length > dueQueue.length
                      ? lang === 'zh'
                        ? `显示前 ${dueQueue.length} / ${dueQueueAll.length} 项 · ${t.overview.timesIn} ${data.timezone}`
                        : `Showing ${dueQueue.length} of ${dueQueueAll.length} · ${t.overview.timesIn} ${data.timezone}`
                      : `${t.overview.timesIn} ${data.timezone}`}
                  </p>
                </div>
                <Link
                  to="/posts"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
                >
                  {t.overview.allPosts}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {dueQueue.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
                  {t.overview.emptyQueue}
                </div>
              ) : (
                <ul className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                  {dueQueue.map(({ post, variant }) => {
                    const spec = PLATFORM_SPECS[variant.platform];
                    const intentUrl = buildDirectIntentUrl(variant);
                    return (
                      <li
                        key={variant.id}
                        className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-[#F9FAFB] sm:flex-row sm:items-center sm:justify-between dark:hover:bg-[#1E293B]/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                            <span className="font-medium text-[#101828] dark:text-[#E2E8F0]">
                              {lang === 'zh' ? spec.nativeName : spec.name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={VARIANT_STATUS_TONE[variant.status]}>
                              {t.variantStatus[variant.status]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTimeInTz(variant.scheduledAt, data.timezone)}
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
                            className="mt-1 block truncate text-sm font-medium text-[#101828] hover:text-[#1D4ED8] dark:text-[#F1F5F9] dark:hover:text-[#60A5FA]"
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
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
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
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#60A5FA] dark:hover:bg-[#1E3A8A]/30"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t.overview.intent}
                            </a>
                          )}
                          <Link
                            to="/posts/$postId"
                            params={{ postId: post.id }}
                            search={{ platform: variant.platform }}
                            className="inline-flex h-8 items-center rounded-md px-2 text-xs font-medium text-[#475467] hover:bg-[#F2F4F7] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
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
              <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
                <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  {t.overview.tasksTitle}
                </h2>
                <Link
                  to="/tasks"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
                >
                  {t.overview.openBoard}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {openTasks.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
                  {t.overview.emptyTasks}
                </div>
              ) : (
                <ul className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                  {openTasks.map((task) => {
                    const repeatSummary = formatRepeatSummary(task.repeat, lang);
                    return (
                      <li
                        key={task.id}
                        className="flex items-start gap-3 px-5 py-3 hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40"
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
                          className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-[#98A2B3] text-transparent hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer dark:border-[#475569] dark:hover:border-[#60A5FA]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                            {task.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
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
                                <span className="inline-flex items-center gap-1 text-[#475467] dark:text-[#CBD5E1]">
                                  <Repeat className="h-3 w-3 text-[#1D4ED8] dark:text-[#60A5FA]" />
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
            <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  {t.overview.channelReadiness}
                </h2>
                <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                  {activeChannelCount > 0 && activeChannelCount < platformCoverage.length
                    ? lang === 'zh'
                      ? `${activeChannelCount} 个活跃平台 · 共 ${platformCoverage.length} 个`
                      : `${activeChannelCount} active of ${platformCoverage.length} platforms`
                    : t.overview.channelSub}
                </p>
              </div>
              <Link
                to="/platforms"
                className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
              >
                {t.overview.capabilities}
              </Link>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:text-[#94A3B8]">
                    <th className="px-5 py-2.5">{t.overview.colPlatform}</th>
                    <th className="px-3 py-2.5 text-right">{lang === 'zh' ? '草稿' : 'Drafts'}</th>
                    <th className="px-3 py-2.5 text-right">{t.overview.colQueued}</th>
                    <th className="px-5 py-2.5 text-right">{t.overview.kpiPublished}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                  {visibleChannels.map(({ platform, spec, account, accountCount, drafts, readyOrFilled, published, needsAi, targetRoute }) => (
                    <tr
                      key={platform}
                      className="transition-colors hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40"
                    >
                      <td className="px-5 py-2.5">
                        <Link
                          to={targetRoute}
                          className="group block focus-visible:outline-none focus-visible:underline"
                        >
                          <div className="font-medium text-[#101828] group-hover:text-[#1D4ED8] dark:text-[#F1F5F9] dark:group-hover:text-[#60A5FA]">
                            {lang === 'zh' ? spec.nativeName : spec.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#667085] dark:text-[#64748B]">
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
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-[#667085] dark:text-[#94A3B8]">
                        {drafts > 0 ? drafts : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right font-mono text-xs tabular-nums',
                          readyOrFilled > 0
                            ? 'font-medium text-[#1D4ED8] dark:text-[#60A5FA]'
                            : 'text-[#667085] dark:text-[#64748B]'
                        )}
                      >
                        {readyOrFilled > 0 ? readyOrFilled : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-5 py-2.5 text-right font-mono text-xs tabular-nums',
                          published > 0
                            ? 'font-medium text-[#15803D] dark:text-[#4ADE80]'
                            : 'text-[#667085] dark:text-[#64748B]'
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
              <div className="border-t border-[#E4E7EC] px-5 py-2.5 dark:border-[#1E293B]">
                <button
                  type="button"
                  onClick={() => setShowAllChannels((prev) => !prev)}
                  className="text-xs font-medium text-[#475467] hover:text-[#101828] cursor-pointer dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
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
    </div>
  );
}
