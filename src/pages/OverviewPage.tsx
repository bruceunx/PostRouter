import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Plus,
} from 'lucide-react';
import {
  buildDirectIntentUrl,
  formatCopyPack,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  VARIANT_STATUS_LABEL,
  VARIANT_STATUS_TONE,
} from '@/src/lib/schemas';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, copyToClipboard, formatDateTimeInTz, formatNumber } from '@/src/lib/utils';
import { Button, PageHeader, SafeImage, Surface } from '@/src/components/ui';

export function OverviewPage() {
  const { data, updateTask, recordPublishEvent, notify } = useWorkspace();

  const allVariants = useMemo(
    () =>
      data.posts.flatMap((post) =>
        post.variants.map((variant) => ({ post, variant }))
      ),
    [data.posts]
  );

  const dueQueue = useMemo(() => {
    return allVariants
      .filter(({ variant }) => ['ready', 'reminded', 'filled', 'opened'].includes(variant.status))
      .sort((a, b) => {
        const ta = a.variant.scheduledAt ? new Date(a.variant.scheduledAt).getTime() : Infinity;
        const tb = b.variant.scheduledAt ? new Date(b.variant.scheduledAt).getTime() : Infinity;
        return ta - tb;
      })
      .slice(0, 6);
  }, [allVariants]);

  const openTasks = useMemo(
    () =>
      data.tasks
        .filter((t) => t.status !== 'done')
        .sort((a, b) => {
          const prio = { high: 0, medium: 1, low: 2 };
          return prio[a.priority] - prio[b.priority];
        })
        .slice(0, 5),
    [data.tasks]
  );

  const pendingAiChecks = useMemo(
    () =>
      allVariants.filter(
        ({ variant }) => variant.aiDisclosureRequired && !variant.aiDisclosureConfirmed
      ).length,
    [allVariants]
  );

  const publishedCount = useMemo(
    () => allVariants.filter(({ variant }) => variant.status === 'published').length + data.syncedPosts.length,
    [allVariants, data.syncedPosts.length]
  );

  const platformCoverage = useMemo(() => {
    return PLATFORM_VALUES.map((platform) => {
      const spec = PLATFORM_SPECS[platform];
      const account = data.accounts.find((a) => a.platform === platform);
      const variants = allVariants.filter(({ variant }) => variant.platform === platform);
      const needsAi = variants.filter(
        ({ variant }) => variant.aiDisclosureRequired && !variant.aiDisclosureConfirmed
      ).length;
      const readyOrFilled = variants.filter(({ variant }) =>
        ['ready', 'reminded', 'filled'].includes(variant.status)
      ).length;
      return { platform, spec, account, readyOrFilled, needsAi, total: variants.length };
    });
  }, [allVariants, data.accounts]);

  const recentSynced = useMemo(() => data.syncedPosts.slice(0, 3), [data.syncedPosts]);

  const showMarketing = data.mode === 'unified' || data.mode === 'marketing';
  const showPersonal = data.mode === 'unified' || data.mode === 'personal';

  const modeHeading =
    data.mode === 'personal'
      ? 'Personal Work Desk'
      : data.mode === 'marketing'
        ? 'Marketing Manager Desk'
        : 'Overview';

  const modeDesc =
    data.mode === 'personal'
      ? `Focus tasks and cross-functional follow-ups for ${data.ownerName}.`
      : `Draft once, review manually, and publish across 9 global and China channels.`;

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
                Add Task
              </Button>
            </Link>
            <Link to="/posts/new">
              <Button variant="primary" size="sm">
                Compose Post
              </Button>
            </Link>
          </>
        }
      />

      {/* Full-width 4-Column KPI Strip */}
      <Surface className="grid grid-cols-2 divide-y divide-[#E4E7EC] lg:grid-cols-4 lg:divide-x lg:divide-y-0 dark:divide-[#1E293B]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            Ready to Publish
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {dueQueue.length}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            Awaiting manual click
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            AI Checks Pending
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
            China 2026 labeling rule
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            Tracked Published
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {publishedCount}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            Local + synced posts
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#667085] dark:text-[#94A3B8]">
            Open Work Tasks
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
            {data.tasks.filter((t) => t.status !== 'done').length}
          </div>
          <div className="mt-1 text-xs text-[#667085] dark:text-[#64748B]">
            {data.tasks.filter((t) => t.status !== 'done' && t.priority === 'high').length} high priority
          </div>
        </div>
      </Surface>

      {/* Main 2-Column Balanced Grid */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
        {/* Left Column: Publishing Queue & Tasks */}
        <div className={cn('flex flex-col gap-6', showMarketing && showPersonal ? 'xl:col-span-7' : 'xl:col-span-12')}>
          {showMarketing && (
            <Surface className="flex flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                    Publishing Queue
                  </h2>
                  <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                    Times shown in {data.timezone}
                  </p>
                </div>
                <Link
                  to="/posts"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
                >
                  All posts
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {dueQueue.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
                  No variants currently queued. Open a post to mark variants ready.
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
                              {spec.name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={VARIANT_STATUS_TONE[variant.status]}>
                              {VARIANT_STATUS_LABEL[variant.status]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTimeInTz(variant.scheduledAt, data.timezone)}
                            </span>
                            {variant.aiDisclosureRequired && !variant.aiDisclosureConfirmed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                                  AI label needed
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
                              await copyToClipboard(formatCopyPack(variant));
                              recordPublishEvent({
                                postId: post.id,
                                variantId: variant.id,
                                platform: variant.platform,
                                actorType: 'user',
                                eventType: 'copy_pack_used',
                                note: 'Copied formatted pack from overview queue.',
                              });
                              notify(`Copied ${spec.name} pack`, 'success');
                            }}
                            title="Copy pack"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy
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
                              Intent
                            </a>
                          )}
                          <Link
                            to="/posts/$postId"
                            params={{ postId: post.id }}
                            search={{ platform: variant.platform }}
                            className="inline-flex h-8 items-center rounded-md px-2 text-xs font-medium text-[#475467] hover:bg-[#F2F4F7] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                          >
                            Open
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Surface>
          )}

          {showPersonal && (
            <Surface>
              <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
                <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  Focus & Work Tasks
                </h2>
                <Link
                  to="/tasks"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
                >
                  Open board
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <ul className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                {openTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-start gap-3 px-5 py-3 hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        updateTask(task.id, { status: 'done' });
                        notify('Task marked done', 'success');
                      }}
                      aria-label={`Complete ${task.title}`}
                      className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-[#98A2B3] text-transparent hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer dark:border-[#475569] dark:hover:border-[#60A5FA]"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {task.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                        <span>{task.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            task.priority === 'high' && 'font-medium text-[#B91C1C] dark:text-[#F87171]',
                            task.priority === 'medium' && 'text-[#B45309] dark:text-[#FBBF24]'
                          )}
                        >
                          {task.priority} priority
                        </span>
                        {task.dueAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTimeInTz(task.dueAt, data.timezone)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Surface>
          )}
        </div>

        {/* Right Column: 9-Platform Coverage Matrix */}
        {showMarketing && (
          <Surface className="flex flex-col xl:col-span-5">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                  Channel Readiness
                </h2>
                <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                  5 Global · 4 China platforms
                </p>
              </div>
              <Link
                to="/platforms"
                className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
              >
                Capabilities
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:text-[#94A3B8]">
                    <th className="px-5 py-2.5">Platform</th>
                    <th className="px-3 py-2.5">Mode</th>
                    <th className="px-3 py-2.5 text-right">Queued</th>
                    <th className="px-5 py-2.5 text-right">AI Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                  {platformCoverage.map(({ platform, spec, account, readyOrFilled, needsAi }) => (
                    <tr
                      key={platform}
                      className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40"
                    >
                      <td className="px-5 py-2.5">
                        <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                          {spec.name}
                        </div>
                        <div className="text-xs text-[#667085] dark:text-[#64748B]">
                          {account?.handle ?? 'Not linked'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#475467] dark:text-[#94A3B8] whitespace-nowrap">
                        {account?.authMode === 'extension' ? 'Extension' : 'Manual'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-[#101828] dark:text-[#E2E8F0]">
                        {readyOrFilled}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-xs tabular-nums">
                        {needsAi > 0 ? (
                          <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                            {needsAi} due
                          </span>
                        ) : (
                          <span className="text-[#667085] dark:text-[#64748B]">Clear</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        )}
      </div>

      {/* Bottom Row: Recent Synced Posts */}
      {showMarketing && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              Recent Published & Synced Posts
            </h2>
            <Link
              to="/feed"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap dark:text-[#60A5FA]"
            >
              View unified feed
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {recentSynced.map((item) => (
              <Surface key={item.id} className="overflow-hidden flex flex-col">
                <div className="h-36 w-full overflow-hidden border-b border-[#E4E7EC] dark:border-[#1E293B]">
                  <SafeImage
                    src={item.thumbnailUrl}
                    alt={item.title}
                    fallbackLabel={PLATFORM_SPECS[item.platform].name}
                    className="h-full w-full"
                  />
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-center gap-2 text-xs text-[#667085] dark:text-[#94A3B8]">
                    <span className="font-medium text-[#101828] dark:text-[#E2E8F0]">
                      {PLATFORM_SPECS[item.platform].name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.source.replace(/_/g, ' ')}</span>
                  </div>
                  <h3 className="mt-1.5 line-clamp-2 text-sm font-semibold text-[#101828] dark:text-[#F1F5F9]">
                    {item.title}
                  </h3>
                  <div className="mt-auto pt-3 flex items-center gap-4 border-t border-[#E4E7EC] text-xs font-mono tabular-nums text-[#475467] dark:border-[#1E293B] dark:text-[#94A3B8]">
                    <span>{formatNumber(item.metrics.views)} views</span>
                    <span>{formatNumber(item.metrics.likes)} likes</span>
                    <span>{formatNumber(item.metrics.shares)} shares</span>
                  </div>
                </div>
              </Surface>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
