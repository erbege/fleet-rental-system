import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileText, Printer, ShieldCheck, X } from 'lucide-react';
import type { DepositReconciliationItem } from '../lib/api';
import { formatAuditDateTime } from '../lib/formatDate';
import { PrintableDepositAuditModal } from './PrintableDepositAuditModal';
import { StatusChip } from './StatusChip';

interface DepositReconciliationDetailModalProps {
  item: DepositReconciliationItem | null;
  canReconcile: boolean;
  onClose: () => void;
  onStartReconcile: (item: DepositReconciliationItem) => void;
}

const MOVEMENT_BADGES: Record<string, { label: string; variant: 'active' | 'warning' | 'alert' | 'idle' }> = {
  received: { label: 'DITERIMA (ESCROW)', variant: 'warning' },
  applied: { label: 'DIPOTONG / OFFSET', variant: 'idle' },
  refunded: { label: 'REFUND PENYEWA', variant: 'active' },
  forfeited: { label: 'HANGUS / FORFEITED', variant: 'alert' },
};

export function DepositReconciliationDetailModal({
  item,
  canReconcile,
  onClose,
  onStartReconcile,
}: DepositReconciliationDetailModalProps) {
  const [printOpen, setPrintOpen] = useState(false);
  if (!item) return null;

  const conservationGap =
    Math.round(
      (item.deposit_amount -
        (item.deposit_applied_amount +
          item.deposit_refunded_amount +
          item.deposit_forfeited_amount +
          item.remaining_held_amount)) *
        100
    ) / 100;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1090] flex items-center justify-center bg-primary-slate/55 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-surface-container pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="label-caps text-secondary">Audit Detail Rekonsiliasi Deposit</span>
              <StatusChip
                variant={
                  item.deposit_status === 'held'
                    ? 'warning'
                    : item.deposit_status === 'forfeited'
                      ? 'alert'
                      : 'active'
                }
                label={String(item.deposit_status ?? 'held').toUpperCase()}
              />
              {Math.abs(conservationGap) <= 0.01 && (
                <StatusChip
                  variant="active"
                  label="ZERO-SUM SEIMBANG ✓"
                  icon={<CheckCircle2 className="h-3 w-3 text-[#009668]" />}
                />
              )}
            </div>
            <h3 className="mt-1 font-telemetry text-lg font-bold text-on-surface">
              {item.rental_code} — {item.customer_name}
            </h3>
            <p className="font-telemetry text-[11px] text-on-surface-variant">
              Unit: {item.vehicle?.plate_number ?? '-'} ({item.vehicle?.brand} {item.vehicle?.model}) •
              Status Kontrak: <strong className="uppercase">{item.status}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-on-surface-variant hover:bg-surface-container"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 1. Zero-Sum Conservation Ledger Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps text-[10px] text-on-surface-variant">Deposit Awal</span>
            <p className="mt-1 font-telemetry text-sm font-bold text-on-surface">
              Rp {item.deposit_amount.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps text-[10px] text-on-surface-variant">Dipotong / Klaim</span>
            <p className="mt-1 font-telemetry text-sm font-bold text-on-tertiary-container">
              Rp {item.deposit_applied_amount.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps text-[10px] text-on-surface-variant">Refund Penyewa</span>
            <p className="mt-1 font-telemetry text-sm font-bold text-secondary">
              Rp {item.deposit_refunded_amount.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-lg border border-surface-container bg-surface-container-low p-3">
            <span className="label-caps text-[10px] text-on-surface-variant">Hangus / Cancel</span>
            <p className="mt-1 font-telemetry text-sm font-bold text-error">
              Rp {item.deposit_forfeited_amount.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-lg border border-secondary/30 bg-secondary/5 p-3">
            <span className="label-caps text-[10px] text-secondary">Sisa Escrow</span>
            <p className="mt-1 font-telemetry text-sm font-bold text-secondary">
              Rp {item.remaining_held_amount.toLocaleString('id-ID')}
            </p>
          </div>
        </div>

        {/* 2. Jejak Waktu Audit */}
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-surface-container bg-surface-container-low/60 p-3 font-telemetry text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-[10px] uppercase text-on-surface-variant">Tgl Booking Dibuat</span>
            <strong className="text-on-surface">{formatAuditDateTime(item.created_at)}</strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-on-surface-variant">Periode Kontrak</span>
            <strong className="text-on-surface">
              {formatAuditDateTime(item.start_date)} – {formatAuditDateTime(item.end_date)}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-on-surface-variant">Tgl Unit Kembali</span>
            <strong className="text-on-surface">{formatAuditDateTime(item.actual_return_date)}</strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-on-surface-variant">
              Finalisasi Rekonsiliasi
            </span>
            <strong className={item.deposit_reconciled_at ? 'text-[#009668]' : 'text-[#B45309]'}>
              {item.deposit_reconciled_at
                ? `${formatAuditDateTime(item.deposit_reconciled_at)} (${item.deposit_reconciler?.name ?? '-'})`
                : 'Belum Diselesaikan'}
            </strong>
          </div>
        </div>

        {/* 3. Bukti Lintas-Modul: Inspeksi Garasi & Tagihan Terkait */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-surface-container p-3 text-xs">
            <div className="flex items-center gap-1.5 border-b border-surface-container pb-1.5 font-bold uppercase text-on-surface-variant">
              <ClipboardCheck className="h-3.5 w-3.5 text-secondary" /> Hasil Inspeksi Garasi
            </div>
            {item.inspection ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-telemetry">
                  <span className="font-bold text-on-surface">{item.inspection.inspection_code}</span>
                  <StatusChip
                    variant={item.inspection.result === 'pass' ? 'active' : 'alert'}
                    label={item.inspection.result.toUpperCase()}
                  />
                </div>
                <p className="font-telemetry text-[11px] text-on-surface-variant">
                  Tanggal: {formatAuditDateTime(item.inspection.inspected_at)} • Inspector:{' '}
                  {item.inspection.inspector?.name ?? '-'}
                </p>
                <p className="text-on-surface">{item.inspection.notes ?? 'Tidak ada catatan khusus.'}</p>
                {item.inspection.work_order && (
                  <div className="rounded bg-surface-container-low p-2 font-telemetry text-[11px]">
                    <div>
                      Work Order: <strong>{item.inspection.work_order.work_order_code}</strong> (
                      {item.inspection.work_order.status.toUpperCase()})
                    </div>
                    <div>
                      Biaya: Rp{' '}
                      {Number(
                        item.inspection.work_order.actual_cost ??
                          item.inspection.work_order.estimated_cost
                      ).toLocaleString('id-ID')}
                      {item.inspection.work_order.completed_at
                        ? ` • Selesai ${formatAuditDateTime(item.inspection.work_order.completed_at)}`
                        : ''}
                    </div>
                  </div>
                )}
                {item.inspection.photos && item.inspection.photos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.inspection.photos.map((url, idx) => (
                      <a
                        key={`${url}-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-outline-variant bg-surface-container-low px-2 py-0.5 text-[11px] font-semibold text-secondary underline"
                      >
                        Foto Temuan #{idx + 1}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-on-surface-variant">Belum ada form inspeksi terkait kontrak ini.</p>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-surface-container p-3 text-xs">
            <div className="flex items-center gap-1.5 border-b border-surface-container pb-1.5 font-bold uppercase text-on-surface-variant">
              <FileText className="h-3.5 w-3.5 text-secondary" /> Invoice &amp; Klaim Kontrak
            </div>
            {item.invoices && item.invoices.length > 0 ? (
              <div className="space-y-1.5">
                {item.invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded bg-surface-container-low px-2.5 py-1.5 font-telemetry text-[11px]"
                  >
                    <div>
                      <div className="font-bold text-on-surface">{inv.invoice_number}</div>
                      <div className="text-[10px] text-on-surface-variant">
                        Dibayar: Rp {inv.paid_amount.toLocaleString('id-ID')} / Rp{' '}
                        {inv.total_amount.toLocaleString('id-ID')}
                        {inv.paid_at ? ` • Lunas ${formatAuditDateTime(inv.paid_at)}` : ''}
                      </div>
                    </div>
                    <StatusChip
                      variant={inv.status === 'paid' ? 'active' : 'warning'}
                      label={inv.status.toUpperCase()}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-on-surface-variant">Tidak ada tagihan invoice tambahan.</p>
            )}
          </div>
        </div>

        {/* 4. Kronologi Buku Mutasi Deposit */}
        <div className="overflow-hidden rounded-lg border border-surface-container">
          <div className="border-b border-surface-container bg-surface-container-low px-3 py-2 text-[11px] font-bold uppercase text-on-surface-variant">
            Riwayat Kronologis Mutasi Deposit ({item.movements.length})
          </div>
          {item.movements.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-on-surface-variant">
              Belum ada mutasi tercatat pada buku deposit untuk kontrak ini.
            </p>
          ) : (
            <table className="card-table w-full text-left text-xs">
              <thead className="border-b border-surface-container bg-surface-container-low/50">
                <tr>
                  <th className="label-caps px-3 py-1.5 text-on-surface-variant">Waktu</th>
                  <th className="label-caps px-3 py-1.5 text-on-surface-variant">Mutasi</th>
                  <th className="label-caps px-3 py-1.5 text-on-surface-variant">Metode / Ref / Jurnal</th>
                  <th className="label-caps px-3 py-1.5 text-on-surface-variant">Petugas &amp; Catatan</th>
                  <th className="label-caps px-3 py-1.5 text-right text-on-surface-variant">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {item.movements.map((mv) => {
                  const badge = MOVEMENT_BADGES[mv.movement_type] ?? {
                    label: mv.movement_type.toUpperCase(),
                    variant: 'idle' as const,
                  };
                  return (
                    <tr key={mv.id}>
                      <td className="whitespace-nowrap px-3 py-2 font-telemetry text-[11px] text-on-surface">
                        {formatAuditDateTime(mv.created_at)}
                      </td>
                      <td className="px-3 py-2">
                        <StatusChip variant={badge.variant} label={badge.label} />
                      </td>
                      <td className="px-3 py-2 font-telemetry text-[11px] text-on-surface-variant">
                        <div>
                          {mv.payment_method ?? '-'}
                          {mv.reference_number ? ` • ${mv.reference_number}` : ''}
                        </div>
                        {mv.financial_transaction && (
                          <div className="text-[10px] text-secondary">
                            Jurnal: {mv.financial_transaction.transaction_code}
                          </div>
                        )}
                        {mv.proof_photo_url && (
                          <a
                            href={mv.proof_photo_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] font-semibold text-secondary underline"
                          >
                            Lihat Bukti Foto
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-on-surface-variant">
                        <div>{mv.notes ?? '-'}</div>
                        {mv.creator && (
                          <div className="font-telemetry text-[10px] text-on-surface">
                            PIC: {mv.creator.name}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-telemetry font-bold text-on-surface">
                        Rp {Number(mv.amount).toLocaleString('id-ID')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print flex flex-wrap items-center justify-end gap-2 border-t border-surface-container pt-3">
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="inline-flex items-center gap-1.5 rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container"
          >
            <Printer className="h-3.5 w-3.5 text-on-surface-variant" /> Cetak Audit Deposit
          </button>
          {canReconcile && item.remaining_held_amount > 0 && item.status !== 'reserved' && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartReconcile(item);
              }}
              className="inline-flex items-center gap-1.5 rounded bg-secondary px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-secondary-sky"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Proses Rekonsiliasi Sekarang
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-primary-slate px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-container"
          >
            Tutup
          </button>
        </div>
      </div>

      <PrintableDepositAuditModal
        item={item}
        open={printOpen}
        onClose={() => setPrintOpen(false)}
      />
    </div>
  );
}
