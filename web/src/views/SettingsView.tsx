import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, Building2, Edit3, Loader2, MapPin, Plus, Trash2, X } from 'lucide-react';
import { api, type CompanySetting, type Garage } from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { ArchivedRestoreModal, useArchivedRestore } from '../components/ArchivedRestoreModal';

export function SettingsView() {
  const [company, setCompany] = useState<CompanySetting>({
    company_name: '',
    company_tagline: '',
    company_address: '',
    company_phone: '',
    company_email: '',
    company_npwp: '',
    receipt_footer_note: '',
    default_deposit_amount: 500000,
    min_turnaround_hours: 3,
    booking_grace_hours: 2,
    require_booking_deposit: true,
    forfeit_deposit_on_cancel: true,
    allow_retail_postpaid: true,
    postpaid_requires_deposit: true,
    default_invoice_due_days: 7,
  });
  const [garages, setGarages] = useState<Garage[]>([]);
  const [loading, setLoading] = useState(true);
  const [savedMsg, setSavedMsg] = useState('');
  const [garageError, setGarageError] = useState('');

  // New garage form
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState(-6.2088);
  const [longitude, setLongitude] = useState(106.8456);
  const [isPrimary, setIsPrimary] = useState(false);

  // Edit garage modal
  const [editGarage, setEditGarage] = useState<Garage | null>(null);
  const [edGCode, setEdGCode] = useState('');
  const [edGName, setEdGName] = useState('');
  const [edGAddress, setEdGAddress] = useState('');
  const [edGLat, setEdGLat] = useState(0);
  const [edGLng, setEdGLng] = useState(0);
  const [edGPrimary, setEdGPrimary] = useState(false);
  const [edGError, setEdGError] = useState('');
  const [savingGarage, setSavingGarage] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      if (res.data.company) {
        setCompany(res.data.company);
      }
      setGarages(res.data.garages ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const archivedGarages = useArchivedRestore<Garage>(
    '/admin/garages/archived',
    (id) => `/admin/garages/${id}/restore`,
    (g) => ({
      id: g.id,
      title: `${g.code} — ${g.name}`,
      subtitle: g.address || `Koordinat: ${g.latitude}, ${g.longitude}`,
      badge: g.is_primary ? 'UTAMA' : 'CABANG',
      deleted_at: g.deleted_at,
    }),
    loadSettings
  );

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg('');
    await api.put('/admin/settings', company);
    setSavedMsg('Informasi perusahaan & pengaturan struk tersimpan.');
    loadSettings();
  };

  const handleAddGarage = async (e: FormEvent) => {
    e.preventDefault();
    setGarageError('');
    try {
      await api.post('/admin/garages', {
        code,
        name,
        address: address || null,
        latitude,
        longitude,
        is_primary: isPrimary,
      });
      setCode('');
      setName('');
      setAddress('');
      setIsPrimary(false);
      loadSettings();
    } catch (err: unknown) {
      setGarageError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menambah garasi.'
      );
    }
  };

  const openEditGarageModal = (g: Garage) => {
    setEditGarage(g);
    setEdGCode(g.code);
    setEdGName(g.name);
    setEdGAddress(g.address ?? '');
    setEdGLat(Number(g.latitude));
    setEdGLng(Number(g.longitude));
    setEdGPrimary(Boolean(g.is_primary));
    setEdGError('');
  };

  const handleSaveEditGarage = async (e: FormEvent) => {
    e.preventDefault();
    if (!editGarage || savingGarage) return;
    setEdGError('');
    setSavingGarage(true);
    try {
      await api.patch(`/admin/garages/${editGarage.id}`, {
        code: edGCode,
        name: edGName,
        address: edGAddress || null,
        latitude: edGLat,
        longitude: edGLng,
        is_primary: edGPrimary,
      });
      setEditGarage(null);
      loadSettings();
    } catch (err: unknown) {
      setEdGError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui garasi.'
      );
    } finally {
      setSavingGarage(false);
    }
  };

  const handleDeleteGarage = async (id: number) => {
    setGarageError('');
    try {
      await api.delete(`/admin/garages/${id}`);
      loadSettings();
    } catch (err: unknown) {
      setGarageError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menghapus garasi.'
      );
    }
  };

  return (
    <div className="space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            Global Configuration • Owner / Administrator Only
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Settings Perusahaan, Struk &amp; Lokasi Garasi
          </h1>
        </div>
        {loading && (
          <span className="inline-flex items-center gap-1.5 text-xs text-on-surface-variant">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-secondary" />
            Memuat pengaturan...
          </span>
        )}
      </div>

      {/* Company & Receipt Info */}
      <form
        onSubmit={handleSaveCompany}
        className="space-y-4 rounded-lg border border-surface-container bg-surface-container-lowest p-5"
      >
        <div className="flex items-center gap-2 border-b border-surface-container pb-2.5">
          <Building2 className="h-4 w-4 text-secondary" />
          <h2 className="text-sm font-bold text-on-surface">
            Identitas Perusahaan &amp; Header Struk Penyewaan
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Nama Perusahaan</label>
            <input
              type="text"
              value={company.company_name}
              onChange={(e) => setCompany({ ...company, company_name: e.target.value })}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Tagline</label>
            <input
              type="text"
              value={company.company_tagline ?? ''}
              onChange={(e) => setCompany({ ...company, company_tagline: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">No. Telepon</label>
            <input
              type="text"
              value={company.company_phone ?? ''}
              onChange={(e) => setCompany({ ...company, company_phone: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Email Operasional</label>
            <input
              type="email"
              value={company.company_email ?? ''}
              onChange={(e) => setCompany({ ...company, company_email: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">NPWP</label>
            <input
              type="text"
              value={company.company_npwp ?? ''}
              onChange={(e) => setCompany({ ...company, company_npwp: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Default Deposit Jaminan (Rp)
            </label>
            <input
              type="number"
              min={0}
              value={company.default_deposit_amount}
              onChange={(e) =>
                setCompany({ ...company, default_deposit_amount: Number(e.target.value) })
              }
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <div className="md:col-span-2">
            <label className="label-caps mb-1 block text-on-surface-variant">
              Alamat Kantor (Tercetak di Struk)
            </label>
            <input
              type="text"
              value={company.company_address ?? ''}
              onChange={(e) => setCompany({ ...company, company_address: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Catatan Footer Struk
            </label>
            <input
              type="text"
              value={company.receipt_footer_note ?? ''}
              onChange={(e) => setCompany({ ...company, receipt_footer_note: e.target.value })}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Buffer Garasi Antar Booking (Jam)
            </label>
            <input
              type="number"
              min={0}
              max={72}
              value={company.min_turnaround_hours ?? 3}
              onChange={(e) =>
                setCompany({ ...company, min_turnaround_hours: Number(e.target.value) })
              }
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Toleransi Check-In Booking (Jam)
            </label>
            <input
              type="number"
              min={0}
              max={48}
              value={company.booking_grace_hours ?? 2}
              onChange={(e) =>
                setCompany({ ...company, booking_grace_hours: Number(e.target.value) })
              }
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <label className="flex items-center gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface">
            <input
              type="checkbox"
              checked={company.require_booking_deposit ?? true}
              onChange={(e) =>
                setCompany({ ...company, require_booking_deposit: e.target.checked })
              }
            />
            Wajibkan Deposit Tanda Jadi untuk Booking Terjadwal
          </label>
          <label className="flex items-center gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface">
            <input
              type="checkbox"
              checked={company.forfeit_deposit_on_cancel ?? true}
              onChange={(e) =>
                setCompany({ ...company, forfeit_deposit_on_cancel: e.target.checked })
              }
            />
            Deposit Hangus Saat Pembatalan / No-Show
          </label>
          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Default Jatuh Tempo Invoice (Hari)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={company.default_invoice_due_days ?? 7}
              onChange={(e) =>
                setCompany({ ...company, default_invoice_due_days: Number(e.target.value) })
              }
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
            />
          </div>
          <label className="flex items-center gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface">
            <input
              type="checkbox"
              checked={company.allow_retail_postpaid ?? true}
              onChange={(e) =>
                setCompany({ ...company, allow_retail_postpaid: e.target.checked })
              }
            />
            Izinkan Skema Tagihan Postpaid (Bayar Setelah Kembali)
          </label>
          <label className="flex items-center gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface">
            <input
              type="checkbox"
              checked={company.postpaid_requires_deposit ?? true}
              onChange={(e) =>
                setCompany({ ...company, postpaid_requires_deposit: e.target.checked })
              }
            />
            Wajibkan Deposit Minimal untuk Transaksi Postpaid
          </label>
        </div>

        {savedMsg && (
          <p className="rounded bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#009668]">
            {savedMsg}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            className="h-9 rounded bg-primary-slate px-4 text-xs font-semibold text-white hover:bg-primary-container"
          >
            Simpan Pengaturan Perusahaan
          </button>
        </div>
      </form>

      {/* Multi-Garage / Office Locations */}
      <div className="space-y-4 rounded-lg border border-surface-container bg-surface-container-lowest p-5">
        <div className="flex items-center justify-between gap-2 border-b border-surface-container pb-2.5">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-secondary" />
            <h2 className="text-sm font-bold text-on-surface">
              Titik Koordinat Kantor &amp; Garasi ({garages.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => archivedGarages.openModal()}
            className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-surface hover:border-primary-slate hover:bg-surface-container-low"
          >
            <Archive className="h-3.5 w-3.5 text-on-surface-variant" /> Lihat Arsip
          </button>
        </div>

        <form onSubmit={handleAddGarage} className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <input
            type="text"
            placeholder="Kode (GAR-JKT)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
          />
          <input
            type="text"
            placeholder="Nama Kantor / Garasi"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
          />
          <input
            type="text"
            placeholder="Alamat lengkap"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
          />
          <input
            type="number"
            step="0.000001"
            value={latitude}
            onChange={(e) => setLatitude(Number(e.target.value))}
            required
            title="Latitude"
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
          />
          <input
            type="number"
            step="0.000001"
            value={longitude}
            onChange={(e) => setLongitude(Number(e.target.value))}
            required
            title="Longitude"
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
          />
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs text-on-surface">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
              />
              Utama
            </label>
            <button
              type="submit"
              className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded bg-secondary px-3 text-xs font-semibold text-white hover:bg-secondary-sky"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Nama Lokasi</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Alamat</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Koordinat</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {garages.map((g) => (
              <tr key={g.id} className="align-middle hover:bg-surface-bright">
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                  {g.code}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-on-surface">
                  <span className="inline-flex items-center gap-1.5">
                    {g.name}
                    {g.is_primary && <StatusChip variant="active" label="UTAMA" />}
                  </span>
                </td>
                <td className="max-w-xs px-3 py-2.5 text-xs text-on-surface-variant">{g.address ?? '-'}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface">
                  {g.latitude}, {g.longitude}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditGarageModal(g)}
                      className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-xs text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                    >
                      <Edit3 className="h-3 w-3 text-secondary" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGarage(g.id)}
                      className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-xs text-error hover:bg-error-container/40"
                    >
                      <Trash2 className="h-3 w-3" /> Hapus
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {garageError && <p className="text-xs font-medium text-error">{garageError}</p>}
      </div>

      {/* Edit Garage Modal */}
      {editGarage && (
        <div
          onClick={() => setEditGarage(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditGarage}
            className="w-full max-w-lg space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Edit Lokasi Kantor / Garasi</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editGarage.code} — {editGarage.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditGarage(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Kode Lokasi</label>
                <input
                  type="text"
                  value={edGCode}
                  onChange={(e) => setEdGCode(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Nama Lokasi</label>
                <input
                  type="text"
                  value={edGName}
                  onChange={(e) => setEdGName(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-caps mb-1 block text-on-surface-variant">Alamat</label>
                <input
                  type="text"
                  value={edGAddress}
                  onChange={(e) => setEdGAddress(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Latitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={edGLat}
                  onChange={(e) => setEdGLat(Number(e.target.value))}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Longitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={edGLng}
                  onChange={(e) => setEdGLng(Number(e.target.value))}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-on-surface sm:col-span-2">
                <input
                  type="checkbox"
                  checked={edGPrimary}
                  onChange={(e) => setEdGPrimary(e.target.checked)}
                />
                Jadikan Garasi Utama
              </label>
            </div>

            {edGError && <p className="text-xs font-medium text-error">{edGError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditGarage(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingGarage}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingGarage ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ArchivedRestoreModal
        open={archivedGarages.open}
        title="Lokasi Garasi & Kantor Terarsip"
        emptyText="Belum ada lokasi garasi yang diarsipkan."
        items={archivedGarages.items}
        loading={archivedGarages.loading}
        restoringId={archivedGarages.restoringId}
        error={archivedGarages.error}
        onClose={archivedGarages.closeModal}
        onRestore={archivedGarages.handleRestore}
      />
    </div>
  );
}
