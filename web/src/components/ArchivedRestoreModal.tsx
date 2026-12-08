import { useCallback, useState } from 'react';
import { Archive, Loader2, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';

export interface ArchivedItemRow {
  id: number;
  title: string;
  subtitle?: string;
  badge?: string;
  deleted_at?: string | null;
}

interface ArchivedRestoreModalProps {
  open: boolean;
  title: string;
  emptyText: string;
  items: ArchivedItemRow[];
  loading: boolean;
  restoringId: number | null;
  error: string | null;
  onClose: () => void;
  onRestore: (id: number) => void;
}

export function useArchivedRestore<T extends { id: number }>(
  fetchEndpoint: string,
  restoreEndpoint: (id: number) => string,
  mapRow: (item: T) => ArchivedItemRow,
  onRestored: () => void | Promise<void>
) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ArchivedItemRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openModal = useCallback(async () => {
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: T[] }>(fetchEndpoint);
      setItems((res.data.data ?? []).map(mapRow));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? 'Gagal memuat data terarsip.');
    } finally {
      setLoading(false);
    }
  }, [fetchEndpoint, mapRow]);

  const handleRestore = useCallback(
    async (id: number) => {
      setRestoringId(id);
      setError(null);
      try {
        await api.post(restoreEndpoint(id));
        setItems((prev) => prev.filter((row) => row.id !== id));
        await onRestored();
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        setError(msg ?? 'Gagal memulihkan data.');
      } finally {
        setRestoringId(null);
      }
    },
    [restoreEndpoint, onRestored]
  );

  const closeModal = useCallback(() => {
    setOpen(false);
    setError(null);
  }, []);

  return {
    open,
    items,
    loading,
    restoringId,
    error,
    openModal,
    closeModal,
    handleRestore,
  };
}

function formatDeletedAt(iso?: string | null): string {
  if (!iso) return 'Diarsipkan';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Diarsipkan';
  return `Diarsipkan ${parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export function ArchivedRestoreModal({
  open,
  title,
  emptyText,
  items,
  loading,
  restoringId,
  error,
  onClose,
  onRestore,
}: ArchivedRestoreModalProps) {
  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-outline-variant/40 bg-surface-container-lowest shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-surface-container px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-primary-slate" />
            <h3 className="text-sm font-bold text-on-surface">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            aria-label="Tutup modal arsip"
            title="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-error/30 bg-error-container px-3 py-2 text-xs text-error">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-on-surface-variant">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat data terarsip...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-surface-container-high px-4 py-10 text-center text-xs text-on-surface-variant">
              {emptyText}
            </div>
          ) : (
            <div className="divide-y divide-surface-container rounded-lg border border-surface-container">
              {items.map((item) => {
                const isRestoring = restoringId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-surface-container-low/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-on-surface">
                          {item.title}
                        </span>
                        {item.badge && (
                          <span className="rounded bg-surface-container px-2 py-0.5 font-mono text-[10px] font-semibold text-on-surface-variant">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <p className="mt-0.5 truncate text-xs text-on-surface-variant">
                          {item.subtitle}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-outline">
                        {formatDeletedAt(item.deleted_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestore(item.id)}
                      disabled={restoringId !== null}
                      className="inline-flex items-center gap-1.5 rounded border border-secondary/30 bg-secondary-container/40 px-3 py-1.5 text-xs font-semibold text-secondary hover:bg-secondary-container/70 disabled:opacity-50"
                    >
                      {isRestoring ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      {isRestoring ? 'Memulihkan...' : 'Pulihkan'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
