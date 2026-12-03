import { useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, ShieldAlert, X } from 'lucide-react';
import { api, type VehicleAlert } from '../lib/api';
import type { OverdueRentalItem, StnkWarningItem } from '../lib/fleetAlerts';
import { StatusChip } from './StatusChip';

interface AlertDrawerProps {
  open: boolean;
  alerts: VehicleAlert[];
  stnkWarnings?: StnkWarningItem[];
  overdueRentals?: OverdueRentalItem[];
  onClose: () => void;
  onResolved: () => void;
  onSelectVehicle?: (vehicleId: number) => void;
  onNavigate?: (path: string) => void;
}

export function AlertDrawer({
  open,
  alerts,
  stnkWarnings = [],
  overdueRentals = [],
  onClose,
  onResolved,
  onSelectVehicle,
  onNavigate,
}: AlertDrawerProps) {
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  if (!open) return null;

  const totalAlerts = alerts.length + stnkWarnings.length + overdueRentals.length;

  const handleResolve = async (alertId: number) => {
    setResolvingId(alertId);
    try {
      await api.post(`/alerts/${alertId}/resolve`);
      onResolved();
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1050] flex justify-end bg-primary-slate/45 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-l border-surface-container bg-surface-container-lowest shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-surface-container bg-surface-container-low px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-error" />
            <div>
              <p className="label-caps text-on-surface-variant">Security &amp; Compliance</p>
              <h2 className="text-base font-bold text-on-surface">
                Peringatan Aktif ({totalAlerts})
              </h2>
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

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {totalAlerts === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-surface-container bg-surface-container-low py-12 text-center">
              <CheckCircle2 className="mb-2 h-8 w-8 text-on-tertiary-container" />
              <p className="text-sm font-semibold text-on-surface">Semua Armada Aman</p>
              <p className="mt-1 text-xs text-on-surface-variant">
                Tidak ada alert GPS, kontrak overdue, atau STNK mendekati jatuh tempo.
              </p>
            </div>
          ) : (
            <>
              {alerts.length > 0 && (
                <div className="space-y-2.5">
                  <p className="label-caps text-on-surface-variant">
                    Anomali Keamanan &amp; GPS ({alerts.length})
                  </p>
                  {alerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="rounded-lg border border-error/25 bg-error-container/25 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 shrink-0 text-error" />
                          <span className="font-telemetry text-xs font-bold text-on-surface">
                            {alert.vehicle?.plate_number ?? `Vehicle #${alert.vehicle_id}`}
                          </span>
                        </div>
                        <StatusChip
                          variant={alert.severity === 'critical' ? 'alert' : 'warning'}
                          label={alert.type.replace('_', ' ').toUpperCase()}
                          pulse={alert.severity === 'critical'}
                        />
                      </div>

                      <p className="mt-2 text-xs font-medium text-on-surface">{alert.message}</p>
                      <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
                        {new Date(alert.created_at).toLocaleString('id-ID')}
                      </p>

                      <div className="mt-3 flex items-center justify-end gap-2">
                        {onSelectVehicle && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectVehicle(alert.vehicle_id);
                              onClose();
                            }}
                            className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container"
                          >
                            Lihat di Peta
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={resolvingId === alert.id}
                          onClick={() => handleResolve(alert.id)}
                          className="rounded bg-primary-slate px-2.5 py-1 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
                        >
                          {resolvingId === alert.id ? 'Menyelesaikan...' : 'Resolve Alert'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {overdueRentals.length > 0 && (
                <div className="space-y-2">
                  <p className="label-caps text-error">
                    Kontrak Sewa Overdue / Jatuh Tempo ({overdueRentals.length})
                  </p>
                  {overdueRentals.map(({ rental, overdue }) => (
                    <div
                      key={rental.id}
                      className="rounded-lg border border-error/30 bg-error-container/15 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 shrink-0 text-error" />
                          <span className="font-telemetry text-xs font-bold text-on-surface">
                            {rental.rental_code} • {rental.vehicle?.plate_number ?? `#${rental.vehicle_id}`}
                          </span>
                        </div>
                        <StatusChip variant="alert" label={overdue.label || 'OVERDUE'} pulse />
                      </div>
                      <p className="mt-1.5 text-xs text-on-surface">
                        Penyewa: <strong>{rental.customer_name}</strong> ({rental.customer_phone})
                      </p>
                      <p className="mt-0.5 font-telemetry text-[11px] text-on-surface-variant">
                        Batas Kembali: {new Date(rental.grace_until || rental.end_date).toLocaleString('id-ID')}
                      </p>
                      {onNavigate && (
                        <div className="mt-2.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate('/rentals');
                              onClose();
                            }}
                            className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container"
                          >
                            Buka Kontrak Sewa
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {stnkWarnings.length > 0 && (
                <div className="space-y-2">
                  <p className="label-caps text-on-surface-variant">
                    Jatuh Tempo STNK &amp; Pajak ({stnkWarnings.length})
                  </p>
                  {stnkWarnings.map(({ vehicle, stnk }) => (
                    <div
                      key={vehicle.id}
                      className={`rounded-lg border p-3 ${
                        stnk.status === 'expired'
                          ? 'border-error/30 bg-error-container/15'
                          : 'border-amber-500/30 bg-amber-500/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CalendarClock
                            className={`h-4 w-4 shrink-0 ${
                              stnk.status === 'expired' ? 'text-error' : 'text-amber-600'
                            }`}
                          />
                          <span className="font-telemetry text-xs font-bold text-on-surface">
                            {vehicle.plate_number}
                          </span>
                        </div>
                        <StatusChip
                          variant={stnk.status === 'expired' ? 'alert' : 'warning'}
                          label={stnk.label}
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-on-surface-variant">
                        {vehicle.brand} {vehicle.model} ({vehicle.year})
                      </p>
                      {onNavigate && (
                        <div className="mt-2.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate('/inventory');
                              onClose();
                            }}
                            className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container"
                          >
                            Update STNK di Inventaris
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
