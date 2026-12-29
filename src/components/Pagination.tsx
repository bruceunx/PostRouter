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
          ? 'border-t border-[#E6E4E0] bg-[#FAF9F7]/60 dark:border-[#27272A] dark:bg-[#121215]/40'
          : 'rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#161619]',
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
        {summaryOverride ? (
          <span className="tabular-nums">{summaryOverride}</span>
        ) : (
          <span>
            {t.pagination.showing}{' '}
            <strong className="font-mono font-medium text-[#18181B] tabular-nums dark:text-[#F4F4F5]">
              {start}–{end}
            </strong>{' '}
            {t.pagination.of}{' '}
            <strong className="font-mono font-medium text-[#18181B] tabular-nums dark:text-[#F4F4F5]">
              {totalItems}
            </strong>{' '}
            {t.pagination.items}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-xs text-[#71717A] whitespace-nowrap dark:text-[#A1A1AA]">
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
              className="inline-flex h-8 min-w-[32px] items-center justify-center gap-1 rounded-md border border-[#D8D5CF] bg-white px-2 text-xs font-medium text-[#3F3F46] whitespace-nowrap shrink-0 transition-colors hover:bg-[#FAF9F7] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]"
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
                        ? 'bg-[#C94B26] text-white dark:bg-[#D95833]'
                        : 'text-[#52525B] hover:bg-[#F0EEEA] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#FAFAFA]'
                    )}
                  >
                    {entry}
                  </button>
                ) : (
                  <span
                    key={entry}
                    aria-hidden="true"
                    className="inline-flex h-8 w-6 items-center justify-center text-xs text-[#A1A1AA] dark:text-[#71717A]"
                  >
                    …
                  </span>
                )
              )}
            </div>

            <span className="inline-flex items-center px-1.5 font-mono text-xs tabular-nums text-[#52525B] md:hidden dark:text-[#D4D4D8]">
              {safePage}/{totalPages}
            </span>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
              aria-label={t.pagination.next}
              className="inline-flex h-8 min-w-[32px] items-center justify-center gap-1 rounded-md border border-[#D8D5CF] bg-white px-2 text-xs font-medium text-[#3F3F46] whitespace-nowrap shrink-0 transition-colors hover:bg-[#FAF9F7] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]"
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
