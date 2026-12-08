import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import {
  api,
  type CompanySetting,
  type DepositReconciliationItem,
  type PrinterFormat,
} from '../lib/api';
import { formatAuditDateTime } from '../lib/formatDate';

interface PrintableDepositAuditModalProps {
  item: DepositReconciliationItem | null;
  open: boolean;
  onClose: () => void;
}

const FORMAT_LABELS: Record<PrinterFormat, string> = {
  thermal_58: 'Thermal 58mm',
  thermal_80: 'Thermal 80mm',
  dot_matrix: 'Dot Matrix (Continuous 80-col)',
  inkjet_a4: 'Inkjet / LaserJet (A4 / A5)',
};

const MOVEMENT_LABELS: Record<string, string> = {
  received: 'DITERIMA (ESCROW)',
  applied: 'DIPOTONG / OFFSET',
  refunded: 'REFUND PENYEWA',
  forfeited: 'HANGUS / FORFEIT',
};

export function PrintableDepositAuditModal({
  item,
  open,
  onClose,
}: PrintableDepositAuditModalProps) {
  const [format, setFormat] = useState<PrinterFormat>(
    () => (localStorage.getItem('fleet_printer_format') as PrinterFormat) || 'thermal_80'
  );
  const [company, setCompany] = useState<CompanySetting | null>(null);

  useEffect(() => {
    if (!open) return;
    api
      .get('/settings')
      .then((res) => {
        if (res.data?.company) setCompany(res.data.company);
      })
      .catch(() => {});
  }, [open]);

  if (!open || !item) return null;

  const isThermal = format === 'thermal_58' || format === 'thermal_80';
  const isDotMatrix = format === 'dot_matrix';

  const containerWidthClass =
    format === 'thermal_58'
      ? 'w-[58mm] text-[10px]'
      : format === 'thermal_80'
        ? 'w-[80mm] text-[11px]'
        : format === 'dot_matrix'
          ? 'w-[190mm] text-[12px]'
          : 'w-[180mm] text-[12px]';

  const handleChangeFormat = (next: PrinterFormat) => {
    setFormat(next);
    localStorage.setItem('fleet_printer_format', next);
  };

  const handlePrint = () => {
    document.body.classList.add('printing-deposit-audit');
    const cleanup = () => {
      document.body.classList.remove('printing-deposit-audit');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1000);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-primary-slate/60 p-4 backdrop-blur-[3px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col rounded-xl border border-outline-variant/50 bg-surface-container-lowest shadow-2xl"
      >
        {/* Modal Toolbar (Hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-surface-container bg-surface-container-low px-5 py-3">
          <div>
            <p className="label-caps text-on-surface-variant">
              Multi-Printer Deposit Audit Preview • {item.rental_code}
            </p>
            <h3 className="text-base font-bold text-on-surface">
              Cetak Audit Rekonsiliasi Deposit ({FORMAT_LABELS[format]})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={format}
              onChange={(e) => handleChangeFormat(e.target.value as PrinterFormat)}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-semibold text-on-surface"
            >
              {Object.entries(FORMAT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-primary-slate px-3.5 text-xs font-semibold text-white hover:bg-primary-container"
            >
              <Printer className="h-3.5 w-3.5" /> Cetak Sekarang
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau audit deposit"
              className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Paper Area */}
        <div className="flex-1 overflow-auto bg-slate-200/70 p-3 dark:bg-slate-900/60 sm:p-6">
          <div
            id="deposit-audit-print-area"
            className={`mx-auto bg-white p-4 text-black shadow-md ${containerWidthClass} ${
              isThermal || isDotMatrix ? 'font-mono' : 'font-sans'
            }`}
          >
            {/* Header Perusahaan */}
            <div
              className={`border-b border-dashed border-black pb-2 ${
                isThermal ? 'text-center' : 'flex items-start justify-between'
              }`}
            >
              <div>
                <div className="font-bold uppercase tracking-wide">
                  {company?.company_name ?? 'PT AutoFleet Nusantara Rent Car'}
                </div>
                {company?.company_tagline && (
                  <div className="text-[10px]">{company.company_tagline}</div>
                )}
                {company?.company_address && (
                  <div className="mt-0.5 text-[10px]">{company.company_address}</div>
                )}
                {company?.company_phone && (
                  <div className="text-[10px]">Telp: {company.company_phone}</div>
                )}
              </div>
              {!isThermal && (
                <div className="text-right">
                  <div className="font-bold uppercase">BERITA ACARA AUDIT DEPOSIT</div>
                  <div className="font-mono font-bold">{item.rental_code}</div>
                  {company?.company_npwp && (
                    <div className="text-[10px]">NPWP: {company.company_npwp}</div>
                  )}
                </div>
              )}
            </div>

            {isThermal && (
              <div className="my-1.5 border border-black py-0.5 text-center text-[10px] font-bold uppercase tracking-wider">
                AUDIT REKONSILIASI DEPOSIT • {item.rental_code}
              </div>
            )}

            {/* Info Kontrak & Waktu */}
            <div className="space-y-1 border-b border-dashed border-black py-2">
              <div className="flex justify-between">
                <span>Tanggal Cetak</span>
                <span>{formatAuditDateTime(new Date().toISOString())}</span>
              </div>
              <div className="flex justify-between">
                <span>Penyewa</span>
                <span className="font-bold">{item.customer_name}</span>
              </div>
              <div className="flex justify-between">
                <span>Unit Armada</span>
                <span className="font-bold">
                  {item.vehicle?.plate_number ?? '-'} ({item.vehicle?.brand} {item.vehicle?.model})
                </span>
              </div>
              <div className="flex justify-between">
                <span>Status Kontrak</span>
                <span className="font-bold uppercase">{item.status}</span>
              </div>
              <div className="flex justify-between">
                <span>Status Escrow</span>
                <span className="font-bold uppercase">{item.deposit_status ?? 'held'}</span>
              </div>
              <div className="flex justify-between">
                <span>Tgl Booking</span>
                <span>{formatAuditDateTime(item.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span>Mulai Sewa</span>
                <span>{formatAuditDateTime(item.start_date)}</span>
              </div>
              <div className="flex justify-between">
                <span>Akhir Sewa</span>
                <span>{formatAuditDateTime(item.end_date)}</span>
              </div>
              <div className="flex justify-between">
                <span>Unit Kembali</span>
                <span>{formatAuditDateTime(item.actual_return_date)}</span>
              </div>
              <div className="flex justify-between">
                <span>Finalisasi</span>
                <span>
                  {item.deposit_reconciled_at
                    ? `${formatAuditDateTime(item.deposit_reconciled_at)} (${item.deposit_reconciler?.name ?? '-'})`
                    : 'Belum Diselesaikan'}
                </span>
              </div>
            </div>

            {/* Rincian Zero-Sum Escrow */}
            <div className="space-y-1 border-b border-dashed border-black py-2">
              <div className="text-[10px] font-bold uppercase">Ringkasan Zero-Sum Deposit:</div>
              <div className="flex justify-between">
                <span>Deposit Awal</span>
                <span className="font-bold">
                  Rp {item.deposit_amount.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Dipotong / Klaim</span>
                <span>Rp {item.deposit_applied_amount.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between">
                <span>Refund Penyewa</span>
                <span>Rp {item.deposit_refunded_amount.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between">
                <span>Hangus / Forfeit</span>
                <span>Rp {item.deposit_forfeited_amount.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between border-t border-dotted border-black pt-1 text-[1.05em] font-bold">
                <span>SISA ESCROW TERTAHAN</span>
                <span>Rp {item.remaining_held_amount.toLocaleString('id-ID')}</span>
              </div>
            </div>

            {/* Inspeksi Garasi & Tagihan */}
            {(item.inspection || (item.invoices && item.invoices.length > 0)) && (
              <div className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
                {item.inspection && (
                  <div>
                    <div className="font-bold uppercase">
                      Inspeksi Garasi: {item.inspection.inspection_code} (
                      {item.inspection.result.toUpperCase()})
                    </div>
                    <div>
                      Waktu: {formatAuditDateTime(item.inspection.inspected_at)} • PIC:{' '}
                      {item.inspection.inspector?.name ?? '-'}
                    </div>
                    {item.inspection.notes && <div>Catatan: {item.inspection.notes}</div>}
                    {item.inspection.work_order && (
                      <div>
                        WO: {item.inspection.work_order.work_order_code} — Rp{' '}
                        {Number(
                          item.inspection.work_order.actual_cost ??
                            item.inspection.work_order.estimated_cost
                        ).toLocaleString('id-ID')}
                      </div>
                    )}
                  </div>
                )}

                {item.invoices && item.invoices.length > 0 && (
                  <div className="pt-1">
                    <div className="font-bold uppercase">Invoice Terkait:</div>
                    {item.invoices.map((inv) => (
                      <div key={inv.id} className="flex justify-between gap-2">
                        <span>
                          {inv.invoice_number} ({inv.status.toUpperCase()})
                        </span>
                        <span>
                          Rp {inv.paid_amount.toLocaleString('id-ID')} / Rp{' '}
                          {inv.total_amount.toLocaleString('id-ID')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mutasi Kronologis Deposit */}
            <div className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
              <div className="font-bold uppercase">
                Mutasi Buku Deposit ({item.movements.length}):
              </div>
              {item.movements.length === 0 ? (
                <div>Belum ada mutasi tercatat.</div>
              ) : (
                item.movements.map((mv) => (
                  <div key={mv.id} className="border-b border-dotted border-black/40 pb-1 last:border-b-0">
                    <div className="flex justify-between gap-2 font-bold">
                      <span>{MOVEMENT_LABELS[mv.movement_type] ?? mv.movement_type.toUpperCase()}</span>
                      <span>Rp {Number(mv.amount).toLocaleString('id-ID')}</span>
                    </div>
                    <div>
                      {formatAuditDateTime(mv.created_at)} • {mv.payment_method ?? '-'}
                      {mv.reference_number ? ` (${mv.reference_number})` : ''}
                    </div>
                    {mv.financial_transaction && (
                      <div>Jurnal: {mv.financial_transaction.transaction_code}</div>
                    )}
                    {mv.notes && <div>Ket: {mv.notes}</div>}
                  </div>
                ))
              )}
            </div>

            {/* Signature block for Dot Matrix & Inkjet/Laser A4 */}
            {!isThermal && (
              <div className="mt-4 grid grid-cols-2 gap-8 text-center text-[11px]">
                <div>
                  <p>Tim Keuangan / Finance,</p>
                  <div className="mt-12 border-t border-black pt-1 font-bold">
                    {item.deposit_reconciler?.name ?? '(........................)'}
                  </div>
                </div>
                <div>
                  <p>Penyewa,</p>
                  <div className="mt-12 border-t border-black pt-1 font-bold">
                    {item.customer_name}
                  </div>
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="mt-3 text-center text-[10px]">
              {company?.receipt_footer_note ??
                'Dokumen audit resmi AutoFleet.IQ — Zero-Sum Escrow Ledger.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
