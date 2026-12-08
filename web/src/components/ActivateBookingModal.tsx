import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { activateRental, api, type Driver, type Garage, type Rental } from '../lib/api';

interface ActivateBookingModalProps {
  rental: Rental | null;
  onClose: () => void;
  onActivated: (updated: Rental) => void;
}

export function ActivateBookingModal({ rental, onClose, onActivated }: ActivateBookingModalProps) {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [garages, setGarages] = useState<Garage[]>([]);
  const [driverId, setDriverId] = useState<number>(0);
  const [pickupGarageId, setPickupGarageId] = useState<number>(0);
  const [collectPayment, setCollectPayment] = useState<boolean>(true);
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!rental) return;
    setDriverId(rental.driver_id ?? 0);
    setPickupGarageId(rental.pickup_garage_id ?? 0);
    setCollectPayment((rental.billing_cycle ?? 'prepaid') === 'prepaid');
    setNotes('');
    setError('');

    void api
      .get('/drivers?status=available')
      .then((res) => setDrivers(res.data.data ?? []))
      .catch(() => {});
    void api
      .get('/settings')
      .then((res) => setGarages(res.data.garages ?? []))
      .catch(() => {});
  }, [rental]);

  if (!rental) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await activateRental(rental.id, {
        driver_id: rental.with_driver ? (driverId || null) : null,
        pickup_garage_id: pickupGarageId || null,
        collect_payment: collectPayment,
        notes: notes || `Check-in booking terjadwal ${rental.rental_code}`,
      });
      onActivated(res.data.data);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mengaktifkan booking (periksa status unit / supir).'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1080] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
          <div>
            <p className="label-caps text-secondary">Check-In Serah Terima Unit</p>
            <h3 className="font-telemetry text-base font-bold text-on-surface">
              {rental.rental_code} — {rental.customer_name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal aktivasi booking"
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded bg-surface-container-low p-3 text-xs text-on-surface">
          <div>
            Unit:{' '}
            <strong className="font-telemetry">
              {rental.vehicle?.plate_number ?? `#${rental.vehicle_id}`}
            </strong>{' '}
            • Paket <span className="uppercase">{rental.service_package ?? 'standard'}</span>
          </div>
          <div className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Jadwal: {new Date(rental.start_date).toLocaleString('id-ID')} s/d{' '}
            {new Date(rental.end_date).toLocaleString('id-ID')}
          </div>
          {(rental.deposit_amount ?? 0) > 0 && (
            <div className="mt-1 font-telemetry text-[11px] text-[#009668]">
              Deposit Escrow Tercatat: Rp {Number(rental.deposit_amount).toLocaleString('id-ID')}
            </div>
          )}
        </div>

        {rental.with_driver && (
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Penugasan Sopir Hari-H
            </label>
            <select
              value={driverId}
              onChange={(e) => setDriverId(Number(e.target.value))}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
            >
              <option value={0}>-- Pilih Sopir Tersedia --</option>
              {rental.driver && (
                <option value={rental.driver.id}>
                  {rental.driver.driver_code} — {rental.driver.name} (Terjadwal:{' '}
                  {rental.driver.status})
                </option>
              )}
              {drivers
                .filter((d) => d.id !== rental.driver_id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.driver_code} — {d.name} (
                    {d.employment_type === 'permanent' ? 'Tetap' : 'Freelance'})
                  </option>
                ))}
            </select>
          </div>
        )}

        {garages.length > 0 && (
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Garasi Keberangkatan
            </label>
            <select
              value={pickupGarageId}
              onChange={(e) => setPickupGarageId(Number(e.target.value))}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
            >
              <option value={0}>-- Default Kontrak --</option>
              {garages.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.code} — {g.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <label className="flex items-center gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface">
          <input
            type="checkbox"
            checked={collectPayment}
            onChange={(e) => setCollectPayment(e.target.checked)}
          />
          Lunasi Invoice &amp; Akui Pendapatan Sewa Saat Check-In
        </label>

        <div>
          <label className="label-caps mb-1 block text-on-surface-variant">
            Catatan Serah Terima (Opsional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="KM awal, BBM penuh, kelengkapan dokumen..."
            className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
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
            className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white hover:bg-secondary-sky disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {submitting ? 'Mengaktifkan...' : 'Aktifkan Rental Sekarang'}
          </button>
        </div>
      </form>
    </div>
  );
}
