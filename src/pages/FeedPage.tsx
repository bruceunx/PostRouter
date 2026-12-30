import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Calendar, ExternalLink, RefreshCw, Search, Trash2 } from 'lucide-react';
import {
  type ExternalPostSource,
  getPlatformSyncUrl,
  type Platform,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type SyncedExternalPost,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import {
  getDefaultCustomRange,
  getYearMonthInTz,
  isInTimeframe,
  type TimeframeValue,
} from '@/src/lib/timeframe';
import { resolveSyncedPostThumbnail, useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatDateShort, formatNumber } from '@/src/lib/utils';
import { Button, Input, LoadingSkeleton, Modal, PageHeader, SafeImage, Select, Surface } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { DateRangePicker, type DateRangeValue } from '@/src/components/DateRangePicker';
import { Pagination, usePagination } from '@/src/components/Pagination';
import { resolveSyncedPostAccount, SyncedPostPreviewModal } from '@/src/components/SyncedPostPreviewModal';

const col = createColumnHelper<SyncedExternalPost>();

export function FeedPage() {
  const { lang, t } = useI18n();
  const { data, isLoading, extVersion, requestExtensionSyncPull, deleteSyncedPost, deleteSyncedPosts } = useWorkspace();
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | ExternalPostSource>('all');
  const [timeframe, setTimeframe] = useState<TimeframeValue>('all');
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'publishedAt', desc: true }]);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [previewPost, setPreviewPost] = useState<SyncedExternalPost | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [clearModalMode, setClearModalMode] = useState<'selected' | 'clear' | null>(null);
  const [clearScope, setClearScope] = useState<'filtered' | 'all'>('filtered');
  const [onlyPageSync, setOnlyPageSync] = useState(false);
  const [pendingDeletePost, setPendingDeletePost] = useState<SyncedExternalPost | null>(null);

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
      if (accountFilter !== 'all' && p.socialAccountId !== accountFilter) return false;
      if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
      if (
        !isInTimeframe(
          p.publishedAt || null,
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
      if (q) {
        const { label, handle } = resolveSyncedPostAccount(p, data.accounts);
        if (!`${p.title} ${p.excerpt} ${p.externalKey} ${label} ${handle}`.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [
    accountFilter,
    currentYearMonth,
    customRange,
    data.accounts,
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

  const filteredIdSet = useMemo(() => new Set(filtered.map((p) => p.id)), [filtered]);
  const selectedInView = useMemo(
    () => Array.from(selectedIds).filter((id) => filteredIdSet.has(id)),
    [filteredIdSet, selectedIds]
  );
  const selectedInViewSet = useMemo(() => new Set(selectedInView), [selectedInView]);

  const pagination = usePagination(filtered.length, {
    defaultPageSize: 20,
    resetKey: `${platformFilter}|${accountFilter}|${sourceFilter}|${timeframe}|${customRange.start}|${customRange.end}|${search}|${JSON.stringify(sorting)}`,
  });

  const isFilteredNarrowed = filtered.length < data.syncedPosts.length;
  const clearCandidateIds = useMemo(() => {
    if (clearModalMode === 'selected') {
      return selectedInView;
    }
    const base = clearScope === 'filtered' && isFilteredNarrowed ? filtered : data.syncedPosts;
    return base
      .filter((p) => !onlyPageSync || p.source === 'extension_page_sync')
      .map((p) => p.id);
  }, [clearModalMode, clearScope, data.syncedPosts, filtered, isFilteredNarrowed, onlyPageSync, selectedInView]);

  const activeTimeframeLabel =
    timeframe === 'custom'
      ? `${customRange.start} – ${customRange.end}`
      : timeframeOptions.find((o) => o.value === timeframe)?.label ?? t.overview.filterAll;

  const columns = useMemo(
    () => [
      col.display({
        id: 'select',
        header: ({ table: tbl }) => {
          const pageRows = tbl.getRowModel().rows;
          const allPageSelected =
            pageRows.length > 0 && pageRows.every((r) => selectedInViewSet.has(r.original.id));
          return (
            <input
              type="checkbox"
              aria-label={lang === 'zh' ? '全选当前页' : 'Select all on current page'}
              checked={allPageSelected}
              onChange={(e) => {
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  if (e.target.checked) {
                    for (const r of pageRows) next.add(r.original.id);
                  } else {
                    for (const r of pageRows) next.delete(r.original.id);
                  }
                  return next;
                });
              }}
              className="h-3.5 w-3.5 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26] cursor-pointer dark:border-[#475569] dark:bg-[#121215]"
            />
          );
        },
        cell: (info) => {
          const id = info.row.original.id;
          const checked = selectedInViewSet.has(id);
          return (
            <input
              type="checkbox"
              aria-label={lang === 'zh' ? '选择此条' : 'Select post'}
              checked={checked}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  if (e.target.checked) next.add(id);
                  else next.delete(id);
                  return next;
                });
              }}
              className="h-3.5 w-3.5 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26] cursor-pointer dark:border-[#475569] dark:bg-[#121215]"
            />
          );
        },
      }),
      col.accessor('title', {
        header: t.feed.colPost,
        cell: (info) => {
          const item = info.row.original;
          const { label, handle } = resolveSyncedPostAccount(item, data.accounts);
          return (
            <div className="flex min-w-[260px] items-center gap-3">
              <SafeImage
                src={resolveSyncedPostThumbnail(item, data.posts, data.media)}
                alt={item.title}
                className="h-10 w-14 shrink-0 rounded border border-[#E6E4E0] dark:border-[#3F3F46]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {item.title}
                  </span>
                  {item.externalUrl && (
                    <a
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-[#71717A] hover:text-[#C94B26] shrink-0"
                      aria-label="Open live post"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="truncate text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {lang === 'zh' ? PLATFORM_SPECS[item.platform].nativeName : PLATFORM_SPECS[item.platform].name}
                  {label && (
                    <>
                      {' · '}
                      <span className="text-[#3F3F46] dark:text-[#D4D4D8]">{label}</span>
                    </>
                  )}
                  {handle && !label.includes(handle) && (
                    <span className="ml-1 font-mono text-[12px] opacity-80">{handle}</span>
                  )}
                  {' · '}
                  {item.platformStatus.replace(/_/g, ' ')}
                </div>
              </div>
            </div>
          );
        },
      }),
      col.accessor('source', {
        header: t.feed.colSource,
        cell: (info) => (
          <span className="text-xs text-[#52525B] dark:text-[#D4D4D8] whitespace-nowrap">
            {info.getValue().replace(/_/g, ' ')}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.views, {
        id: 'views',
        header: t.feed.colViews,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#18181B] dark:text-[#E4E4E7]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.likes, {
        id: 'likes',
        header: t.feed.colLikes,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor((row) => row.metrics.shares, {
        id: 'shares',
        header: t.feed.colShares,
        cell: (info) => (
          <span className="block text-right font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
            {formatNumber(info.getValue())}
          </span>
        ),
      }),
      col.accessor('publishedAt', {
        header: t.feed.colPublished,
        sortingFn: (rowA, rowB) => {
          const ta = Date.parse(rowA.original.publishedAt || rowA.original.syncedAt || '') || 0;
          const tb = Date.parse(rowB.original.publishedAt || rowB.original.syncedAt || '') || 0;
          return ta - tb;
        },
        cell: (info) => {
          const val = info.getValue();
          const valid = Boolean(val && Number.isFinite(Date.parse(val)));
          return (
            <span
              className="font-mono text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap"
              title={
                valid
                  ? undefined
                  : lang === 'zh'
                    ? '平台页面未提供发布时间'
                    : 'Published date not provided by platform'
              }
            >
              {valid ? formatDateShort(val) : '—'}
            </span>
          );
        },
      }),
      col.display({
        id: 'actions',
        header: () => <span className="sr-only">{lang === 'zh' ? '操作' : 'Actions'}</span>,
        cell: (info) => (
          <button
            type="button"
            title={lang === 'zh' ? '移除此条目' : 'Remove item'}
            aria-label={lang === 'zh' ? '移除此条目' : 'Remove item'}
            onClick={(e) => {
              e.stopPropagation();
              setPendingDeletePost(info.row.original);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#71717A] transition-colors hover:bg-[#FEF3F2] hover:text-[#B42318] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#7F1D1D]/30 dark:hover:text-[#FCA5A5]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ),
      }),
    ],
    [data.accounts, data.media, data.posts, lang, selectedInViewSet, t]
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: {
      sorting,
      pagination: {
        pageIndex: pagination.page - 1,
        pageSize: pagination.pageSize,
      },
    },
    autoResetPageIndex: false,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const syncDestinations = useMemo(() => {
    const entries: Array<{ key: string; platform: Platform; label: string; url: string }> = [];
    for (const platform of PLATFORM_VALUES) {
      const platformName = lang === 'zh' ? PLATFORM_SPECS[platform].nativeName : PLATFORM_SPECS[platform].shortName;
      const accounts = data.accounts.filter((a) => a.platform === platform);
      if (accounts.length <= 1) {
        const acc = accounts[0];
        entries.push({
          key: platform,
          platform,
          label: platformName,
          url: getPlatformSyncUrl(platform, acc?.handle, acc?.creatorUrl),
        });
      } else {
        for (const acc of accounts) {
          entries.push({
            key: acc.id,
            platform,
            label: `${platformName} · ${acc.displayName}`,
            url: getPlatformSyncUrl(platform, acc.handle, acc.creatorUrl),
          });
        }
      }
    }
    return entries;
  }, [data.accounts, lang]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.feed.title}
        description={t.feed.desc}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.syncedPosts.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setClearScope(isFilteredNarrowed ? 'filtered' : 'all');
                  setOnlyPageSync(false);
                  setClearModalMode('clear');
                }}
                className="text-[#B42318] hover:border-[#FDA29B] hover:bg-[#FEF3F2] hover:text-[#912018] dark:text-[#FCA5A5] dark:hover:border-[#7F1D1D] dark:hover:bg-[#7F1D1D]/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {lang === 'zh' ? '清理列表' : 'Clear Feed'}
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => setSyncModalOpen(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              {lang === 'zh' ? '通过扩展同步' : 'Sync via Extension'}
            </Button>
          </div>
        }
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
            <strong
              className={cn(
                'font-medium text-[#3F3F46] dark:text-[#E4E4E7]',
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

      {/* Direct Platform Sync Pages */}
      <Surface className="px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
            {lang === 'zh'
              ? '平台内容同步页（打开后点击浏览器右上角 PostRouter 扩展即可同步）'
              : 'Platform Sync Pages (open a page, then click the PostRouter extension to sync)'}
          </span>
          {extVersion && (
            <span className="font-mono text-[12px] font-medium text-[#15803D] dark:text-[#4ADE80]">
              v{extVersion}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {syncDestinations.map(({ key, label, url }) => (
            <a
              key={key}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-[#E6E4E0] bg-[#FAF9F7] px-2.5 py-1 text-xs font-medium text-[#3F3F46] transition-colors hover:border-[#C94B26] hover:text-[#C94B26] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8] dark:hover:border-[#F07C56] dark:hover:text-[#F07C56]"
            >
              <span>{label}</span>
              <ExternalLink className="h-3 w-3 opacity-65" />
            </a>
          ))}
        </div>
      </Surface>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value as 'all' | Platform);
              setAccountFilter('all');
            }}
            className="py-1.5 text-xs"
          >
            <option value="all">{t.feed.allPlatforms}</option>
            {PLATFORM_VALUES.map((p) => (
              <option key={p} value={p}>
                {lang === 'zh' ? PLATFORM_SPECS[p].nativeName : PLATFORM_SPECS[p].name}
              </option>
            ))}
          </Select>

          {data.accounts.length > 0 && (
            <Select
              aria-label="Filter by account"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="py-1.5 text-xs"
            >
              <option value="all">{lang === 'zh' ? '所有账号' : 'All accounts'}</option>
              {data.accounts
                .filter((a) => platformFilter === 'all' || a.platform === platformFilter)
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {PLATFORM_SPECS[acc.platform].shortName} · {acc.displayName} ({acc.handle})
                  </option>
                ))}
            </Select>
          )}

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
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.feed.searchPlaceholder}
            className="pl-9 py-1.5 text-xs"
          />
        </div>
      </div>

      {selectedInView.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F4C8B8] bg-[#FDF1EC] px-3.5 py-2 text-xs dark:border-[#431A0F] dark:bg-[#172554]/40">
          <span className="font-medium text-[#431A0F] dark:text-[#DBEAFE]">
            {lang === 'zh'
              ? `已选中 ${selectedInView.length} 条记录`
              : `${selectedInView.length} post${selectedInView.length === 1 ? '' : 's'} selected`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds(new Set())}
              className="h-7 px-2 text-xs"
            >
              {lang === 'zh' ? '取消选择' : 'Clear selection'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setOnlyPageSync(false);
                setClearModalMode('selected');
              }}
              className="h-7 px-2.5 text-xs text-[#B42318] border-[#FDA29B] hover:bg-[#FEF3F2] dark:border-[#7F1D1D] dark:text-[#FCA5A5] dark:hover:bg-[#7F1D1D]/30"
            >
              <Trash2 className="h-3 w-3" />
              {lang === 'zh' ? '删除所选' : 'Remove Selected'}
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <LoadingSkeleton variant="table" count={6} />
      ) : (
      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr
                  key={hg.id}
                  className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]"
                >
                  {hg.headers.map((header) => {
                    const isNum = ['views', 'likes', 'shares'].includes(header.id);
                    const isControlCol = header.id === 'select' || header.id === 'actions';
                    return (
                      <th
                        key={header.id}
                        className={`px-4 py-3 whitespace-nowrap ${isNum ? 'text-right' : ''} ${header.id === 'select' ? 'w-10 pr-2' : ''} ${header.id === 'actions' ? 'w-12 text-right' : ''}`}
                      >
                        {isControlCol ? (
                          flexRender(header.column.columnDef.header, header.getContext())
                        ) : (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className={`inline-flex items-center gap-1 hover:text-[#18181B] cursor-pointer dark:hover:text-[#FAFAFA] ${isNum ? 'justify-end' : ''}`}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <ArrowUpDown className="h-3 w-3 opacity-60" />
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-sm text-[#71717A] dark:text-[#A1A1AA]"
                  >
                    {t.overview.emptySynced}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setPreviewPost(row.original)}
                    className="cursor-pointer hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40"
                  >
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
        <Pagination
          variant="embedded"
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={filtered.length}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </Surface>
      )}

      <Modal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title={lang === 'zh' ? '通过浏览器扩展同步已发布内容' : 'Sync Published Posts via Extension'}
        description={
          lang === 'zh'
            ? '在您已登录的平台创作者后台或主页单页只读采集，不托管 Cookie、不调用付费 API。'
            : 'Read-only single-page sync inside your active browser session — zero stored cookies or API fees.'
        }
      >
        <div className="space-y-4 text-sm text-[#52525B] dark:text-[#D4D4D8]">
          <div className="flex items-center justify-between rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-xs dark:border-[#3F3F46] dark:bg-[#121215]">
            <span className="font-medium text-[#18181B] dark:text-[#FAFAFA]">
              {lang === 'zh' ? '扩展状态' : 'Extension Status'}
            </span>
            <span
              className={cn(
                'font-mono font-medium',
                extVersion ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#B45309] dark:text-[#FBBF24]'
              )}
            >
              {extVersion
                ? `PostRouter v${extVersion}`
                : lang === 'zh'
                  ? '未检测到扩展'
                  : 'Not detected'}
            </span>
          </div>

          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
            <li>
              {lang === 'zh'
                ? '打开下方任意平台的主页或创作者内容管理页（确保已登录）。'
                : 'Open a platform profile or creator content page below (signed in).'}
            </li>
            <li>
              {lang === 'zh'
                ? '点击浏览器右上角 PostRouter 扩展图标，点击 “Sync Current Page to PostRouter”。'
                : 'Click the PostRouter extension icon and press "Sync Current Page to PostRouter".'}
            </li>
            <li>
              {lang === 'zh'
                ? '数据会自动推送到当前页面并按链接去重，更新浏览、点赞、评论与转发数。'
                : 'Posts sync directly here, deduplicating by URL and updating views/likes/comments/shares.'}
            </li>
          </ol>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {syncDestinations.map(({ key, label, url }) => (
              <a
                key={key}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-lg border border-[#E6E4E0] bg-white px-2.5 py-2 text-xs font-medium text-[#18181B] hover:border-[#C94B26] hover:text-[#C94B26] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:border-[#F07C56]"
              >
                <span className="truncate">{label}</span>
                <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
              </a>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button variant="secondary" onClick={() => setSyncModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                requestExtensionSyncPull();
                setSyncModalOpen(false);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {lang === 'zh' ? '立即拉取已同步队列' : 'Pull Queued Posts'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={clearModalMode !== null}
        onClose={() => setClearModalMode(null)}
        title={
          clearModalMode === 'selected'
            ? lang === 'zh'
              ? '确认删除所选同步记录？'
              : 'Remove selected synced posts?'
            : lang === 'zh'
              ? '清理已发布汇总列表'
              : 'Clear All Published Feed'
        }
        description={
          clearModalMode === 'selected'
            ? lang === 'zh'
              ? '这只会移除 PostRouter 汇总列表中的本地记录，不会影响各社交平台上的原帖。'
              : 'This removes the selected records from PostRouter only — live posts on social platforms are untouched.'
            : lang === 'zh'
              ? '移除后可随时重新打开平台主页并用浏览器扩展重新同步；原平台上的已发布内容不受影响。'
              : 'Cleared items are removed from PostRouter only (live social posts remain intact) and can be re-synced anytime.'
        }
      >
        <div className="space-y-4 text-sm text-[#52525B] dark:text-[#D4D4D8]">
          {clearModalMode === 'clear' && isFilteredNarrowed && (
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#121215]">
                <span className="flex items-center gap-2 font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  <input
                    type="radio"
                    name="clearScope"
                    checked={clearScope === 'filtered'}
                    onChange={() => setClearScope('filtered')}
                  />
                  {lang === 'zh' ? '仅清理当前筛选结果' : 'Clear currently filtered view only'}
                </span>
                <span className="font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {filtered.length}
                </span>
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#121215]">
                <span className="flex items-center gap-2 font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  <input
                    type="radio"
                    name="clearScope"
                    checked={clearScope === 'all'}
                    onChange={() => setClearScope('all')}
                  />
                  {lang === 'zh' ? '清空全部已同步内容' : 'Clear all synced posts across every platform'}
                </span>
                <span className="font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {data.syncedPosts.length}
                </span>
              </label>
            </div>
          )}

          {clearModalMode === 'clear' && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#52525B] dark:text-[#D4D4D8]">
              <input
                type="checkbox"
                checked={onlyPageSync}
                onChange={(e) => setOnlyPageSync(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#D8D5CF]"
              />
              <span>
                {lang === 'zh'
                  ? '仅移除“扩展单页同步”条目（保留人工确认与发布捕获记录）'
                  : 'Only remove Extension Page Sync entries (keep Manual & Capture history)'}
              </span>
            </label>
          )}

          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#7F1D1D]/20 dark:text-[#FECACA]">
            {clearCandidateIds.length === 0
              ? lang === 'zh'
                ? '当前范围内没有可清理的条目。'
                : 'No posts match the selected clear option.'
              : lang === 'zh'
                ? `即将移除 ${clearCandidateIds.length} 条记录。`
                : `${clearCandidateIds.length} post${clearCandidateIds.length === 1 ? '' : 's'} will be removed.`}
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button variant="secondary" onClick={() => setClearModalMode(null)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={clearCandidateIds.length === 0}
              onClick={() => {
                deleteSyncedPosts(clearCandidateIds);
                setSelectedIds(new Set());
                setClearModalMode(null);
              }}
              className="bg-[#DC2626] hover:bg-[#B91C1C] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {lang === 'zh'
                ? `确认移除 (${clearCandidateIds.length})`
                : `Remove (${clearCandidateIds.length})`}
            </Button>
          </div>
        </div>
      </Modal>

      <SyncedPostPreviewModal
        post={previewPost ? data.syncedPosts.find((p) => p.id === previewPost.id) ?? previewPost : null}
        onClose={() => setPreviewPost(null)}
      />

      <ConfirmModal
        open={Boolean(pendingDeletePost)}
        onClose={() => setPendingDeletePost(null)}
        onConfirm={() => {
          if (pendingDeletePost) {
            const id = pendingDeletePost.id;
            deleteSyncedPost(id);
            setSelectedIds((prev) => {
              if (!prev.has(id)) return prev;
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }
          setPendingDeletePost(null);
        }}
        title={lang === 'zh' ? '确认移除这条同步记录？' : 'Remove synced post?'}
        description={
          pendingDeletePost
            ? lang === 'zh'
              ? `确定要从历史记录中移除“${pendingDeletePost.title || pendingDeletePost.externalUrl || '此条目'}”吗？`
              : `Remove "${pendingDeletePost.title || pendingDeletePost.externalUrl || 'this entry'}" from your synced history?`
            : ''
        }
        confirmLabel={lang === 'zh' ? '确认移除' : 'Remove'}
        cancelLabel={t.common.cancel}
      />
    </div>
  );
}
