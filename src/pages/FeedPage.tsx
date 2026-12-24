import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Calendar, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  type ExternalPostSource,
  type Platform,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type SyncedExternalPost,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { SHANGHAI_MEDIA_ASSET, VERTICAL_MEDIA_ASSET } from '@/src/lib/seedData';
import {
  getDefaultCustomRange,
  getYearMonthInTz,
  isInTimeframe,
  type TimeframeValue,
} from '@/src/lib/timeframe';
import { resolveSyncedPostThumbnail, useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateShort, formatNumber } from '@/src/lib/utils';
import { Button, Input, Modal, PageHeader, SafeImage, Select, Surface } from '@/src/components/ui';
import { DateRangePicker, type DateRangeValue } from '@/src/components/DateRangePicker';

const col = createColumnHelper<SyncedExternalPost>();

export function FeedPage() {
  const { lang, t } = useI18n();
  const { data, importSyncedPosts } = useWorkspace();
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | ExternalPostSource>('all');
  const [timeframe, setTimeframe] = useState<TimeframeValue>('all');
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'publishedAt', desc: true }]);
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const { nowMs, currentYearMonth, defaultCustomRange } = useMemo(() => {
    const now = new Date();
    return {
      nowMs: now.getTime(),
      currentYearMonth: getYearMonthInTz(now, data.timezone),
      defaultCustomRange: getDefaultCustomRange(data.timezone, 30),
    };
  }, [data.timezone]);

  const [customRange, setCustomRange] = useState<DateRangeValue>(defaultCustomRange);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.syncedPosts.filter((p) => {
      if (platformFilter !== 'all' && p.platform !== platformFilter) return false;
      if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
      if (
        !isInTimeframe(
          p.publishedAt || p.syncedAt,
          timeframe,
          nowMs,
          currentYearMonth,
          data.timezone,
          false,
          customRange
        )
      ) {
        return false;
      }
      if (q && !`${p.title} ${p.excerpt} ${p.externalKey}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [
    currentYearMonth,
    customRange,
    data.syncedPosts,
    data.timezone,
    nowMs,
    platformFilter,
    search,
    sourceFilter,
    timeframe,
  ]);

  const timeframeOptions: Array<{ value: TimeframeValue; label: string }> = [
    { value: '7d', label: t.overview.filter7d },
    { value: '30d', label: t.overview.filter30d },
    { value: 'month', label: t.overview.filterMonth },
    { value: 'all', label: t.overview.filterAll },
  ];

  const activeTimeframeLabel =
    timeframe === 'custom'
      ? `${customRange.start} – ${customRange.end}`
      : timeframeOptions.find((o) => o.value === timeframe)?.label ?? t.overview.filterAll;

  const columns = useMemo(
    () => [
      col.accessor('title', {
        header: t.feed.colPost,
        cell: (info) => {
          const item = info.row.original;
          return (
            <div className="flex min-w-[260px] items-center gap-3">
              <SafeImage
                src={resolveSyncedPostThumbnail(item, data.posts, data.media)}
                alt={item.title}
                className="h-10 w-14 shrink-0 rounded border border-[#E4E7EC] dark:border-[#334155]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-[#101828] dark:text-[#F1F5F9]">
                    {item.title}
                  </span>
                  {item.externalUrl && (
                    <a
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#667085] hover:text-[#1D4ED8] shrink-0"
                      aria-label="Open live post"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="truncate text-xs text-[#667085] dark:text-[#94A3B8]">
                  {lang === 'zh' ? PLATFORM_SPECS[item.platform].nativeName : PLATFORM_SPECS[item.platform].name} · {item.platformStatus.replace(/_/g, ' ')}
                </div>
              </div>
            </div>
          );
        },
      }),
      col.accessor('source', {
        header: t.feed.colSource,
        cell: (info) => (
          <span className="text-xs text-[#475467] dark:text-[#CBD5E1] whitespace-nowrap">
            {info.getValue().replace(/_/g, ' ')}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.views, {
        id: 'views',
        header: t.feed.colViews,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#101828] dark:text-[#E2E8F0]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.likes, {
        id: 'likes',
        header: t.feed.colLikes,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#475467] dark:text-[#94A3B8]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.shares, {
        id: 'shares',
        header: t.feed.colShares,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#475467] dark:text-[#94A3B8]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor('publishedAt', {
        header: t.feed.colPublished,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-[#667085] dark:text-[#94A3B8] whitespace-nowrap">
            {formatDateShort(info.getValue())}
          </span>
        ),
      }),
    ],
    [data.media, data.posts, lang, t]
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const handleSimulateSync = () => {
    const xhsAcc = data.accounts.find((a) => a.platform === 'xiaohongshu');
    const biliAcc = data.accounts.find((a) => a.platform === 'bilibili');
    importSyncedPosts([
      {
        // Dedupe test: updates existing XHS post views!
        socialAccountId: xhsAcc?.id ?? 'acc_xhs',
        platform: 'xiaohongshu',
        externalKey: 'id:xhs_675a10f9',
        externalId: '675a10f9',
        externalUrl: 'https://www.xiaohongshu.com/explore/675a10f9',
        title: '年末内容复盘：删掉3个多余工具后的变化',
        excerpt: '把日历、选题库和跨平台文案包收束到一个界面之后，每周少开十几个标签页。',
        thumbnailUrl: VERTICAL_MEDIA_ASSET,
        mediaType: 'image',
        platformStatus: 'published',
        metrics: { views: 21840, likes: 1512, comments: 96, shares: 389 },
        source: 'extension_page_sync',
        linkedVariantId: null,
        publishedAt: '2026-12-17T11:20:00.000Z',
      },
      {
        // New record imported from single-page read-only Bilibili manager
        socialAccountId: biliAcc?.id ?? 'acc_bili',
        platform: 'bilibili',
        externalKey: 'id:BV1PostRouterDemo',
        externalId: 'BV1PostRouterDemo',
        externalUrl: 'https://www.bilibili.com/video/BV1PostRouterDemo',
        title: '8分钟讲清楚海内外多平台人工审核发布工作流',
        excerpt: '不需要无头浏览器也不托管Cookie，用扩展草稿预填配合合规清单。',
        thumbnailUrl: SHANGHAI_MEDIA_ASSET,
        mediaType: 'video',
        platformStatus: 'published',
        metrics: { views: 7420, likes: 620, comments: 58, shares: 144 },
        source: 'extension_page_sync',
        linkedVariantId: null,
        publishedAt: '2026-12-18T14:00:00.000Z',
      },
    ]);
    setSyncModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.feed.title}
        description={t.feed.desc}
        actions={
          <Button variant="primary" size="sm" onClick={() => setSyncModalOpen(true)}>
            <RefreshCw className="h-3.5 w-3.5" />
            {t.feed.syncDemo}
          </Button>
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
            <strong
              className={cn(
                'font-medium text-[#344054] dark:text-[#E2E8F0]',
                timeframe === 'custom' && 'font-mono tabular-nums'
              )}
            >
              {activeTimeframeLabel}
            </strong>
            {timeframe === 'month' ? ` (${currentYearMonth})` : ''}
            {' · '}
            <span className="font-mono tabular-nums">{filtered.length}</span>
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | Platform)}
            className="py-1.5 text-xs"
          >
            <option value="all">{t.feed.allPlatforms}</option>
            {PLATFORM_VALUES.map((p) => (
              <option key={p} value={p}>
                {lang === 'zh' ? PLATFORM_SPECS[p].nativeName : PLATFORM_SPECS[p].name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | ExternalPostSource)}
            className="py-1.5 text-xs"
          >
            <option value="all">{t.feed.allSources}</option>
            <option value="extension_page_sync">{lang === 'zh' ? '扩展单页同步' : 'Extension Page Sync'}</option>
            <option value="extension_publish_capture">{lang === 'zh' ? '扩展发布捕获' : 'Extension Capture'}</option>
            <option value="manual">{lang === 'zh' ? '人工确认发布' : 'Manual Confirmation'}</option>
            <option value="official_api">{lang === 'zh' ? '官方 API（二期）' : 'Official API (Future)'}</option>
          </Select>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.feed.searchPlaceholder}
            className="pl-9 py-1.5 text-xs"
          />
        </div>
      </div>

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr
                  key={hg.id}
                  className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]"
                >
                  {hg.headers.map((header) => {
                    const isNum = ['views', 'likes', 'shares'].includes(header.id);
                    return (
                      <th
                        key={header.id}
                        className={`px-4 py-3 whitespace-nowrap ${isNum ? 'text-right' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={`inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer dark:hover:text-[#F8FAFC] ${isNum ? 'justify-end' : ''}`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-3 w-3 opacity-60" />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]"
                  >
                    {t.overview.emptySynced}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Surface>

      <Modal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title={t.feed.syncModalTitle}
        description={t.feed.syncModalDesc}
      >
        <div className="space-y-4 text-sm text-[#475467] dark:text-[#CBD5E1]">
          <p>{t.feed.syncModalBody}</p>
          <ul className="space-y-2 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3 text-xs dark:border-[#334155] dark:bg-[#0F172A]">
            <li>
              <strong className="text-[#101828] dark:text-[#F8FAFC]">
                {lang === 'zh' ? '小红书' : 'Xiaohongshu'}
              </strong>{' '}
              (<code>id:xhs_675a10f9</code>) —{' '}
              {lang === 'zh'
                ? '通过 upsert 更新已有条目数据（不产生重复记录）。'
                : 'updates existing row metrics via upsert (no duplicate created).'}
            </li>
            <li>
              <strong className="text-[#101828] dark:text-[#F8FAFC]">
                {lang === 'zh' ? 'B站' : 'Bilibili'}
              </strong>{' '}
              (<code>id:BV1PostRouterDemo</code>) —{' '}
              {lang === 'zh'
                ? '插入 1 条新发现的视频内容。'
                : 'inserts 1 newly discovered video post.'}
            </li>
          </ul>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSyncModalOpen(false)}>{t.common.cancel}</Button>
            <Button variant="primary" onClick={handleSimulateSync}>{t.feed.runImport}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
