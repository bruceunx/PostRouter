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
  PLATFORM_SPECS,
  type MasterPost,
  VARIANT_STATUS_LABEL,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, exportRowsToCsv, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, EmptyState, Input, PageHeader, Surface } from '@/src/components/ui';
import { Pagination, usePagination } from '@/src/components/Pagination';

const col = createColumnHelper<MasterPost>();

function getDerivedPostStatus(
  post: MasterPost,
  t: ReturnType<typeof useI18n>['t'],
  lang: ReturnType<typeof useI18n>['lang']
): { label: string; className: string } {
  if (post.status === 'archived') {
    return { label: t.common.archived, className: 'text-[#667085] dark:text-[#64748B]' };
  }
  const variants = post.variants;
  const published = variants.filter((v) => v.status === 'published').length;
  if (variants.length > 0 && published === variants.length) {
    return { label: t.variantStatus.published, className: 'text-[#15803D] dark:text-[#4ADE80]' };
  }
  if (published > 0) {
    return {
      label: `${published}/${variants.length} ${t.posts.live}`,
      className: 'text-[#1D4ED8] dark:text-[#60A5FA]',
    };
  }
  if (variants.some((v) => ['ready', 'reminded', 'opened', 'filled'].includes(v.status))) {
    return { label: t.common.active, className: 'text-[#1D4ED8] dark:text-[#60A5FA]' };
  }
  if (variants.some((v) => Boolean(v.scheduledAt))) {
    return {
      label: lang === 'zh' ? '已排期' : 'Scheduled',
      className: 'text-[#B45309] dark:text-[#FBBF24]',
    };
  }
  return { label: t.common.draft, className: 'text-[#475467] dark:text-[#94A3B8]' };
}

export function PostsListPage() {
  const { data, notify } = useWorkspace();
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [archiveView, setArchiveView] = useState<'active' | 'archived'>('active');
  const [regionFilter, setRegionFilter] = useState<'all' | 'global' | 'china'>('all');
  const [aiOnly, setAiOnly] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'updatedAt', desc: true }]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.posts.filter((p) => {
      const isArchived = p.status === 'archived';
      if (archiveView === 'archived' ? !isArchived : isArchived) return false;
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
  }, [aiOnly, archiveView, data.posts, regionFilter, search]);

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
                className="font-medium text-[#101828] hover:text-[#1D4ED8] dark:text-[#F1F5F9] dark:hover:text-[#60A5FA]"
              >
                {post.title}
              </Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#667085] dark:text-[#94A3B8]">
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
          if (variants.length === 0) return <span className="text-xs text-[#667085]">{t.common.none}</span>;
          return (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475467] dark:text-[#CBD5E1]">
              {variants.map((v, i) => (
                <span key={v.id} className="whitespace-nowrap">
                  {PLATFORM_SPECS[v.platform].shortName}
                  {i < variants.length - 1 && (
                    <span className="ml-2 text-[#D0D5DD] dark:text-[#334155]" aria-hidden="true">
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
          const published = variants.filter((v) => v.status === 'published').length;
          const pendingAi = variants.filter(
            (v) => v.aiDisclosureRequired && !v.aiDisclosureConfirmed
          ).length;
          return (
            <div className="text-xs font-mono tabular-nums text-[#344054] dark:text-[#CBD5E1] whitespace-nowrap">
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
          <span className="font-mono text-xs tabular-nums text-[#475467] dark:text-[#94A3B8] whitespace-nowrap">
            {formatDateTimeInTz(info.getValue(), data.timezone)}
          </span>
        ),
      }),
      col.accessor('updatedAt', {
        header: t.posts.colUpdated,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-[#667085] dark:text-[#64748B] whitespace-nowrap">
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
          <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
            {(['active', 'archived'] as const).map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setArchiveView(view)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  archiveView === view
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                )}
              >
                {t.common[view]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 dark:bg-[#1E293B]">
            {(['all', 'global', 'china'] as const).map((rg) => (
              <button
                key={rg}
                type="button"
                onClick={() => setRegionFilter(rg)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  regionFilter === rg
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                )}
              >
                {rg === 'all' ? t.common.allRegions : t.common[rg]}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] cursor-pointer dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1]">
            <input
              type="checkbox"
              checked={aiOnly}
              onChange={(e) => setAiOnly(e.target.checked)}
              className="rounded border-[#D0D5DD] text-[#1D4ED8] focus:ring-[#1D4ED8]"
            />
            {t.posts.aiOnly}
          </label>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.posts.searchPlaceholder}
            className="pl-9 py-1.5 text-xs"
            aria-label={t.posts.searchPlaceholder}
          />
        </div>
      </div>

      {filteredPosts.length === 0 ? (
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
                    className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]"
                  >
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                          {canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer dark:hover:text-[#F8FAFC]"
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
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate({ to: '/posts/$postId', params: { postId: row.original.id } })}
                    className="cursor-pointer transition-colors hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40"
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
