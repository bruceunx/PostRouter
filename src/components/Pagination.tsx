import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { Select } from '@/src/components/ui';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

export interface UsePaginationOptions {
  defaultPageSize?: number;
  resetKey?: string | number;
}

export interface PaginationState {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  setPage: (next: number) => void;
  setPageSize: (next: number) => void;
}

export function usePagination(
  totalItems: number,
  options: UsePaginationOptions = {}
): PaginationState {
  const { defaultPageSize = 20, resetKey } = options;
  const [rawPage, setRawPage] = useState(1);
  const [pageSize, setRawPageSize] = useState(defaultPageSize);
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setRawPage(1);
    }
  }, [resetKey]);

  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const page = Math.min(Math.max(1, rawPage), totalPages);
  const startIndex = (page - 1) * pageSize;
  const endIndex = Math.min(totalItems, startIndex + pageSize);

  const setPage = (next: number) => {
    setRawPage(Math.min(Math.max(1, Math.trunc(next)), totalPages));
  };

  const setPageSize = (next: number) => {
    const valid = Math.max(1, Math.trunc(next));
    setRawPageSize(valid);
    setRawPage(1);
  };

  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    setPage,
    setPageSize,
  };
}

function buildPageWindow(current: number, total: number): Array<number | 'ellipsis-left' | 'ellipsis-right'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) {
    pages.push('ellipsis-left');
  }
  for (let i = left; i <= right; i++) {
    pages.push(i);
  }
  if (right < total - 1) {
    pages.push('ellipsis-right');
  }
  pages.push(total);
  return pages;
}

export interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextPageSize: number) => void;
  pageSizeOptions?: readonly number[];
  variant?: 'embedded' | 'standalone';
  /** Optional total label override (e.g. for split board columns). */
  summaryOverride?: string;
  className?: string;
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  variant = 'embedded',
  summaryOverride,
  className,
}: PaginationProps) {
  const { lang, t } = useI18n();
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pageWindow = useMemo(() => buildPageWindow(safePage, totalPages), [safePage, totalPages]);

  if (totalItems === 0) return null;

  return (
    <nav
      aria-label={lang === 'zh' ? '分页导航' : 'Pagination'}
      className={cn(
        'flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        variant === 'embedded'
          ? 'border-t border-[#E4E7EC] bg-[#F9FAFB]/60 dark:border-[#1E293B] dark:bg-[#0F172A]/40'
          : 'rounded-xl border border-[#E4E7EC] bg-white dark:border-[#1E293B] dark:bg-[#111827]',
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#667085] dark:text-[#94A3B8]">
        {summaryOverride ? (
          <span className="tabular-nums">{summaryOverride}</span>
        ) : (
          <span>
            {t.pagination.showing}{' '}
            <strong className="font-mono font-medium text-[#101828] tabular-nums dark:text-[#F1F5F9]">
              {start}–{end}
            </strong>{' '}
            {t.pagination.of}{' '}
            <strong className="font-mono font-medium text-[#101828] tabular-nums dark:text-[#F1F5F9]">
              {totalItems}
            </strong>{' '}
            {t.pagination.items}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-xs text-[#667085] whitespace-nowrap dark:text-[#94A3B8]">
          <Select
            aria-label={lang === 'zh' ? '每页数量' : 'Items per page'}
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="min-h-[32px] py-1 pl-2.5 pr-7 text-xs font-mono tabular-nums"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={String(opt)}>
                {opt}
              </option>
            ))}
          </Select>
          <span>{t.pagination.perPage}</span>
        </label>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
              aria-label={t.pagination.previous}
              className="inline-flex h-8 min-w-[32px] items-center justify-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:bg-[#F9FAFB] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.pagination.previous}</span>
            </button>

            <div className="hidden items-center gap-1 md:flex">
              {pageWindow.map((entry) =>
                typeof entry === 'number' ? (
                  <button
                    key={entry}
                    type="button"
                    aria-current={entry === safePage ? 'page' : undefined}
                    onClick={() => onPageChange(entry)}
                    className={cn(
                      'inline-flex h-8 min-w-[32px] items-center justify-center rounded-md px-2 font-mono text-xs font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0',
                      entry === safePage
                        ? 'bg-[#1D4ED8] text-white dark:bg-[#2563EB]'
                        : 'text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F8FAFC]'
                    )}
                  >
                    {entry}
                  </button>
                ) : (
                  <span
                    key={entry}
                    aria-hidden="true"
                    className="inline-flex h-8 w-6 items-center justify-center text-xs text-[#98A2B3] dark:text-[#64748B]"
                  >
                    …
                  </span>
                )
              )}
            </div>

            <span className="inline-flex items-center px-1.5 font-mono text-xs tabular-nums text-[#475467] md:hidden dark:text-[#CBD5E1]">
              {safePage}/{totalPages}
            </span>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
              aria-label={t.pagination.next}
              className="inline-flex h-8 min-w-[32px] items-center justify-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:bg-[#F9FAFB] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
            >
              <span className="hidden sm:inline">{t.pagination.next}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
