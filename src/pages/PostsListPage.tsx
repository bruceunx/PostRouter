import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Download, Plus, Search } from 'lucide-react';
import {
  getEffectiveVariantSchedule,
  PLATFORM_SPECS,
  type MasterPost,
  VARIANT_STATUS_LABEL,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, exportRowsToCsv, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, EmptyState, Input, LoadingSkeleton, PageHeader, Surface } from '@/src/components/ui';
import { Pagination, usePagination } from '@/src/components/Pagination';

const col = createColumnHelper<MasterPost>();

function isVariantLive(v: MasterPost['variants'][number]): boolean {
  return v.status === 'published' || Boolean(v.publishedUrl?.trim());
}

function isPostFullyPublished(post: MasterPost): boolean {
  if (post.status === 'archived') return false;
  return post.variants.length > 0 && post.variants.every(isVariantLive);
}

function getDerivedPostStatus(
  post: MasterPost,
  t: ReturnType<typeof useI18n>['t'],
  lang: ReturnType<typeof useI18n>['lang']
): { label: string; className: string } {
  if (post.status === 'archived') {
    return { label: t.common.archived, className: 'text-[#71717A] dark:text-[#71717A]' };
  }
  const variants = post.variants;
  const published = variants.filter(isVariantLive).length;
  if (isPostFullyPublished(post)) {
    return { label: t.variantStatus.published, className: 'text-[#15803D] dark:text-[#4ADE80]' };
  }
  if (published > 0) {
    return {
      label: `${published}/${variants.length} ${t.posts.live}`,
      className: 'text-[#C94B26] dark:text-[#F07C56]',
    };
  }
  if (variants.some((v) => ['ready', 'reminded', 'opened', 'filled'].includes(v.status))) {
    return { label: t.common.active, className: 'text-[#C94B26] dark:text-[#F07C56]' };
  }
  if (variants.some((v) => Boolean(getEffectiveVariantSchedule(v, post)))) {
    return {
      label: lang === 'zh' ? '已排期' : 'Scheduled',
      className: 'text-[#B45309] dark:text-[#FBBF24]',
    };
  }
  return { label: t.common.draft, className: 'text-[#52525B] dark:text-[#A1A1AA]' };
}

export function PostsListPage() {
  const { data, isLoading, notify } = useWorkspace();
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [archiveView, setArchiveView] = useState<'active' | 'published' | 'archived'>('active');
  const [regionFilter, setRegionFilter] = useState<'all' | 'global' | 'china'>('all');
  const [aiOnly, setAiOnly] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'updatedAt', desc: true }]);

  const baseFilteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.posts.filter((p) => {
      if (aiOnly && !p.aiGenerated) return false;
      if (regionFilter !== 'all') {
        const hasRegion = p.variants.some((v) => PLATFORM_SPECS[v.platform].region === regionFilter);
        if (!hasRegion) return false;
      }
      if (q) {
        const hay = `${p.title} ${p.campaign} ${p.body} ${p.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [aiOnly, data.posts, regionFilter, search]);

  const tabCounts = useMemo(() => {
    let active = 0;
    let published = 0;
    let archived = 0;
    for (const p of baseFilteredPosts) {
      if (p.status === 'archived') archived += 1;
      else if (isPostFullyPublished(p)) published += 1;
      else active += 1;
    }
    return { active, published, archived };
  }, [baseFilteredPosts]);

  const filteredPosts = useMemo(() => {
    return baseFilteredPosts.filter((p) => {
      if (archiveView === 'archived') return p.status === 'archived';
      if (archiveView === 'published') return isPostFullyPublished(p);
      return p.status !== 'archived' && !isPostFullyPublished(p);
    });
  }, [archiveView, baseFilteredPosts]);

  const pagination = usePagination(filteredPosts.length, {
    defaultPageSize: 20,
    resetKey: `${archiveView}|${regionFilter}|${aiOnly}|${search}|${JSON.stringify(sorting)}`,
  });

  const columns = useMemo(
    () => [
      col.accessor('title', {
        header: t.posts.colPost,
        cell: (info) => {
          const post = info.row.original;
          return (
            <div className="min-w-[240px]">
              <Link
                to="/posts/$postId"
                params={{ postId: post.id }}
                className="font-medium text-[#18181B] hover:text-[#C94B26] dark:text-[#F4F4F5] dark:hover:text-[#F07C56]"
              >
                {post.title}
              </Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                <span>{post.campaign || 'General'}</span>
                {post.aiGenerated && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#B45309] dark:text-[#FBBF24]">{t.posts.aiAssisted}</span>
                  </>
                )}
              </div>
            </div>
          );
        },
      }),
      col.accessor((row) => getDerivedPostStatus(row, t, lang).label, {
        id: 'status',
        header: t.posts.colStatus,
        cell: (info) => {
          const derived = getDerivedPostStatus(info.row.original, t, lang);
          return <span className={cn('text-xs font-medium whitespace-nowrap', derived.className)}>{derived.label}</span>;
        },
      }),
      col.display({
        id: 'platforms',
        header: t.posts.colVariants,
        cell: (info) => {
          const variants = info.row.original.variants;
          if (variants.length === 0) return <span className="text-xs text-[#71717A]">{t.common.none}</span>;
          return (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#52525B] dark:text-[#D4D4D8]">
              {variants.map((v, i) => (
                <span key={v.id} className="whitespace-nowrap">
                  {PLATFORM_SPECS[v.platform].shortName}
                  {i < variants.length - 1 && (
                    <span className="ml-2 text-[#D8D5CF] dark:text-[#3F3F46]" aria-hidden="true">
                      /
                    </span>
                  )}
                </span>
              ))}
            </div>
          );
        },
      }),
      col.display({
        id: 'progress',
        header: t.posts.colProgress,
        cell: (info) => {
          const variants = info.row.original.variants;
          const published = variants.filter(isVariantLive).length;
          const pendingAi = variants.filter(
            (v) => v.aiDisclosureRequired && !v.aiDisclosureConfirmed
          ).length;
          return (
            <div className="text-xs font-mono tabular-nums text-[#3F3F46] dark:text-[#D4D4D8] whitespace-nowrap">
              {published}/{variants.length} {t.posts.live}
              {pendingAi > 0 && (
                <span className="ml-2 font-sans text-[#B45309] dark:text-[#FBBF24]">
                  {pendingAi} {t.posts.aiCheck}
                </span>
              )}
            </div>
          );
        },
      }),
      col.accessor('scheduledAt', {
        header: t.posts.colScheduled,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap">
            {formatDateTimeInTz(info.getValue(), data.timezone)}
          </span>
        ),
      }),
      col.accessor('updatedAt', {
        header: t.posts.colUpdated,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-[#71717A] dark:text-[#71717A] whitespace-nowrap">
            {formatDateTimeInTz(info.getValue(), data.timezone)}
          </span>
        ),
      }),
    ],
    [data.timezone, lang, t]
  );

  const table = useReactTable({
    data: filteredPosts,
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

  const handleExportCsv = () => {
    exportRowsToCsv(
      'postrouter-posts.csv',
      ['Title', 'Topic', 'Status', 'AI Generated', 'Variants', 'Statuses', 'Scheduled UTC'],
      filteredPosts.map((p) => [
        p.title,
        p.campaign,
        getDerivedPostStatus(p, t, lang).label,
        p.aiGenerated ? 'Yes' : 'No',
        p.variants.map((v) => PLATFORM_SPECS[v.platform].name).join('; '),
        p.variants.map((v) => `${PLATFORM_SPECS[v.platform].shortName}:${VARIANT_STATUS_LABEL[v.status]}`).join('; '),
        p.scheduledAt ?? '',
      ])
    );
    notify('Exported posts CSV', 'success');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.posts.title}
        description={t.posts.desc}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              {t.posts.exportCsv}
            </Button>
            <Link to="/posts/new">
              <Button variant="primary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.posts.newPost}
              </Button>
            </Link>
          </>
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
            {(['active', 'published', 'archived'] as const).map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setArchiveView(view)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  archiveView === view
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                <span>
                  {view === 'published' ? t.variantStatus.published : t.common[view]}
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-60">
                  {tabCounts[view]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 dark:bg-[#27272A]">
            {(['all', 'global', 'china'] as const).map((rg) => (
              <button
                key={rg}
                type="button"
                onClick={() => setRegionFilter(rg)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  regionFilter === rg
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                {rg === 'all' ? t.common.allRegions : t.common[rg]}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-[#E6E4E0] bg-white px-3 py-1.5 text-xs font-medium text-[#3F3F46] cursor-pointer dark:border-[#3F3F46] dark:bg-[#161619] dark:text-[#D4D4D8]">
            <input
              type="checkbox"
              checked={aiOnly}
              onChange={(e) => setAiOnly(e.target.checked)}
              className="rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26]"
            />
            {t.posts.aiOnly}
          </label>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.posts.searchPlaceholder}
            className="pl-9 py-1.5 text-xs"
            aria-label={t.posts.searchPlaceholder}
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton variant="table" count={6} />
      ) : filteredPosts.length === 0 ? (
        <EmptyState
          title={t.posts.emptyTitle}
          description={t.posts.emptyDesc}
          action={
            <Link to="/posts/new">
              <Button variant="primary" size="sm">{t.posts.createMaster}</Button>
            </Link>
          }
        />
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
                      const canSort = header.column.getCanSort();
                      return (
                        <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                          {canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 hover:text-[#18181B] cursor-pointer dark:hover:text-[#FAFAFA]"
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              <ArrowUpDown className="h-3 w-3 opacity-60" />
                            </button>
                          ) : (
                            flexRender(header.column.columnDef.header, header.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate({ to: '/posts/$postId', params: { postId: row.original.id } })}
                    className="cursor-pointer transition-colors hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            variant="embedded"
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={filteredPosts.length}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </Surface>
      )}
    </div>
  );
}
