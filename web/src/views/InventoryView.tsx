import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArrowUpRight, ClipboardCheck, Edit3, Eye, History, Plus, X } from 'lucide-react';
import {
  api,
  hasPermission,
  type UserRole,
  type Vehicle,
  type VehicleInspection,
} from '../lib/api';
import { VehicleStatusBadge } from '../components/VehicleStatusBadge';
import { StatusChip } from '../components/StatusChip';
import { ImageUploadField } from '../components/ImageUploadField';
import { ArchivedRestoreModal, useArchivedRestore } from '../components/ArchivedRestoreModal';
import { InspectionDetailModal } from '../components/InspectionDetailModal';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';
import { IdDateInput } from '../components/DateInput';
import { formatAuditDateTime } from '../lib/formatDate';
import { getStnkStatus } from '../lib/fleetAlerts';

interface InventoryViewProps {
  vehicles: Vehicle[];
  userRole: UserRole;
  userPermissions?: string[];
  searchQuery: string;
  onRefresh: () => void;
}

export function InventoryView({
  vehicles,
  userRole,
  userPermissions,
  searchQuery,
  onRefresh,
}: InventoryViewProps) {
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<number | null>(null);
  const [plate, setPlate] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(2025);
  const [transmission, setTransmission] = useState<'automatic' | 'manual'>('automatic');
  const [color, setColor] = useState('');
  const [chassisNumber, setChassisNumber] = useState('');
  const [engineNumber, setEngineNumber] = useState('');
  const [stnkExpiry, setStnkExpiry] = useState('');
  const [lastOdometer, setLastOdometer] = useState(0);
  const [deviceImei, setDeviceImei] = useState('');
  const [backupImei, setBackupImei] = useState('');
  const [dailyRate, setDailyRate] = useState(500000);
  const [submittingVehicle, setSubmittingVehicle] = useState(false);
  const [error, setError] = useState('');

  // Archive confirm modal
  const [archiveTarget, setArchiveTarget] = useState<Vehicle | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveError, setArchiveError] = useState('');
  const [archiving, setArchiving] = useState(false);

  const archivedVehicles = useArchivedRestore<Vehicle>(
    '/vehicles/archived',
    (id) => `/vehicles/${id}/restore`,
    (v) => ({
      id: v.id,
      title: `${v.plate_number} — ${v.brand} ${v.model}`,
      subtitle: `Tahun ${v.year} • ${v.transmission === 'automatic' ? 'Automatic' : 'Manual'} • Tarif Rp ${Number(v.daily_rate).toLocaleString('id-ID')}/hari`,
      badge: v.status.toUpperCase(),
      deleted_at: v.deleted_at,
    }),
    onRefresh
  );

  // Detail & Checkpoint Drawer
  const [detailVehicle, setDetailVehicle] = useState<Vehicle | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailInspection, setDetailInspection] = useState<VehicleInspection | null>(null);

  // Status Transition Modal
  const [cpTarget, setCpTarget] = useState<{
    vehicle: Vehicle;
    mode: 'available' | 'in_garage';
  } | null>(null);
  const [cpNotes, setCpNotes] = useState('');
  const [cpOdometer, setCpOdometer] = useState(0);
  const [cpPhotos, setCpPhotos] = useState<string[]>([]);
  const [cpSubmitting, setCpSubmitting] = useState(false);

  const canManage = hasPermission(
    { role: userRole, permissions: userPermissions },
    'vehicles.manage'
  );
  const canAccessGarage = hasPermission(
    { role: userRole, permissions: userPermissions },
    'vehicles.transition'
  );

  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'available' | 'rented' | 'in_garage' | 'stnk_due'
  >('all');

  const stnkDueCount = vehicles.filter((v) => {
    const s = getStnkStatus(v.stnk_expiry_date).status;
    return s === 'expired' || s === 'expiring_soon';
  }).length;

  const filtered = vehicles.filter((v) => {
    if (statusFilter === 'stnk_due') {
      const st = getStnkStatus(v.stnk_expiry_date).status;
      if (st !== 'expired' && st !== 'expiring_soon') return false;
    } else if (statusFilter !== 'all' && v.status !== statusFilter) {
      return false;
    }
    return (
      matchesSearchQuery(searchQuery, v.plate_number, v.brand, v.model, v.color) &&
      matchesSearchQuery(localSearch, v.plate_number, v.brand, v.model, v.color, v.year)
    );
  });
  const vehiclePager = useClientPagination(filtered, 10);

  const resetForm = () => {
    setEditingVehicleId(null);
    setPlate('');
    setBrand('');
    setModel('');
    setYear(2025);
    setTransmission('automatic');
    setColor('');
    setChassisNumber('');
    setEngineNumber('');
    setStnkExpiry('');
    setLastOdometer(0);
    setDailyRate(500000);
    setDeviceImei('');
    setBackupImei('');
    setError('');
    setShowForm(false);
  };

  const openEditVehicle = (v: Vehicle) => {
    setEditingVehicleId(v.id);
    setPlate(v.plate_number);
    setBrand(v.brand);
    setModel(v.model);
    setYear(v.year);
    setTransmission(v.transmission ?? 'automatic');
    setColor(v.color ?? '');
    setChassisNumber(v.chassis_number ?? '');
    setEngineNumber(v.engine_number ?? '');
    setStnkExpiry(v.stnk_expiry_date ? String(v.stnk_expiry_date).slice(0, 10) : '');
    setLastOdometer(v.last_odometer ?? 0);
    setDailyRate(Number(v.daily_rate ?? 500000));
    setDeviceImei(v.device_imei ?? '');
    setBackupImei(v.backup_device_imei ?? '');
    setError('');
    setShowForm(true);
  };

  const handleSaveVehicle = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingVehicle) return;
    setError('');
    setSubmittingVehicle(true);
    const payload = {
      plate_number: plate,
      brand,
      model,
      year,
      transmission,
      color: color || null,
      chassis_number: chassisNumber || null,
      engine_number: engineNumber || null,
      stnk_expiry_date: stnkExpiry || null,
      last_odometer: lastOdometer,
      daily_rate: dailyRate,
      device_imei: deviceImei || null,
      backup_device_imei: backupImei || null,
    };
    try {
      if (editingVehicleId) {
        await api.patch(`/vehicles/${editingVehicleId}`, payload);
      } else {
        await api.post('/vehicles', payload);
      }
      resetForm();
      onRefresh();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          (editingVehicleId ? 'Gagal memperbarui kendaraan.' : 'Gagal menambah kendaraan.')
      );
    } finally {
      setSubmittingVehicle(false);
    }
  };

  const handleArchiveVehicle = async (e: FormEvent) => {
    e.preventDefault();
    if (!archiveTarget || archiving) return;
    setArchiveError('');
    setArchiving(true);
    try {
      await api.delete(`/vehicles/${archiveTarget.id}`, {
        data: { reason: archiveReason || undefined },
      });
      setArchiveTarget(null);
      setArchiveReason('');
      onRefresh();
    } catch (err: unknown) {
      setArchiveError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mengarsipkan kendaraan.'
      );
    } finally {
      setArchiving(false);
    }
  };

  const openCheckpointModal = (
    vehicle: Vehicle,
    mode: 'available' | 'in_garage'
  ) => {
    setCpTarget({ vehicle, mode });
    setCpNotes('');
    setCpOdometer(vehicle.last_odometer ?? 0);
    setCpPhotos([]);
  };

  const handleCheckpointSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cpTarget) return;
    setCpSubmitting(true);
    try {
      const photos = cpPhotos;

      await api.post(`/vehicles/${cpTarget.vehicle.id}/status`, {
        new_status: cpTarget.mode,
        notes: cpNotes,
        last_odometer: cpOdometer,
        inspection_photos: photos.length > 0 ? photos : null,
      });

      const refreshedId = cpTarget.vehicle.id;
      setCpTarget(null);
      onRefresh();
      if (detailVehicle?.id === refreshedId) {
        openDetail(refreshedId);
      }
    } finally {
      setCpSubmitting(false);
    }
  };

  const openDetail = async (id: number) => {
    setLoadingDetail(true);
    try {
      const res = await api.get(`/vehicles/${id}`);
      setDetailVehicle(res.data.data);
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">Fleet &amp; State Machine</span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Manajemen Inventaris &amp; Armada
          </h1>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => archivedVehicles.openModal()}
              className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-primary-slate hover:bg-surface-container-low"
            >
              <Archive className="h-4 w-4 text-on-surface-variant" /> Lihat Arsip
            </button>
            <button
              type="button"
              onClick={() => {
                if (showForm && editingVehicleId === null) {
                  resetForm();
                } else {
                  resetForm();
                  setShowForm(true);
                }
              }}
              className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
            >
              <Plus className="h-4 w-4" /> Tambah Armada
            </button>
          </div>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={handleSaveVehicle}
          className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-4"
        >
          <div className="md:col-span-4 flex items-center justify-between border-b border-surface-container pb-2">
            <span className="label-caps text-secondary">
              {editingVehicleId ? `Edit Data Armada: ${plate}` : 'Registrasi Armada Baru'}
            </span>
          </div>
          <input
            type="text"
            placeholder="Plat Nomor (B 1234 XY)"
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <input
            type="text"
            placeholder="Merk (Toyota)"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant px-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="Model (Innova Zenix)"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant px-2.5 text-xs"
          />
          <div className="flex gap-2">
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              required
              title="Tahun"
              className="h-9 w-24 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
            />
            <select
              value={transmission}
              onChange={(e) => setTransmission(e.target.value as 'automatic' | 'manual')}
              className="h-9 flex-1 rounded border border-outline-variant px-2 text-xs"
            >
              <option value="automatic">Automatic</option>
              <option value="manual">Manual</option>
            </select>
          </div>

          <input
            type="text"
            placeholder="Warna (Putih)"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2.5 text-xs"
          />
          <input
            type="text"
            placeholder="No. Rangka (VIN)"
            value={chassisNumber}
            onChange={(e) => setChassisNumber(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <input
            type="text"
            placeholder="No. Mesin"
            value={engineNumber}
            onChange={(e) => setEngineNumber(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <IdDateInput
            title="Masa Berlaku STNK"
            value={stnkExpiry}
            onChange={setStnkExpiry}
            wrapperClassName="w-full"
            className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />

          <input
            type="number"
            placeholder="Odometer (km)"
            value={lastOdometer}
            onChange={(e) => setLastOdometer(Number(e.target.value))}
            min={0}
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <input
            type="number"
            placeholder="Tarif Harian (Rp)"
            value={dailyRate}
            onChange={(e) => setDailyRate(Number(e.target.value))}
            required
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <input
            type="text"
            placeholder="IMEI GPS Utama"
            value={deviceImei}
            onChange={(e) => setDeviceImei(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <input
            type="text"
            placeholder="IMEI GPS Cadangan"
            value={backupImei}
            onChange={(e) => setBackupImei(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />

          <div className="flex justify-end gap-2 md:col-span-4">
            <button
              type="button"
              onClick={resetForm}
              className="h-9 rounded border border-outline-variant px-4 text-xs font-semibold text-on-surface hover:bg-surface-container"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submittingVehicle}
              className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white hover:bg-secondary-sky disabled:opacity-50"
            >
              {submittingVehicle
                ? 'Menyimpan...'
                : editingVehicleId
                  ? 'Perbarui Unit'
                  : 'Simpan Unit'}
            </button>
          </div>
          {error && <p className="col-span-full text-xs text-error">{error}</p>}
        </form>
      )}

      <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `Semua (${vehicles.length})`],
                ['available', `Tersedia (${vehicles.filter((v) => v.status === 'available').length})`],
                ['rented', `Disewa (${vehicles.filter((v) => v.status === 'rented').length})`],
                ['in_garage', `Di Garasi (${vehicles.filter((v) => v.status === 'in_garage').length})`],
                ['stnk_due', `STNK <=30 Hr (${stnkDueCount})`],
              ] as const
            ).map(([statusKey, label]) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => {
                  setStatusFilter(statusKey);
                  vehiclePager.setPage(1);
                }}
                className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === statusKey
                    ? 'bg-primary-slate text-white'
                    : statusKey === 'stnk_due' && stnkDueCount > 0
                      ? 'border border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20'
                      : 'border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <TableSearchInput
            value={localSearch}
            onChange={(val) => {
              setLocalSearch(val);
              vehiclePager.setPage(1);
            }}
            placeholder="Cari plat, merek, model..."
            className="w-full sm:w-60"
          />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Plat Nomor</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Kendaraan</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                Tarif / Hari
              </th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                Odometer
              </th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                Checkpoint &amp; Detail
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {vehiclePager.paginatedItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  Tidak ada armada yang cocok dengan pencarian atau filter.
                </td>
              </tr>
            ) : (
              vehiclePager.paginatedItems.map((v) => {
                const stnk = getStnkStatus(v.stnk_expiry_date);
                return (
              <tr key={v.id} className="align-middle hover:bg-surface-bright">
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[13px] font-bold text-on-surface">
                  {v.plate_number}
                </td>
                <td className="px-3 py-2.5 text-[13px] font-medium text-on-surface">
                  <div>
                    {v.brand} {v.model} ({v.year})
                  </div>
                  {(stnk.status === 'expired' || stnk.status === 'expiring_soon') && (
                    <span
                      className={`mt-0.5 inline-block rounded px-1.5 py-0.5 font-telemetry text-[10px] font-bold ${
                        stnk.status === 'expired'
                          ? 'bg-error-container text-error'
                          : 'bg-amber-500/15 text-amber-700'
                      }`}
                    >
                      {stnk.label}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <VehicleStatusBadge vehicle={v} showTelemetry={false} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-[13px] text-on-surface">
                  Rp {Number(v.daily_rate ?? 0).toLocaleString('id-ID')}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-[13px] text-on-surface-variant">
                  {(v.last_odometer ?? 0).toLocaleString('id-ID')} km
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => openDetail(v.id)}
                      className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container"
                    >
                      <History className="h-3 w-3 text-secondary" /> Detail
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEditVehicle(v)}
                        title="Edit Metadata Armada"
                        className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                      >
                        <Edit3 className="h-3 w-3 text-secondary" /> Edit
                      </button>
                    )}
                    {v.status === 'available' && (
                      <button
                        type="button"
                        onClick={() => openCheckpointModal(v, 'in_garage')}
                        className="rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                      >
                        Ke Garasi
                      </button>
                    )}
                    {v.status === 'in_garage' && (
                      <button
                        type="button"
                        onClick={() => openCheckpointModal(v, 'available')}
                        className="rounded border border-on-tertiary-container px-2 py-1 text-[11px] font-medium text-on-tertiary-container hover:bg-[#ECFDF5]"
                      >
                        Available
                      </button>
                    )}
                    {canManage && v.status !== 'rented' && (
                      <button
                        type="button"
                        onClick={() => {
                          setArchiveTarget(v);
                          setArchiveReason('');
                          setArchiveError('');
                        }}
                        title="Arsipkan / Nonaktifkan Unit"
                        className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-error hover:bg-error-container/40"
                      >
                        <Archive className="h-3 w-3" /> Arsip
                      </button>
                    )}
                  </div>
                </td>
              </tr>
              );
            }))}
          </tbody>
        </table>
        </div>
        <PaginationBar
          page={vehiclePager.page}
          lastPage={vehiclePager.lastPage}
          perPage={vehiclePager.perPage}
          total={vehiclePager.total}
          from={vehiclePager.from}
          to={vehiclePager.to}
          onPageChange={vehiclePager.setPage}
          onPerPageChange={vehiclePager.setPerPage}
          unitLabel="unit"
        />
      </div>

      {/* Vehicle Detail & Status Checkpoint Drawer */}
      {(detailVehicle || loadingDetail) && (
        <div
          onClick={() => setDetailVehicle(null)}
          className="fixed inset-0 z-[1050] flex justify-end bg-primary-slate/45 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-surface-container bg-surface-container-lowest shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container bg-surface-container-low px-4 py-3">
              <div>
                <p className="label-caps text-on-surface-variant">Unit Specifications &amp; Logs</p>
                <h2 className="font-telemetry text-base font-bold text-on-surface">
                  {detailVehicle?.plate_number ?? 'Memuat...'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailVehicle(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailVehicle && (
              <div className="scrollbar-auto flex-1 space-y-4 overflow-y-auto p-4">
                <div className="grid grid-cols-1 gap-2 rounded bg-surface-container-low p-3 text-xs sm:grid-cols-2">
                  <div>
                    <span className="label-caps text-on-surface-variant">Model</span>
                    <p className="font-semibold text-on-surface">
                      {detailVehicle.brand} {detailVehicle.model} ({detailVehicle.year})
                    </p>
                  </div>
                  <div>
                    <span className="label-caps text-on-surface-variant">Transmisi / Warna</span>
                    <p className="font-semibold capitalize text-on-surface">
                      {detailVehicle.transmission ?? '-'} / {detailVehicle.color ?? '-'}
                    </p>
                  </div>
                  <div>
                    <span className="label-caps text-on-surface-variant">No. Rangka (VIN)</span>
                    <p className="font-telemetry text-on-surface">
                      {detailVehicle.chassis_number ?? '-'}
                    </p>
                  </div>
                  <div>
                    <span className="label-caps text-on-surface-variant">GPS IMEI</span>
                    <p className="font-telemetry text-on-surface">
                      {detailVehicle.device_imei ?? '-'}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="label-caps text-on-surface-variant">
                      Hasil Inspeksi Garasi ({detailVehicle.inspections?.length ?? 0})
                    </h3>
                    {canAccessGarage && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = detailVehicle.id;
                          setDetailVehicle(null);
                          navigate('/garage', { state: { inspectVehicleId: targetId } });
                        }}
                        className="inline-flex items-center gap-1 rounded bg-primary-slate px-2.5 py-1 text-xs font-semibold text-white hover:bg-primary-container"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        Inspeksi di Garasi
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {(detailVehicle.inspections ?? []).length === 0 ? (
                    <p className="rounded border border-surface-container bg-surface-container-low/40 p-2.5 text-xs text-on-surface-variant">
                      Belum ada riwayat inspeksi garasi untuk unit ini.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(detailVehicle.inspections ?? []).map((ins) => (
                        <div
                          key={ins.id}
                          onClick={() => setDetailInspection({ ...ins, vehicle: detailVehicle })}
                          className="cursor-pointer rounded border border-surface-container bg-surface-container-low/60 p-2.5 text-xs transition-colors hover:border-secondary/50 hover:bg-surface-container-low"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-telemetry font-bold text-on-surface">
                              {ins.inspection_code}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <StatusChip
                                variant={ins.result === 'pass' ? 'active' : 'alert'}
                                label={ins.result === 'pass' ? 'PASS' : 'NEEDS REPAIR'}
                              />
                              <Eye className="h-3 w-3 text-secondary" />
                            </div>
                          </div>
                          {ins.notes && (
                            <p className="mt-1 line-clamp-2 text-on-surface-variant">{ins.notes}</p>
                          )}
                          <p className="mt-1 font-telemetry text-[10px] text-on-surface-variant">
                            {formatAuditDateTime(ins.inspected_at ?? ins.created_at)} •{' '}
                            {Number(ins.odometer).toLocaleString('id-ID')} km
                            {ins.inspector ? ` • ${ins.inspector.name}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="label-caps text-on-surface-variant">
                      Riwayat Checkpoint Status ({detailVehicle.status_logs?.length ?? 0})
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {(detailVehicle.status_logs ?? []).map((log) => (
                      <div
                        key={log.id}
                        className="rounded border border-surface-container bg-surface-container-low/60 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-telemetry font-bold text-on-surface">
                            {log.previous_status ?? 'INIT'} → {log.new_status}
                          </span>
                          <span className="font-telemetry text-[11px] text-on-surface-variant">
                            {new Date(log.created_at).toLocaleString('id-ID')}
                          </span>
                        </div>
                        {log.notes && <p className="mt-1 text-on-surface-variant">{log.notes}</p>}
                        {log.inspection_photos && log.inspection_photos.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {log.inspection_photos.map((url, idx) => (
                              <a
                                key={idx}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded bg-surface-container px-1.5 py-0.5 font-telemetry text-[10px] text-secondary underline"
                              >
                                Foto #{idx + 1}
                              </a>
                            ))}
                          </div>
                        )}
                        {log.offline_sync_id && (
                          <p className="mt-1 font-telemetry text-[10px] text-secondary">
                            Offline Sync: {log.offline_sync_id}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Checkpoint & Inspection Modal */}
      {cpTarget && (
        <div
          onClick={() => setCpTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/55 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCheckpointSubmit}
            className="scrollbar-auto max-h-[92dvh] w-full max-w-md space-y-3.5 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-surface-container pb-3">
              <div>
                <p className="label-caps flex items-center gap-1.5 text-secondary">
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  {`Transisi Status → ${cpTarget.mode.replace('_', ' ').toUpperCase()}`}
                </p>
                <h3 className="mt-1 font-telemetry text-base font-bold text-on-surface">
                  {cpTarget.vehicle.plate_number} — {cpTarget.vehicle.brand}{' '}
                  {cpTarget.vehicle.model}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCpTarget(null)}
                aria-label="Tutup modal inspeksi"
                className="rounded p-1.5 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Keterangan Hasil Maintenance / Inspeksi
              </label>
              <textarea
                rows={3}
                value={cpNotes}
                onChange={(e) => setCpNotes(e.target.value)}
                required
                minLength={3}
                placeholder="Contoh: Ganti oli mesin, cek kampas rem, kondisi bodi mulus..."
                className="w-full rounded border border-outline-variant bg-surface-container-low p-2.5 text-xs text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Odometer Terakhir (km)
              </label>
              <input
                type="number"
                min={0}
                value={cpOdometer}
                onChange={(e) => setCpOdometer(Number(e.target.value))}
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>

            <ImageUploadField
              multiple
              label="Foto Inspeksi Kondisi Unit (Opsional)"
              folder="inspections"
              value={cpPhotos}
              onChange={setCpPhotos}
              hint="Bisa upload beberapa foto sekaligus (JPG/PNG/WebP)"
            />

            <div className="flex justify-end gap-2 border-t border-surface-container pt-3">
              <button
                type="button"
                onClick={() => setCpTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={cpSubmitting}
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
              >
                {cpSubmitting ? 'Menyimpan...' : 'Simpan Checkpoint'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive Vehicle Confirmation Modal */}
      {archiveTarget && (
        <div
          onClick={() => setArchiveTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleArchiveVehicle}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-error">Arsipkan Armada (Soft Delete)</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {archiveTarget.plate_number} — {archiveTarget.brand} {archiveTarget.model}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-on-surface-variant">
              Unit akan disembunyikan dari daftar armada aktif dan booking baru, namun seluruh
              riwayat kontrak, inspeksi, dan laporan keuangan tetap tersimpan.
            </p>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Pengarsipan (Opsional)
              </label>
              <input
                type="text"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder="Contoh: Unit dijual / pensiun operasional..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            {archiveError && <p className="text-xs font-medium text-error">{archiveError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={archiving}
                className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {archiving ? 'Mengarsipkan...' : 'Konfirmasi Arsip'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ArchivedRestoreModal
        open={archivedVehicles.open}
        title="Data Armada Terarsip"
        emptyText="Belum ada unit armada yang diarsipkan."
        items={archivedVehicles.items}
        loading={archivedVehicles.loading}
        restoringId={archivedVehicles.restoringId}
        error={archivedVehicles.error}
        onClose={archivedVehicles.closeModal}
        onRestore={archivedVehicles.handleRestore}
      />
      {/* Inspection Detail Modal */}
      <InspectionDetailModal
        inspection={detailInspection}
        onClose={() => setDetailInspection(null)}
      />
    </div>
  );
}
