import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Fuel,
  Gauge,
  Image as ImageIcon,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type { MaintenanceWorkOrder, VehicleInspection } from '../lib/api';
import { formatAuditDateTime } from '../lib/formatDate';
import { StatusChip } from './StatusChip';

interface InspectionDetailModalProps {
  inspection: VehicleInspection | null;
  relatedWorkOrder?: MaintenanceWorkOrder | null;
  onClose: () => void;
}

const INSPECTION_TYPE_LABELS: Record<VehicleInspection['type'], string> = {
  post_rental: 'Inspeksi Pasca-Sewa',
  pre_rental: 'Inspeksi Pra-Sewa',
  periodic: 'Cek Berkala',
};

export function InspectionDetailModal({
  inspection,
  relatedWorkOrder,
  onClose,
}: InspectionDetailModalProps) {
  if (!inspection) return null;

  const checklistItems = [
    { label: 'Bodi / Eksterior', ok: inspection.exterior_ok },
    { label: 'Interior Kabin', ok: inspection.interior_ok },
    { label: 'Ban & Sistem Rem', ok: inspection.tires_ok },
    { label: 'Lampu & Kelistrikan', ok: inspection.lights_ok },
  ];

  const photos = inspection.photos ?? [];
  const fuelPercent = Math.max(0, Math.min(100, Number(inspection.fuel_level_percent) || 0));

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/55 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="scrollbar-auto max-h-[92dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-surface-container pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="label-caps flex items-center gap-1.5 text-secondary">
                <ClipboardCheck className="h-3.5 w-3.5" /> Detail Hasil Inspeksi
              </span>
              <StatusChip
                variant={inspection.result === 'pass' ? 'active' : 'alert'}
                label={inspection.result === 'pass' ? 'PASS (LOLOS)' : 'NEEDS REPAIR'}
              />
              <span className="rounded bg-surface-container px-2 py-0.5 font-telemetry text-[10px] font-semibold uppercase text-on-surface-variant">
                {INSPECTION_TYPE_LABELS[inspection.type] ?? inspection.type.replace('_', ' ')}
              </span>
            </div>
            <h3 className="mt-1 font-telemetry text-lg font-bold text-on-surface">
              {inspection.inspection_code}
            </h3>
            <p className="mt-0.5 flex items-center gap-1.5 font-telemetry text-xs text-on-surface-variant">
              <Car className="h-3.5 w-3.5 text-secondary" />
              <span className="font-semibold text-on-surface">
                {inspection.vehicle?.plate_number ?? '-'}
              </span>
              {inspection.vehicle && (
                <span>
                  — {inspection.vehicle.brand} {inspection.vehicle.model}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal detail inspeksi"
            className="rounded p-1.5 text-on-surface-variant hover:bg-surface-container"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Metadata & Telemetry Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps flex items-center gap-1 text-[10px] text-on-surface-variant">
              <Calendar className="h-3 w-3 text-secondary" /> Tanggal Inspeksi
            </span>
            <p className="mt-1 font-telemetry text-xs font-bold text-on-surface">
              {formatAuditDateTime(inspection.inspected_at ?? inspection.created_at)}
            </p>
          </div>

          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps flex items-center gap-1 text-[10px] text-on-surface-variant">
              <User className="h-3 w-3 text-secondary" /> Inspector / PIC
            </span>
            <p className="mt-1 font-telemetry text-xs font-bold text-on-surface">
              {inspection.inspector?.name ?? '-'}
            </p>
          </div>

          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps flex items-center gap-1 text-[10px] text-on-surface-variant">
              <Gauge className="h-3 w-3 text-secondary" /> Odometer
            </span>
            <p className="mt-1 font-telemetry text-sm font-bold text-on-surface">
              {Number(inspection.odometer).toLocaleString('id-ID')} km
            </p>
          </div>

          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps flex items-center gap-1 text-[10px] text-on-surface-variant">
              <Fuel className="h-3 w-3 text-secondary" /> Level BBM
            </span>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-telemetry text-sm font-bold text-on-surface">
                {fuelPercent}%
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-container">
                <div
                  className={`h-full rounded-full ${
                    fuelPercent <= 20 ? 'bg-error' : fuelPercent <= 50 ? 'bg-[#B45309]' : 'bg-[#009668]'
                  }`}
                  style={{ width: `${fuelPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Checklist Kondisi Fisik */}
        <div className="rounded-lg border border-surface-container p-3.5">
          <h4 className="label-caps mb-2.5 text-on-surface-variant">
            Checklist Kondisi Fisik Armada
          </h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {checklistItems.map((item) => (
              <div
                key={item.label}
                className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs ${
                  item.ok
                    ? 'border-[#009668]/25 bg-[#009668]/5 text-on-surface'
                    : 'border-error/30 bg-error-container/20 text-error'
                }`}
              >
                <span className="font-medium">{item.label}</span>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 font-telemetry text-[11px] font-bold text-[#009668]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-telemetry text-[11px] font-bold text-error">
                    <AlertTriangle className="h-3.5 w-3.5" /> BERMASALAH
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Catatan Temuan */}
        <div className="rounded-lg border border-surface-container bg-surface-container-low/60 p-3.5">
          <h4 className="label-caps mb-1.5 text-on-surface-variant">
            Catatan / Keterangan Inspeksi
          </h4>
          <p className="whitespace-pre-line text-xs leading-relaxed text-on-surface">
            {inspection.notes?.trim() ? inspection.notes : 'Tidak ada catatan khusus.'}
          </p>
        </div>

        {/* Work Order Terkait */}
        {relatedWorkOrder && (
          <div className="rounded-lg border border-secondary/30 bg-secondary/5 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="label-caps flex items-center gap-1.5 text-secondary">
                <Wrench className="h-3.5 w-3.5" /> Work Order Tindak Lanjut
              </span>
              <StatusChip
                variant={
                  relatedWorkOrder.status === 'completed'
                    ? 'active'
                    : relatedWorkOrder.status === 'in_progress'
                      ? 'warning'
                      : 'alert'
                }
                label={relatedWorkOrder.status.replace('_', ' ').toUpperCase()}
              />
            </div>
            <div className="mt-2 font-telemetry font-bold text-on-surface">
              {relatedWorkOrder.work_order_code} — {relatedWorkOrder.title}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-telemetry text-[11px] text-on-surface-variant">
              <span>Vendor: {relatedWorkOrder.vendor_name ?? '-'}</span>
              <span>
                {relatedWorkOrder.actual_cost != null
                  ? `Biaya Aktual: Rp ${Number(relatedWorkOrder.actual_cost).toLocaleString('id-ID')}`
                  : `Estimasi Biaya: Rp ${Number(relatedWorkOrder.estimated_cost).toLocaleString('id-ID')}`}
              </span>
            </div>
          </div>
        )}

        {/* Foto Kondisi / Temuan */}
        <div className="rounded-lg border border-surface-container p-3.5">
          <h4 className="label-caps mb-2.5 flex items-center gap-1.5 text-on-surface-variant">
            <ImageIcon className="h-3.5 w-3.5 text-secondary" />
            Foto Kondisi / Temuan ({photos.length})
          </h4>
          {photos.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              Tidak ada foto yang dilampirkan pada inspeksi ini.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {photos.map((url, idx) => (
                <a
                  key={`${url}-${idx}`}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative overflow-hidden rounded-lg border border-surface-container bg-surface-container-low"
                >
                  <img
                    src={url}
                    alt={`Foto Inspeksi ${inspection.inspection_code} #${idx + 1}`}
                    className="h-28 w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div className="flex items-center justify-between border-t border-surface-container bg-surface-container-lowest px-2 py-1 font-telemetry text-[10px] font-semibold text-secondary">
                    <span>Foto #{idx + 1}</span>
                    <ExternalLink className="h-3 w-3" />
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-surface-container pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-container"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
