import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Eye, Loader2, ShieldCheck, X } from 'lucide-react';
import {
  fetchDepositReconciliationQueue,
  reconcileRentalDeposit,
  type DepositApplyCategory,
  type DepositReconciliationItem,
  type DepositReconciliationResponse,
} from '../lib/api';
import { formatAuditDateTime, formatDurationGap } from '../lib/formatDate';
import { DepositReconciliationDetailModal } from './DepositReconciliationDetailModal';
import { ImageUploadField } from './ImageUploadField';
import { StatusChip } from './StatusChip';

interface DepositReconciliationPanelProps {
  canReconcile: boolean;
  onSettled: () => void;
  onSummaryChange?: (summary: DepositReconciliationResponse['summary']) => void;
}

const DEPOSIT_STATUS_LABELS: Record<string, string> = {
  held: 'HELD (ESCROW)',
  partial_refund: 'PARTIAL REFUND',
  applied: 'APPLIED (OFFSET)',
  refunded: 'REFUNDED',
  forfeited: 'FORFEITED (HANGUS)',
};

export function DepositReconciliationPanel({
  canReconcile,
  onSettled,
  onSummaryChange,
}: DepositReconciliationPanelProps) {
  const [filter, setFilter] = useState<'all' | 'awaiting' | 'held' | 'reserved' | 'reconciled'>('all');
  const [data, setData] = useState<DepositReconciliationResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [targetItem, setTargetItem] = useState<DepositReconciliationItem | null>(null);
  const [applyAmount, setApplyAmount] = useState<number>(0);
  const [refundAmount, setRefundAmount] = useState<number>(0);
  const [forfeitAmount, setForfeitAmount] = useState<number>(0);
  const [applyCategory, setApplyCategory] = useState<DepositApplyCategory>('damage_compensation');
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cash' | 'qris'>('transfer');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [proofPhotoUrl, setProofPhotoUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [detailItem, setDetailItem] = useState<DepositReconciliationItem | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchDepositReconciliationQueue(filter);
      setData(res.data);
      onSummaryChange?.(res.data.summary);
    } finally {
      setLoading(false);
    }
  }, [filter, onSummaryChange]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const openReconcileModal = (item: DepositReconciliationItem) => {
    const held = item.remaining_held_amount;
    const suggestedApply = Math.min(held, item.open_invoice_balance);
    const suggestedRefund = Math.max(0, held - suggestedApply);
    setTargetItem(item);
    setApplyAmount(suggestedApply);
    setRefundAmount(suggestedRefund);
    setForfeitAmount(0);
    setApplyCategory(item.open_invoice_balance > 0 ? 'late_fee' : 'damage_compensation');
    setPaymentMethod('transfer');
    setReferenceNumber('');
    setProofPhotoUrl('');
    setNotes('');
    setSubmitError('');
  };

  const remainingToAllocate = targetItem
    ? Math.round((targetItem.remaining_held_amount - (applyAmount + refundAmount + forfeitAmount)) * 100) / 100
    : 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetItem || submitting) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      await reconcileRentalDeposit(targetItem.rental_id, {
        apply_amount: applyAmount,
        refund_amount: refundAmount,
        forfeit_amount: forfeitAmount,
        apply_category: applyCategory,
        payment_method: paymentMethod,
        reference_number: referenceNumber || null,
        proof_photo_url: proofPhotoUrl || null,
        notes: notes || undefined,
      });
      setTargetItem(null);
      await loadQueue();
      onSettled();
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })
        ?.response?.data;
      const firstFieldErr = errData?.errors ? Object.values(errData.errors).flat()[0] : undefined;
      setSubmitError(firstFieldErr ?? errData?.message ?? 'Gagal menyelesaikan rekonsiliasi deposit.');
    } finally {
      setSubmitting(false);
    }
  };

  const summary = data?.summary ?? {
    total_escrow_held: 0,
    reserved_escrow_held: 0,
    awaiting_reconciliation_count: 0,
    total_applied: 0,
    total_refunded: 0,
    total_forfeited: 0,
    reconciled_count: 0,
  };

  return (
    <div className="space-y-4">
      {/* Escrow Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Saldo Escrow Ditahan (Liabilitas)</span>
          <p className="mt-2 font-telemetry text-xl font-bold text-on-surface">
            Rp {summary.total_escrow_held.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Booking Terjadwal: Rp {summary.reserved_escrow_held.toLocaleString('id-ID')}
          </p>
        </div>

        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Menunggu Rekonsiliasi</span>
          <p
            className={`mt-2 font-telemetry text-xl font-bold ${
              summary.awaiting_reconciliation_count > 0 ? 'text-[#B45309]' : 'text-[#009668]'
            }`}
          >
            {summary.awaiting_reconciliation_count} Kontrak
          </p>
          <p className="mt-1 text-[11px] text-on-surface-variant">
            Unit selesai sewa / perlu audit pengembalian
          </p>
        </div>

        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Dipotong / Hangus (Pendapatan)</span>
          <p className="mt-2 font-telemetry text-xl font-bold text-on-tertiary-container">
            Rp {(summary.total_applied + summary.total_forfeited).toLocaleString('id-ID')}
          </p>
          <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Dipotong Rp {summary.total_applied.toLocaleString('id-ID')} • Hangus Rp{' '}
            {summary.total_forfeited.toLocaleString('id-ID')}
          </p>
        </div>

        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Total Refund ke Penyewa</span>
          <p className="mt-2 font-telemetry text-xl font-bold text-secondary">
            Rp {summary.total_refunded.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            {summary.reconciled_count} kontrak selesai direkonsiliasi
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-container bg-surface-container-lowest px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['all', 'Semua Deposit'],
              ['awaiting', `Perlu Rekonsiliasi (${summary.awaiting_reconciliation_count})`],
              ['held', 'Masih Ditahan (Escrow)'],
              ['reserved', 'Booking Terjadwal'],
              ['reconciled', 'Sudah Selesai'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                filter === key
                  ? 'bg-primary-slate text-white'
                  : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {loading && (
          <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-secondary" /> Memuat antrian...
          </span>
        )}
      </div>

      {/* Reconciliation Table */}
      <div className="overflow-x-auto rounded-lg border border-surface-container bg-surface-container-lowest">
        <table className="card-table w-full text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kontrak &amp; Penyewa</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Timeline &amp; Audit</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Unit &amp; Inspeksi Garasi</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Deposit &amp; Sisa Escrow</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Disposisi</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {!loading && (data?.items.length ?? 0) === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  Tidak ada kontrak deposit pada filter ini.
                </td>
              </tr>
            ) : (
              (data?.items ?? []).map((item) => (
                <tr
                  key={item.rental_id}
                  onClick={() => setDetailItem(item)}
                  className={`cursor-pointer align-middle ${item.needs_attention ? 'bg-[#FFFBEB]/40 hover:bg-[#FFFBEB]/70' : 'hover:bg-surface-bright'}`}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs">
                    <div className="font-bold text-on-surface">{item.rental_code}</div>
                    <div className="font-sans text-[11px] font-medium text-on-surface">
                      {item.customer_name}
                    </div>
                    <div className="mt-1">
                      <StatusChip
                        variant={
                          item.needs_attention
                            ? 'warning'
                            : item.status === 'active'
                              ? 'active'
                              : 'idle'
                        }
                        label={item.status.toUpperCase()}
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[11px] text-on-surface">
                    <div>{formatAuditDateTime(item.start_date)}</div>
                    <div className="text-[10px] text-on-surface-variant">
                      s/d {formatAuditDateTime(item.actual_return_date ?? item.end_date)}
                    </div>
                    {item.deposit_reconciled_at ? (
                      <div className="mt-0.5 text-[10px] font-semibold text-[#009668]">
                        Lunas: {formatAuditDateTime(item.deposit_reconciled_at)}
                        {item.deposit_reconciler ? ` (${item.deposit_reconciler.name})` : ''}
                      </div>
                    ) : item.needs_attention ? (
                      <div className="mt-0.5 text-[10px] font-semibold text-[#B45309]">
                        Menunggu {formatDurationGap(item.actual_return_date, new Date().toISOString()) ?? 'audit'}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-[10px] text-on-surface-variant">
                        Dibuat: {formatAuditDateTime(item.created_at)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs lg:max-w-[210px]">
                    <div className="truncate font-telemetry font-semibold text-on-surface" title={`${item.vehicle?.plate_number ?? '-'} — ${item.vehicle?.brand ?? ''} ${item.vehicle?.model ?? ''}`}>
                      {item.vehicle?.plate_number ?? '-'} — {item.vehicle?.brand} {item.vehicle?.model}
                    </div>
                    {item.inspection ? (
                      <div className="mt-0.5 text-[11px] text-on-surface-variant">
                        Inspeksi {item.inspection.inspection_code}:{' '}
                        <span
                          className={`font-semibold ${
                            item.inspection.result === 'needs_repair' ? 'text-error' : 'text-[#009668]'
                          }`}
                        >
                          {item.inspection.result.toUpperCase()}
                        </span>
                        {item.inspection.work_order && (
                          <span className="ml-1 font-telemetry">
                            (WO: Rp{' '}
                            {Number(
                              item.inspection.work_order.actual_cost ??
                                item.inspection.work_order.estimated_cost
                            ).toLocaleString('id-ID')}
                            )
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-[10px] text-on-surface-variant">
                        Belum ada form inspeksi terkait
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs">
                    <div className="font-semibold text-on-surface">
                      Rp {item.deposit_amount.toLocaleString('id-ID')}
                    </div>
                    <div className="text-[11px] font-bold text-secondary">
                      Escrow: Rp {item.remaining_held_amount.toLocaleString('id-ID')}
                    </div>
                    {item.open_invoice_balance > 0 && (
                      <div className="text-[10px] font-semibold text-error">
                        Tagihan: Rp {item.open_invoice_balance.toLocaleString('id-ID')}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                    <StatusChip
                      variant={
                        item.deposit_status === 'held'
                          ? 'warning'
                          : item.deposit_status === 'forfeited'
                            ? 'alert'
                            : 'active'
                      }
                      label={DEPOSIT_STATUS_LABELS[item.deposit_status ?? 'held'] ?? String(item.deposit_status)}
                    />
                    {item.deposit_reconciled_at && (
                      <div className="mt-0.5 font-telemetry text-[10px] text-on-surface-variant">
                        Potong Rp {item.deposit_applied_amount.toLocaleString('id-ID')} • Refund Rp{' '}
                        {item.deposit_refunded_amount.toLocaleString('id-ID')}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex flex-col items-end gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container"
                      >
                        <Eye className="h-3 w-3 text-secondary" /> Detail ({item.movements.length})
                      </button>
                      {canReconcile &&
                        item.remaining_held_amount > 0 &&
                        item.status !== 'reserved' && (
                          <button
                            type="button"
                            onClick={() => openReconcileModal(item)}
                            className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky"
                          >
                            <ShieldCheck className="h-3 w-3" /> Rekonsiliasi
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Zero-Sum Deposit Reconciliation Modal */}
      {targetItem && (
        <div
          onClick={() => setTargetItem(null)}
          className="fixed inset-0 z-[1080] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className="max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-secondary">Rekonsiliasi Escrow Zero-Sum</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {targetItem.rental_code} — {targetItem.customer_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTargetItem(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded border border-surface-container bg-surface-container-low p-3 text-xs">
              <div className="flex justify-between font-telemetry">
                <span className="text-on-surface-variant">Sisa Saldo Escrow Tersedia:</span>
                <strong className="text-sm text-secondary">
                  Rp {targetItem.remaining_held_amount.toLocaleString('id-ID')}
                </strong>
              </div>
              {targetItem.open_invoice_balance > 0 && (
                <div className="mt-1 flex justify-between font-telemetry text-error">
                  <span>Tagihan / Klaim Terbuka:</span>
                  <strong>Rp {targetItem.open_invoice_balance.toLocaleString('id-ID')}</strong>
                </div>
              )}
              {targetItem.inspection?.notes && (
                <p className="mt-1.5 text-[11px] text-on-surface-variant">
                  Catatan Inspeksi: <em>{targetItem.inspection.notes}</em>
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setApplyAmount(0);
                  setRefundAmount(targetItem.remaining_held_amount);
                  setForfeitAmount(0);
                }}
                className="rounded border border-outline-variant bg-surface-container-low px-2.5 py-1 text-[11px] font-semibold hover:border-secondary"
              >
                100% Refund ke Penyewa
              </button>
              {targetItem.open_invoice_balance > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const app = Math.min(
                      targetItem.remaining_held_amount,
                      targetItem.open_invoice_balance
                    );
                    setApplyAmount(app);
                    setRefundAmount(Math.max(0, targetItem.remaining_held_amount - app));
                    setForfeitAmount(0);
                  }}
                  className="rounded border border-outline-variant bg-surface-container-low px-2.5 py-1 text-[11px] font-semibold hover:border-secondary"
                >
                  Potong Tagihan + Refund Sisa
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setApplyAmount(targetItem.remaining_held_amount);
                  setRefundAmount(0);
                  setForfeitAmount(0);
                }}
                className="rounded border border-outline-variant bg-surface-container-low px-2.5 py-1 text-[11px] font-semibold hover:border-secondary"
              >
                100% Potong / Klaim
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Dipotong / Apply (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  max={targetItem.remaining_held_amount}
                  value={applyAmount}
                  onChange={(e) => setApplyAmount(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Refund Customer (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  max={targetItem.remaining_held_amount}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Hangus / Forfeit (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  max={targetItem.remaining_held_amount}
                  value={forfeitAmount}
                  onChange={(e) => setForfeitAmount(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs"
                />
              </div>
            </div>

            <div
              className={`flex items-center justify-between rounded px-3 py-1.5 font-telemetry text-xs font-semibold ${
                Math.abs(remainingToAllocate) <= 0.01
                  ? 'bg-[#ECFDF5] text-[#009668]'
                  : 'bg-error-container text-on-error-container'
              }`}
            >
              <span className="inline-flex items-center gap-1">
                {Math.abs(remainingToAllocate) <= 0.01 ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
                Status Konservasi Saldo:
              </span>
              <span>
                {Math.abs(remainingToAllocate) <= 0.01
                  ? 'Seimbang (Selisih Rp 0)'
                  : `Selisih Rp ${remainingToAllocate.toLocaleString('id-ID')}`}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {applyAmount > 0 && (
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    Kategori Potongan P&amp;L
                  </label>
                  <select
                    value={applyCategory}
                    onChange={(e) => setApplyCategory(e.target.value as DepositApplyCategory)}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs"
                  >
                    <option value="damage_compensation">Klaim Kerusakan Unit</option>
                    <option value="late_fee">Denda Keterlambatan / Overtime</option>
                    <option value="cleaning_fee">Biaya Pembersihan / Garasi</option>
                    <option value="rental_fee">Pelunasan Sewa</option>
                    <option value="deposit_offset">Penyesuaian Kontrak Lainnya</option>
                  </select>
                </div>
              )}
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Metode Pengembalian / Settlement
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as 'transfer' | 'cash' | 'qris')}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs"
                >
                  <option value="transfer">Transfer Bank</option>
                  <option value="cash">Tunai / Cash</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
              <div className={applyAmount > 0 ? 'col-span-2' : ''}>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Ref. Bukti Transfer / Kwitansi
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Contoh: TRF-BCA-9921"
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs"
                />
              </div>
            </div>

            <ImageUploadField
              label="Upload Bukti Refund / Foto Kerusakan (Opsional)"
              folder="receipts"
              value={proofPhotoUrl}
              onChange={setProofPhotoUrl}
            />

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Catatan Audit Rekonsiliasi
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ringkasan pemeriksaan garasi & transfer pengembalian..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs"
              />
            </div>

            {submitError && (
              <p className="rounded bg-error-container p-2 text-xs font-medium text-on-error-container">
                {submitError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTargetItem(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting || Math.abs(remainingToAllocate) > 0.01}
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
              >
                {submitting ? 'Memproses...' : 'Finalisasi Rekonsiliasi Deposit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deposit Reconciliation Audit Detail Modal */}
      <DepositReconciliationDetailModal
        item={detailItem}
        canReconcile={canReconcile}
        onClose={() => setDetailItem(null)}
        onStartReconcile={(item) => openReconcileModal(item)}
      />
    </div>
  );
}
