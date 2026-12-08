import { useState, type FormEvent } from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { api, type Vehicle } from '../lib/api';

interface EngineCutOffModalProps {
  vehicle: Vehicle;
  onClose: () => void;
  onSuccess: () => void;
}

export function EngineCutOffModal({ vehicle, onClose, onSuccess }: EngineCutOffModalProps) {
  const isRestore = vehicle.engine_cut_off_active || vehicle.engine_cut_off_mode === 'arm_standby';
  const [mode, setMode] = useState<'arm_standby' | 'immediate'>(
    vehicle.last_speed_kmh < 5 ? 'immediate' : 'arm_standby'
  );
  const [reason, setReason] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const expectedCode = vehicle.plate_number.replace(/\s+/g, '').slice(-4).toUpperCase();
  const isMoving = vehicle.last_speed_kmh >= 5;
  const codeMatches = confirmCode.trim().toUpperCase() === expectedCode;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!codeMatches) return;

    setSubmitting(true);
    setError('');
    try {
      if (isRestore) {
        await api.post(`/vehicles/${vehicle.id}/engine-restore`, { reason });
      } else {
        await api.post(`/vehicles/${vehicle.id}/engine-cutoff`, { mode, reason });
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        'Gagal mengeksekusi perintah ke server.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/60 p-4 backdrop-blur-[4px]">
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-[0_20px_25px_-5px_rgba(15,23,42,0.2),0_8px_10px_-6px_rgba(15,23,42,0.1)]">
        <div className="mb-4 flex items-start justify-between border-b border-surface-container pb-3">
          <div className="flex items-center gap-2">
            {isRestore ? (
              <ShieldCheck className="h-5 w-5 text-on-tertiary-container" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-error" />
            )}
            <div>
              <p className="label-caps text-on-surface-variant">Two-Stage Safety Protocol</p>
              <h3 className="text-lg font-semibold text-on-surface">
                {isRestore ? 'Restore Engine Power' : 'Remote Engine Cut-Off'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Phase 1: Telemetry Verification */}
        <div className="mb-4 rounded border border-surface-container bg-surface-container-low p-3">
          <p className="label-caps mb-1.5 text-on-surface-variant">Phase 1 — Telemetry Verification</p>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div>
              <span className="text-on-surface-variant">Unit:</span>{' '}
              <span className="font-telemetry font-bold text-on-surface">{vehicle.plate_number}</span>
            </div>
            <div>
              <span className="text-on-surface-variant">Speed:</span>{' '}
              <span
                className={`font-telemetry font-bold ${
                  isMoving ? 'text-error' : 'text-on-tertiary-container'
                }`}
              >
                {vehicle.last_speed_kmh} km/h
              </span>
            </div>
          </div>
          {!isRestore && isMoving && (
            <p className="mt-2 rounded bg-error-container px-2 py-1 text-[11px] font-medium text-on-error-container">
              Fail-safe aktif: kecepatan ≥ 5 km/h. Immediate cut-off diblokir; gunakan{' '}
              <span className="font-telemetry font-bold">arm_standby</span>.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {!isRestore && (
            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Cut-Off Mode</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isMoving}
                  onClick={() => setMode('immediate')}
                  className={`rounded border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'immediate'
                      ? 'border-error bg-error-container text-on-error-container'
                      : 'border-outline-variant text-on-surface-variant disabled:opacity-40'
                  }`}
                >
                  Immediate (&lt; 5 km/h)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('arm_standby')}
                  className={`rounded border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'arm_standby'
                      ? 'border-primary-slate bg-primary-container text-white'
                      : 'border-outline-variant text-on-surface-variant'
                  }`}
                >
                  Arm Standby
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Alasan Operasional (Audit Log)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Terdeteksi keluar geofence tanpa izin"
              minLength={5}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-secondary focus:outline-none"
            />
          </div>

          {/* Phase 2: Confirmation Lock */}
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Phase 2 — Ketik 4 Karakter Terakhir Plat (<span className="font-telemetry">{expectedCode}</span>)
            </label>
            <input
              type="text"
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value)}
              placeholder={expectedCode}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-sm font-bold uppercase tracking-widest text-on-surface focus:border-secondary focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded bg-error-container p-2 text-xs font-medium text-on-error-container">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!codeMatches || submitting}
              className={`rounded px-4 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-40 ${
                isRestore ? 'bg-on-tertiary-container' : 'bg-error'
              }`}
            >
              {submitting
                ? 'Memproses...'
                : isRestore
                  ? 'Konfirmasi Restore'
                  : 'Eksekusi Cut-Off'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
