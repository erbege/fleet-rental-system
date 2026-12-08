import { LogOut, X } from 'lucide-react';

interface LogoutConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LogoutConfirmModal({ open, onCancel, onConfirm }: LogoutConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      onClick={onCancel}
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-primary-slate/60 p-4 backdrop-blur-[4px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between border-b border-surface-container pb-2.5">
          <div className="flex items-center gap-2">
            <LogOut className="h-4 w-4 text-error" />
            <h3 className="text-base font-bold text-on-surface">Konfirmasi Keluar</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup konfirmasi logout"
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-on-surface-variant">
          Apakah Anda yakin ingin keluar dari sesi <strong className="text-on-surface">AutoFleet.IQ</strong>?
          Token sesi aktif saat ini akan dicabut.
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-outline-variant px-3.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            Ya, Keluar
          </button>
        </div>
      </div>
    </div>
  );
}
