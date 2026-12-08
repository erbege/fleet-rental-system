import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationBarProps {
  page: number;
  lastPage: number;
  perPage: number;
  total: number;
  from?: number | null;
  to?: number | null;
  onPageChange: (nextPage: number) => void;
  onPerPageChange?: (nextPerPage: number) => void;
  pageSizeOptions?: number[];
  unitLabel?: string;
}

export function useClientPagination<T>(items: T[], defaultPerPage = 10) {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(defaultPerPage);

  const total = items.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const currentPage = Math.min(Math.max(1, page), lastPage);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * perPage;
    return items.slice(start, start + perPage);
  }, [items, currentPage, perPage]);

  const from = total === 0 ? 0 : (currentPage - 1) * perPage + 1;
  const to = total === 0 ? 0 : Math.min(total, currentPage * perPage);

  return {
    paginatedItems,
    page: currentPage,
    perPage,
    lastPage,
    total,
    from,
    to,
    setPage,
    setPerPage: (next: number) => {
      setPerPage(next);
      setPage(1);
    },
  };
}

function buildPageNumbers(current: number, last: number): Array<number | 'ellipsis'> {
  if (last <= 7) {
    return Array.from({ length: last }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(last - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < last - 1) pages.push('ellipsis');
  pages.push(last);
  return pages;
}

export function PaginationBar({
  page,
  lastPage,
  perPage,
  total,
  from,
  to,
  onPageChange,
  onPerPageChange,
  pageSizeOptions = [10, 25, 50],
  unitLabel = 'data',
}: PaginationBarProps) {
  const safeFrom = from ?? (total === 0 ? 0 : (page - 1) * perPage + 1);
  const safeTo = to ?? (total === 0 ? 0 : Math.min(total, page * perPage));
  const pages = buildPageNumbers(page, Math.max(1, lastPage));

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-container bg-surface-container-low/50 px-4 py-2.5 text-xs text-on-surface-variant">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Menampilkan <span className="font-telemetry font-semibold text-on-surface">{safeFrom}</span>
          –
          <span className="font-telemetry font-semibold text-on-surface">{safeTo}</span> dari{' '}
          <span className="font-telemetry font-semibold text-on-surface">{total}</span> {unitLabel}
        </span>
        {onPerPageChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Baris:</span>
            <select
              value={perPage}
              onChange={(e) => onPerPageChange(Number(e.target.value))}
              className="h-7 rounded border border-outline-variant bg-surface-container-lowest px-1.5 font-telemetry text-xs text-on-surface"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {lastPage > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Halaman sebelumnya"
            className="inline-flex h-7 items-center gap-0.5 rounded border border-outline-variant bg-surface-container-lowest px-2 font-medium text-on-surface hover:bg-surface-container disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <span className="inline-flex h-8 items-center px-2 font-telemetry text-xs font-semibold text-on-surface sm:hidden">
            Hal {page} / {Math.max(1, lastPage)}
          </span>

          {pages.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`e-${idx}`} className="hidden px-1.5 text-outline sm:inline">
                ...
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                onClick={() => onPageChange(entry)}
                className={`hidden h-7 min-w-7 rounded border px-2 font-telemetry text-xs font-semibold sm:inline-flex sm:items-center sm:justify-center ${
                  entry === page
                    ? 'border-primary-slate bg-primary-slate text-white'
                    : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container'
                }`}
              >
                {entry}
              </button>
            )
          )}

          <button
            type="button"
            disabled={page >= lastPage}
            onClick={() => onPageChange(page + 1)}
            aria-label="Halaman berikutnya"
            className="inline-flex h-7 items-center gap-0.5 rounded border border-outline-variant bg-surface-container-lowest px-2 font-medium text-on-surface hover:bg-surface-container disabled:opacity-40"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
