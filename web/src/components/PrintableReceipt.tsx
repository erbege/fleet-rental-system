import { Printer, X } from 'lucide-react';
import type { PrinterFormat, ReceiptPayload } from '../lib/api';
import { formatAuditDateTime } from '../lib/formatDate';

interface PrintableReceiptModalProps {
  receipt: ReceiptPayload | null;
  format: PrinterFormat;
  onChangeFormat: (format: PrinterFormat) => void;
  onClose: () => void;
}

const FORMAT_LABELS: Record<PrinterFormat, string> = {
  thermal_58: 'Thermal 58mm',
  thermal_80: 'Thermal 80mm',
  dot_matrix: 'Dot Matrix (Continuous 80-col)',
  inkjet_a4: 'Inkjet / Laser (A4 / A5)',
};

const PACKAGE_LABELS: Record<string, string> = {
  standard: 'Reguler',
  all_in: 'All-In Full Service',
  tour: 'Wisata / City Tour',
  shuttle_project: 'Shuttle & Proyek',
  carsharing: 'Carsharing Hub',
};

const UNIT_LABELS: Record<string, string> = {
  hourly: 'Jam',
  half_day: 'Half-Day (12J)',
  daily: 'Hari',
  weekly: 'Minggu',
  monthly: 'Bulan',
  yearly: 'Tahun',
};

export function PrintableReceiptModal({
  receipt,
  format,
  onChangeFormat,
  onClose,
}: PrintableReceiptModalProps) {
  if (!receipt) return null;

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

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-primary-slate/60 p-4 backdrop-blur-[3px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-4xl flex-col rounded-xl border border-outline-variant/50 bg-surface-container-lowest shadow-2xl"
      >
        {/* Modal Header (Hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-surface-container bg-surface-container-low px-3 py-3 sm:px-5">
          <div>
            <p className="label-caps text-on-surface-variant">
              Multi-Printer Receipt Preview • {receipt.rental_code}
            </p>
            <h3 className="text-base font-bold text-on-surface">
              Cetak Struk Penyewaan ({FORMAT_LABELS[format]})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={format}
              onChange={(e) => onChangeFormat(e.target.value as PrinterFormat)}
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
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-primary-slate px-3.5 text-xs font-semibold text-white hover:bg-primary-container"
            >
              <Printer className="h-3.5 w-3.5" /> Cetak Sekarang
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau struk"
              className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Receipt Paper Preview */}
        <div className="flex-1 overflow-auto bg-slate-200/70 p-3 dark:bg-slate-900/60 sm:p-6">
          <div
            id="print-receipt-area"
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
                  {receipt.company?.company_name ?? 'PT AutoFleet Nusantara Rent Car'}
                </div>
                {receipt.company?.company_tagline && (
                  <div className="text-[10px]">{receipt.company.company_tagline}</div>
                )}
                {receipt.company?.company_address && (
                  <div className="mt-0.5 text-[10px]">{receipt.company.company_address}</div>
                )}
                {receipt.company?.company_phone && (
                  <div className="text-[10px]">Telp: {receipt.company.company_phone}</div>
                )}
              </div>
              {!isThermal && (
                <div className="text-right">
                  <div className="font-bold uppercase">
                    {receipt.status === 'reserved'
                      ? 'TANDA TERIMA BOOKING & DEPOSIT'
                      : 'BUKTI SEWA KENDARAAN'}
                  </div>
                  <div className="font-mono font-bold">{receipt.rental_code}</div>
                  {receipt.company?.company_npwp && (
                    <div className="text-[10px]">NPWP: {receipt.company.company_npwp}</div>
                  )}
                </div>
              )}
            </div>

            {receipt.status === 'reserved' && (
              <div className="my-1.5 border border-black py-0.5 text-center text-[10px] font-bold uppercase tracking-wider">
                BOOKING TERJADWAL • DEPOSIT ESCROW TERCATAT
              </div>
            )}

            {receipt.payment_summary && (
              <div className="my-1.5 border border-black py-0.5 text-center text-[10px] font-bold uppercase tracking-wider">
                STATUS PEMBAYARAN: {receipt.payment_summary.payment_badge}
              </div>
            )}

            {receipt.is_reprint && (
              <div className="my-1.5 border border-black py-0.5 text-center text-[10px] font-bold uppercase tracking-widest">
                *** COPY / REPRINT #{receipt.print_count} ***
              </div>
            )}

            {/* Info Kontrak & Penyewa (PII Masked on Paper) */}
            <div className="space-y-1 border-b border-dashed border-black py-2">
              {isThermal && (
                <div className="flex justify-between font-bold">
                  <span>No. Kontrak</span>
                  <span>{receipt.rental_code}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Tanggal Cetak</span>
                <span>{formatAuditDateTime(receipt.printed_at)}</span>
              </div>
              <div className="flex justify-between">
                <span>Kasir / Petugas</span>
                <span>{receipt.printed_by}</span>
              </div>
              <div className="flex justify-between">
                <span>Penyewa</span>
                <span className="font-bold">{receipt.customer_name}</span>
              </div>
              <div className="flex justify-between">
                <span>No. HP (Masked)</span>
                <span>{receipt.customer_phone_masked}</span>
              </div>
              <div className="flex justify-between">
                <span>KTP (Masked)</span>
                <span>{receipt.identity_card_masked}</span>
              </div>
            </div>

            {/* Info Unit & Jadwal */}
            <div className="space-y-1 border-b border-dashed border-black py-2">
              {receipt.invoice && (
                <div className="flex justify-between">
                  <span>No. Invoice</span>
                  <span className="font-bold">
                    {receipt.invoice.invoice_number} ({receipt.invoice.status.toUpperCase()})
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold">
                <span>Unit Armada</span>
                <span>{receipt.vehicle.plate_number}</span>
              </div>
              <div className="flex justify-between">
                <span>Model</span>
                <span>
                  {receipt.vehicle.brand} {receipt.vehicle.model} ({receipt.vehicle.year})
                </span>
              </div>
              <div className="flex justify-between">
                <span>Paket Layanan</span>
                <span>
                  {PACKAGE_LABELS[receipt.service_package ?? 'standard'] ?? 'Reguler'} (
                  {receipt.with_driver ? 'Dengan Sopir' : 'Lepas Kunci'})
                </span>
              </div>
              {receipt.duration_value && receipt.duration_unit && (
                <div className="flex justify-between">
                  <span>Durasi Kontrak</span>
                  <span>
                    {receipt.duration_value}{' '}
                    {UNIT_LABELS[receipt.duration_unit] ?? receipt.duration_unit}
                  </span>
                </div>
              )}
              {receipt.driver && (
                <div className="flex justify-between">
                  <span>Pengemudi</span>
                  <span>
                    {receipt.driver.driver_code} - {receipt.driver.name}
                  </span>
                </div>
              )}
              {receipt.corporate_reference && (
                <div className="flex justify-between">
                  <span>Ref. PO / Proyek</span>
                  <span>{receipt.corporate_reference}</span>
                </div>
              )}
              {receipt.pickup_garage && (
                <div className="flex justify-between">
                  <span>Pool Ambil</span>
                  <span>
                    {receipt.pickup_garage.code} - {receipt.pickup_garage.name}
                  </span>
                </div>
              )}
              {receipt.return_garage &&
                receipt.return_garage.code !== receipt.pickup_garage?.code && (
                  <div className="flex justify-between">
                    <span>Pool Kembali</span>
                    <span>
                      {receipt.return_garage.code} - {receipt.return_garage.name}
                    </span>
                  </div>
                )}
              <div className="flex justify-between">
                <span>Mulai Sewa</span>
                <span>{formatAuditDateTime(receipt.start_date)}</span>
              </div>
              <div className="flex justify-between">
                <span>Akhir Sewa</span>
                <span>{formatAuditDateTime(receipt.end_date)}</span>
              </div>
              {receipt.route_notes && (
                <div className="pt-0.5 text-[10px]">
                  <span className="font-semibold">Rute / Catatan:</span> {receipt.route_notes}
                </div>
              )}
            </div>

            {/* Rincian Biaya & Item Layanan */}
            <div className="space-y-1 border-b border-dashed border-black py-2">
              {receipt.line_items && receipt.line_items.length > 0 ? (
                <div className="space-y-1 pb-1">
                  <div className="text-[10px] font-bold uppercase">Rincian Item Layanan:</div>
                  {receipt.line_items.map((item, idx) => (
                    <div key={`${item.item_type}-${idx}`} className="text-[10px]">
                      <div className="flex justify-between gap-2">
                        <span>{item.description}</span>
                        <span className="shrink-0 font-bold">
                          Rp {Number(item.subtotal).toLocaleString('id-ID')}
                        </span>
                      </div>
                      <div className="text-[9px] opacity-75">
                        {Number(item.qty)} {item.unit} x Rp{' '}
                        {Number(item.unit_price).toLocaleString('id-ID')}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex justify-between">
                  <span>Biaya Sewa</span>
                  <span className="font-bold">
                    Rp {receipt.total_amount.toLocaleString('id-ID')}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-dotted border-black pt-1">
                <span>Subtotal Sewa</span>
                <span className="font-bold">
                  Rp {receipt.total_amount.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Deposit Jaminan ({receipt.deposit_status})</span>
                <span>Rp {receipt.deposit_amount.toLocaleString('id-ID')}</span>
              </div>
              {receipt.status === 'reserved' ? (
                <>
                  <div className="flex justify-between border-t border-black pt-1 text-[1.05em] font-bold">
                    <span>TANDA JADI DIBAYAR (ESCROW)</span>
                    <span>Rp {receipt.deposit_amount.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between text-[10px]">
                    <span>Sisa Pelunasan Saat Check-In</span>
                    <span className="font-bold">
                      Rp {receipt.total_amount.toLocaleString('id-ID')}
                    </span>
                  </div>
                </>
              ) : receipt.payment_summary ? (
                <>
                  <div className="flex justify-between border-t border-black pt-1 text-[1.05em] font-bold">
                    <span>SUDAH DIBAYAR (SEWA)</span>
                    <span>
                      Rp {Number(receipt.payment_summary.total_paid).toLocaleString('id-ID')}
                    </span>
                  </div>
                  {receipt.payment_summary.outstanding_balance > 0 && (
                    <div className="flex justify-between text-[10px] font-bold">
                      <span>SISA TAGIHAN SEWA</span>
                      <span>
                        Rp{' '}
                        {Number(receipt.payment_summary.outstanding_balance).toLocaleString(
                          'id-ID'
                        )}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex justify-between border-t border-black pt-1 text-[1.05em] font-bold">
                  <span>
                    {receipt.billing_cycle && receipt.billing_cycle !== 'prepaid'
                      ? 'TAGIHAN / DEPOSIT'
                      : 'TOTAL DIBAYAR'}
                  </span>
                  <span>
                    Rp {(receipt.total_amount + receipt.deposit_amount).toLocaleString('id-ID')}
                  </span>
                </div>
              )}
            </div>

            {/* Signature block for Dot Matrix & Inkjet A4 */}
            {!isThermal && (
              <div className="mt-4 grid grid-cols-2 gap-8 text-center text-[11px]">
                <div>
                  <p>Petugas Front Office,</p>
                  <div className="mt-12 border-t border-black pt-1 font-bold">
                    {receipt.printed_by}
                  </div>
                </div>
                <div>
                  <p>Penyewa,</p>
                  <div className="mt-12 border-t border-black pt-1 font-bold">
                    {receipt.customer_name}
                  </div>
                </div>
              </div>
            )}

            {/* Footer Note */}
            <div className="mt-3 text-center text-[10px]">
              {receipt.company?.receipt_footer_note ??
                'Terima kasih. Harap kembalikan unit tepat waktu.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
