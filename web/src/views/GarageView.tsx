import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  FileSearch,
  Loader2,
  Play,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import {
  api,
  type MaintenanceWorkOrder,
  type Vehicle,
  type VehicleInspection,
  type VehicleStatusLog,
} from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { ImageUploadField } from '../components/ImageUploadField';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';
import { IdDateInput, IdDateTimeInput } from '../components/DateInput';
import { InspectionDetailModal } from '../components/InspectionDetailModal';
import { formatAuditDateTime, formatDurationGap, toLocalDateTimeInput } from '../lib/formatDate';

interface GarageViewProps {
  vehicles: Vehicle[];
  searchQuery?: string;
  onRefresh: () => void;
}

interface QueueVehicle extends Vehicle {
  open_work_orders_count?: number;
}

export function GarageView({ vehicles, searchQuery = '', onRefresh }: GarageViewProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [subTab, setSubTab] = useState<'inspections' | 'work_orders' | 'audit'>('inspections');
  const [queueVehicles, setQueueVehicles] = useState<QueueVehicle[]>([]);
  const [inspections, setInspections] = useState<VehicleInspection[]>([]);
  const [workOrders, setWorkOrders] = useState<MaintenanceWorkOrder[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);

  const [insSearch, setInsSearch] = useState('');
  const [insResultFilter, setInsResultFilter] = useState<'all' | 'pass' | 'needs_repair'>('all');
  const [insDateFrom, setInsDateFrom] = useState('');
  const [insDateTo, setInsDateTo] = useState('');
  const [woSearch, setWoSearch] = useState('');
  const [woStatusFilter, setWoStatusFilter] = useState<
    'all' | 'open' | 'in_progress' | 'completed' | 'cancelled'
  >('all');
  const [woDateFrom, setWoDateFrom] = useState('');
  const [woDateTo, setWoDateTo] = useState('');

  const filteredInspections = inspections.filter((ins) => {
    if (insResultFilter !== 'all' && ins.result !== insResultFilter) return false;
    if (insDateFrom || insDateTo) {
      const insDate = String(ins.inspected_at ?? ins.created_at ?? '').slice(0, 10);
      if (insDateFrom && insDate < insDateFrom) return false;
      if (insDateTo && insDate > insDateTo) return false;
    }
    return (
      matchesSearchQuery(searchQuery, ins.inspection_code, ins.vehicle?.plate_number, ins.notes, ins.type) &&
      matchesSearchQuery(insSearch, ins.inspection_code, ins.vehicle?.plate_number, ins.notes, ins.type)
    );
  });
  const inspectionPager = useClientPagination(filteredInspections, 10);

  const filteredWorkOrders = workOrders.filter((wo) => {
    if (woStatusFilter !== 'all' && wo.status !== woStatusFilter) return false;
    if (woDateFrom || woDateTo) {
      const woDate = String(wo.work_date ?? wo.created_at ?? '').slice(0, 10);
      if (woDateFrom && woDate < woDateFrom) return false;
      if (woDateTo && woDate > woDateTo) return false;
    }
    return (
      matchesSearchQuery(
        searchQuery,
        wo.work_order_code,
        wo.vehicle?.plate_number,
        wo.title,
        wo.vendor_name
      ) &&
      matchesSearchQuery(woSearch, wo.work_order_code, wo.vehicle?.plate_number, wo.title, wo.vendor_name)
    );
  });
  const workOrderPager = useClientPagination(filteredWorkOrders, 10);

  // Inspection Form State
  const [showInspectForm, setShowInspectForm] = useState(false);
  const [insVehicleId, setInsVehicleId] = useState<number>(vehicles[0]?.id ?? 0);
  const [insType, setInsType] = useState<'post_rental' | 'pre_rental' | 'periodic'>('post_rental');
  const [insInspectedAt, setInsInspectedAt] = useState(() => toLocalDateTimeInput());
  const [insOdometer, setInsOdometer] = useState(0);
  const [insFuel, setInsFuel] = useState(100);
  const [exteriorOk, setExteriorOk] = useState(true);
  const [interiorOk, setInteriorOk] = useState(true);
  const [tiresOk, setTiresOk] = useState(true);
  const [lightsOk, setLightsOk] = useState(true);
  const [insResult, setInsResult] = useState<'pass' | 'needs_repair'>('pass');
  const [autoRelease, setAutoRelease] = useState(true);
  const [woTitle, setWoTitle] = useState('');
  const [woEstCost, setWoEstCost] = useState(0);
  const [insNotes, setInsNotes] = useState('');
  const [insPhotos, setInsPhotos] = useState<string[]>([]);
  const [insError, setInsError] = useState('');

  // New Work Order Form State
  const [showWoForm, setShowWoForm] = useState(false);
  const [newWoVehicleId, setNewWoVehicleId] = useState<number>(vehicles[0]?.id ?? 0);
  const [newWoType, setNewWoType] = useState<'routine_service' | 'repair' | 'incident_repair'>('routine_service');
  const [newWoWorkDate, setNewWoWorkDate] = useState(() => toLocalDateTimeInput());
  const [newWoTitle, setNewWoTitle] = useState('');
  const [newWoVendor, setNewWoVendor] = useState('');
  const [newWoEstCost, setNewWoEstCost] = useState(500000);
  const [newWoDesc, setNewWoDesc] = useState('');

  // Complete Work Order Modal State
  const [completeTarget, setCompleteTarget] = useState<MaintenanceWorkOrder | null>(null);
  const [actualCost, setActualCost] = useState(0);
  const [vendorName, setVendorName] = useState('');
  const [receiptPhoto, setReceiptPhoto] = useState('');

  // Edit / Cancel Work Order State
  const [editWoTarget, setEditWoTarget] = useState<MaintenanceWorkOrder | null>(null);
  const [edWoType, setEdWoType] = useState<'routine_service' | 'repair' | 'incident_repair' | 'towing'>('routine_service');
  const [edWoTitle, setEdWoTitle] = useState('');
  const [edWoVendor, setEdWoVendor] = useState('');
  const [edWoEstCost, setEdWoEstCost] = useState(0);
  const [edWoDesc, setEdWoDesc] = useState('');
  const [edWoError, setEdWoError] = useState('');
  const [savingWo, setSavingWo] = useState(false);

  // Cancel Work Order Modal State
  const [cancelWoTarget, setCancelWoTarget] = useState<MaintenanceWorkOrder | null>(null);
  const [cancelWoReason, setCancelWoReason] = useState('');
  const [cancellingWo, setCancellingWo] = useState(false);

  // Inspection Detail Modal State
  const [detailInspection, setDetailInspection] = useState<VehicleInspection | null>(null);

  // Audit History Tab State
  const [auditVehicleId, setAuditVehicleId] = useState<number>(vehicles[0]?.id ?? 0);
  const [auditData, setAuditData] = useState<{
    inspections: VehicleInspection[];
    work_orders: MaintenanceWorkOrder[];
    status_logs: VehicleStatusLog[];
  } | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const auditCacheRef = useRef<
    Record<
      number,
      {
        inspections: VehicleInspection[];
        work_orders: MaintenanceWorkOrder[];
        status_logs: VehicleStatusLog[];
      }
    >
  >({});

  const loadQueue = useCallback(async () => {
    try {
      const res = await api.get('/garage/queue');
      setQueueVehicles(res.data.in_garage_vehicles ?? []);
      setInspections(res.data.inspections ?? []);
      setWorkOrders(res.data.work_orders ?? []);
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const state = location.state as { inspectVehicleId?: number } | null;
    const targetId = state?.inspectVehicleId;
    if (!targetId) return;
    const targetVehicle = vehicles.find((v) => v.id === targetId);
    setSubTab('inspections');
    setInsVehicleId(targetId);
    if (targetVehicle) {
      setInsOdometer(targetVehicle.last_odometer ?? 0);
    }
    setInsInspectedAt(toLocalDateTimeInput());
    setInsError('');
    setShowInspectForm(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate, vehicles]);

  useEffect(() => {
    if (subTab !== 'audit' || !auditVehicleId) return;
    const cached = auditCacheRef.current[auditVehicleId];
    if (cached) {
      setAuditData(cached);
      return;
    }
    let cancelled = false;
    setLoadingAudit(true);
    api
      .get(`/garage/vehicles/${auditVehicleId}/audit-history`)
      .then((res) => {
        auditCacheRef.current[auditVehicleId] = res.data;
        if (!cancelled) setAuditData(res.data);
      })
      .finally(() => {
        if (!cancelled) setLoadingAudit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, auditVehicleId]);

  const openInspectFor = (v: Vehicle) => {
    setInsVehicleId(v.id);
    setInsOdometer(v.last_odometer ?? 0);
    setInsInspectedAt(toLocalDateTimeInput());
    setInsError('');
    setShowInspectForm(true);
  };

  const handleCreateInspection = async (e: FormEvent) => {
    e.preventDefault();
    setInsError('');
    try {
      await api.post('/garage/inspections', {
        vehicle_id: insVehicleId || vehicles[0]?.id,
        type: insType,
        odometer: insOdometer,
        fuel_level_percent: insFuel,
        exterior_ok: exteriorOk,
        interior_ok: interiorOk,
        tires_ok: tiresOk,
        lights_ok: lightsOk,
        result: insResult,
        inspected_at: insInspectedAt ? new Date(insInspectedAt).toISOString() : undefined,
        auto_release: insResult === 'pass' ? autoRelease : false,
        work_order_title: insResult === 'needs_repair' ? woTitle || undefined : undefined,
        estimated_cost: insResult === 'needs_repair' ? woEstCost : 0,
        notes: insNotes || null,
        photos: insPhotos.length > 0 ? insPhotos : null,
      });
      auditCacheRef.current = {};
      setShowInspectForm(false);
      setInsNotes('');
      setInsPhotos([]);
      setWoTitle('');
      await loadQueue();
      onRefresh();
    } catch (err: unknown) {
      setInsError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menyimpan inspeksi.'
      );
    }
  };

  const handleCreateWorkOrder = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/garage/work-orders', {
      vehicle_id: newWoVehicleId || vehicles[0]?.id,
      type: newWoType,
      title: newWoTitle,
      vendor_name: newWoVendor || null,
      estimated_cost: newWoEstCost,
      work_date: newWoWorkDate ? new Date(newWoWorkDate).toISOString() : undefined,
      description: newWoDesc || null,
    });
      auditCacheRef.current = {};
      setNewWoTitle('');
      setNewWoVendor('');
      setNewWoDesc('');
      setShowWoForm(false);
      await loadQueue();
      onRefresh();
    };

    const handleStartWorkOrder = async (wo: MaintenanceWorkOrder) => {
      await api.patch(`/garage/work-orders/${wo.id}/status`, { status: 'in_progress' });
      auditCacheRef.current = {};
      await loadQueue();
    };

  const handleCompleteWorkOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    await api.patch(`/garage/work-orders/${completeTarget.id}/status`, {
      status: 'completed',
      actual_cost: actualCost,
      vendor_name: vendorName || completeTarget.vendor_name,
      receipt_photo: receiptPhoto || null,
    });
    auditCacheRef.current = {};
    setCompleteTarget(null);
    await loadQueue();
    onRefresh();
  };

  const openEditWoModal = (wo: MaintenanceWorkOrder) => {
    setEditWoTarget(wo);
    setEdWoType(wo.type);
    setEdWoTitle(wo.title);
    setEdWoVendor(wo.vendor_name ?? '');
    setEdWoEstCost(Number(wo.estimated_cost) || 0);
    setEdWoDesc(wo.description ?? '');
    setEdWoError('');
  };

  const handleSaveEditWo = async (e: FormEvent) => {
    e.preventDefault();
    if (!editWoTarget || savingWo) return;
    setEdWoError('');
    setSavingWo(true);
    try {
      await api.patch(`/garage/work-orders/${editWoTarget.id}`, {
        type: edWoType,
        title: edWoTitle,
        vendor_name: edWoVendor || null,
        estimated_cost: edWoEstCost,
        description: edWoDesc || null,
      });
      auditCacheRef.current = {};
      setEditWoTarget(null);
      await loadQueue();
    } catch (err: unknown) {
      setEdWoError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui Work Order.'
      );
    } finally {
      setSavingWo(false);
    }
  };

  const handleCancelWo = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelWoTarget || cancellingWo) return;
    setCancellingWo(true);
    try {
      await api.patch(`/garage/work-orders/${cancelWoTarget.id}/status`, {
        status: 'cancelled',
        notes: cancelWoReason || undefined,
      });
      auditCacheRef.current = {};
      setCancelWoTarget(null);
      setCancelWoReason('');
      await loadQueue();
      onRefresh();
    } finally {
      setCancellingWo(false);
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            Gatekeeper Checklist &amp; Maintenance Work Orders
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Inspeksi &amp; Maintenance Armada
          </h1>
        </div>

        <div className="flex w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded bg-surface-container-low p-1 sm:w-auto">
          {(
            [
              ['inspections', `Antrean Inspeksi (${queueVehicles.length})`],
              ['work_orders', `Work Orders (${workOrders.filter((w) => w.status !== 'completed' && w.status !== 'cancelled').length})`],
              ['audit', 'Riwayat Audit Unit'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                subTab === id
                  ? 'bg-primary-container text-white shadow-sm'
                  : 'text-on-surface-variant hover:bg-surface-container'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'inspections' && (
        <div className="space-y-4">
          {/* Vehicles currently in garage queue */}
          <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="label-caps text-on-surface-variant">
                Unit Menunggu di Garasi ({queueVehicles.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowInspectForm((s) => !s)}
                className="flex items-center gap-1.5 rounded bg-primary-slate px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-container"
              >
                <ClipboardCheck className="h-3.5 w-3.5" /> Form Inspeksi Baru
              </button>
            </div>

            {loadingQueue && queueVehicles.length === 0 ? (
              <p className="inline-flex items-center gap-2 text-xs text-on-surface-variant">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-secondary" />
                Memuat antrean garasi...
              </p>
            ) : queueVehicles.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                Tidak ada unit yang sedang menunggu di garasi.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {queueVehicles.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded border border-surface-container bg-surface-container-low p-3"
                  >
                    <div>
                      <p className="font-telemetry text-sm font-bold text-on-surface">
                        {v.plate_number}
                      </p>
                      <p className="text-xs text-on-surface-variant">
                        {v.brand} {v.model}
                      </p>
                      {(v.open_work_orders_count ?? 0) > 0 && (
                        <span className="mt-1 inline-block font-telemetry text-[10px] font-bold text-error">
                          {v.open_work_orders_count} Work Order Aktif (Terkunci)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => openInspectFor(v)}
                      className="rounded bg-secondary px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-secondary-sky"
                    >
                      Inspeksi
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Checklist Inspection Form */}
          {showInspectForm && (
            <form
              onSubmit={handleCreateInspection}
              className="grid grid-cols-1 gap-3 rounded-lg border border-secondary/30 bg-surface-container-lowest p-4 md:grid-cols-4"
            >
              <select
                value={insVehicleId}
                onChange={(e) => setInsVehicleId(Number(e.target.value))}
                className="h-9 w-full min-w-0 truncate rounded border border-outline-variant px-2 text-xs"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} — {v.brand} {v.model} ({v.status})
                  </option>
                ))}
              </select>
              <select
                value={insType}
                onChange={(e) => setInsType(e.target.value as 'post_rental' | 'pre_rental' | 'periodic')}
                className="h-9 w-full min-w-0 truncate rounded border border-outline-variant px-2 text-xs"
              >
                <option value="post_rental">Inspeksi Pasca-Sewa</option>
                <option value="pre_rental">Inspeksi Pra-Sewa</option>
                <option value="periodic">Cek Berkala</option>
              </select>
              <input
                type="number"
                min={0}
                value={insOdometer}
                onChange={(e) => setInsOdometer(Number(e.target.value))}
                placeholder="Odometer (km)"
                required
                className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />
              <input
                type="number"
                min={0}
                max={100}
                value={insFuel}
                onChange={(e) => setInsFuel(Number(e.target.value))}
                placeholder="BBM (%)"
                required
                className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />

              <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-on-surface md:col-span-4">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={exteriorOk} onChange={(e) => setExteriorOk(e.target.checked)} />
                  Bodi / Eksterior OK
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={interiorOk} onChange={(e) => setInteriorOk(e.target.checked)} />
                  Interior OK
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tiresOk} onChange={(e) => setTiresOk(e.target.checked)} />
                  Ban &amp; Rem OK
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={lightsOk} onChange={(e) => setLightsOk(e.target.checked)} />
                  Lampu &amp; Kelistrikan OK
                </label>
              </div>

              <select
                value={insResult}
                onChange={(e) => setInsResult(e.target.value as 'pass' | 'needs_repair')}
                className="h-9 rounded border border-outline-variant px-2 text-xs font-semibold"
              >
                <option value="pass">Hasil: LOLOS INSPEKSI (Pass)</option>
                <option value="needs_repair">Hasil: PERLU PERBAIKAN (Buat Work Order)</option>
              </select>

              {insResult === 'pass' ? (
                <label className="flex items-center gap-2 text-xs font-medium text-on-surface md:col-span-3">
                  <input
                    type="checkbox"
                    checked={autoRelease}
                    onChange={(e) => setAutoRelease(e.target.checked)}
                  />
                  Otomatis ubah status menjadi AVAILABLE jika tidak ada Work Order aktif
                </label>
              ) : (
                <>
                  <input
                    type="text"
                    value={woTitle}
                    onChange={(e) => setWoTitle(e.target.value)}
                    placeholder="Judul Work Order Perbaikan..."
                    required
                    className="h-9 rounded border border-outline-variant px-2.5 text-xs md:col-span-2"
                  />
                  <input
                    type="number"
                    min={0}
                    value={woEstCost}
                    onChange={(e) => setWoEstCost(Number(e.target.value))}
                    placeholder="Estimasi Biaya (Rp)"
                    className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                  />
                </>
              )}

              <IdDateTimeInput
                value={insInspectedAt}
                onChange={setInsInspectedAt}
                title="Tanggal & Jam Inspeksi"
                wrapperClassName="w-full"
                className="h-9 w-full rounded border border-outline-variant px-2 font-telemetry text-xs"
              />

              <input
                type="text"
                value={insNotes}
                onChange={(e) => setInsNotes(e.target.value)}
                placeholder="Catatan temuan / keterangan inspeksi..."
                className="h-9 rounded border border-outline-variant px-2.5 text-xs md:col-span-3"
              />

              <div className="md:col-span-3">
                <ImageUploadField
                  multiple
                  label="Foto Kondisi / Temuan Inspeksi (Opsional)"
                  folder="inspections"
                  value={insPhotos}
                  onChange={setInsPhotos}
                  hint="Drag & drop di desktop atau kamera/galeri di HP"
                />
              </div>

              <div className="flex items-end justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowInspectForm(false)}
                  className="h-9 rounded border border-outline-variant px-3 text-xs font-semibold text-on-surface"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-primary-slate px-4 text-xs font-semibold text-white hover:bg-primary-container"
                >
                  Simpan Inspeksi
                </button>
              </div>
              {insError && <p className="col-span-full text-xs text-error">{insError}</p>}
            </form>
          )}

          {/* Recent Inspections Table */}
          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={insResultFilter}
                  onChange={(e) => {
                    setInsResultFilter(e.target.value as typeof insResultFilter);
                    inspectionPager.setPage(1);
                  }}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
                >
                  <option value="all">Semua Hasil Inspeksi</option>
                  <option value="pass">PASS</option>
                  <option value="needs_repair">NEEDS REPAIR</option>
                </select>
                <IdDateInput
                  value={insDateFrom}
                  onChange={(val) => {
                    setInsDateFrom(val);
                    inspectionPager.setPage(1);
                  }}
                  title="Dari Tanggal"
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                />
                <span className="text-xs text-on-surface-variant">s/d</span>
                <IdDateInput
                  value={insDateTo}
                  onChange={(val) => {
                    setInsDateTo(val);
                    inspectionPager.setPage(1);
                  }}
                  title="Sampai Tanggal"
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                />
                {(insResultFilter !== 'all' || insSearch !== '' || insDateFrom !== '' || insDateTo !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setInsResultFilter('all');
                      setInsDateFrom('');
                      setInsDateTo('');
                      setInsSearch('');
                      inspectionPager.setPage(1);
                    }}
                    className="text-xs font-semibold text-secondary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <TableSearchInput
                value={insSearch}
                onChange={(val) => {
                  setInsSearch(val);
                  inspectionPager.setPage(1);
                }}
                placeholder="Cari kode inspeksi, plat, catatan..."
                className="w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
            <table className="w-full card-table text-left text-sm">
              <thead className="border-b border-surface-container bg-surface-container-low">
                <tr>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Unit</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">
                    Tanggal &amp; Inspector
                  </th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Tipe</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Hasil</th>
                  <th className="label-caps px-3 py-2.5 text-on-surface-variant">Catatan</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Odometer</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {loadingQueue && inspections.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                        Memuat riwayat inspeksi...
                      </span>
                    </td>
                  </tr>
                ) : inspectionPager.paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                      Tidak ada riwayat inspeksi yang cocok.
                    </td>
                  </tr>
                ) : (
                  inspectionPager.paginatedItems.map((ins) => (
                  <tr
                    key={ins.id}
                    onClick={() => setDetailInspection(ins)}
                    className="cursor-pointer align-middle hover:bg-surface-bright"
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                      {ins.inspection_code}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface">
                      {ins.vehicle?.plate_number}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[11px] text-on-surface">
                      <div>{formatAuditDateTime(ins.inspected_at ?? ins.created_at)}</div>
                      <div className="text-[10px] text-on-surface-variant">
                        PIC: {ins.inspector?.name ?? '-'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs uppercase text-on-surface-variant">
                      {ins.type.replace('_', ' ')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={ins.result === 'pass' ? 'active' : 'alert'}
                        label={ins.result === 'pass' ? 'PASS' : 'NEEDS REPAIR'}
                      />
                    </td>
                    <td className="max-w-xs px-3 py-2.5 text-xs leading-snug text-on-surface-variant">
                      {ins.notes ?? '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                      {ins.odometer.toLocaleString('id-ID')} km
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailInspection(ins);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                      >
                        <Eye className="h-3 w-3 text-secondary" /> Detail
                      </button>
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
            </div>
            <PaginationBar
              page={inspectionPager.page}
              lastPage={inspectionPager.lastPage}
              perPage={inspectionPager.perPage}
              total={inspectionPager.total}
              from={inspectionPager.from}
              to={inspectionPager.to}
              onPageChange={inspectionPager.setPage}
              onPerPageChange={inspectionPager.setPerPage}
              unitLabel="inspeksi"
            />
          </div>
        </div>
      )}

      {subTab === 'work_orders' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowWoForm((s) => !s)}
              className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
            >
              <Plus className="h-4 w-4" /> Buat Work Order Maintenance
            </button>
          </div>

          {showWoForm && (
            <form
              onSubmit={handleCreateWorkOrder}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-3"
            >
              <select
                value={newWoVehicleId}
                onChange={(e) => setNewWoVehicleId(Number(e.target.value))}
                className="h-9 rounded border border-outline-variant px-2 text-xs"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
              <select
                value={newWoType}
                onChange={(e) =>
                  setNewWoType(e.target.value as 'routine_service' | 'repair' | 'incident_repair')
                }
                className="h-9 rounded border border-outline-variant px-2 text-xs"
              >
                <option value="routine_service">Servis Berkala</option>
                <option value="repair">Perbaikan Umum</option>
                <option value="incident_repair">Perbaikan Pasca-Insiden</option>
              </select>
              <input
                type="text"
                value={newWoTitle}
                onChange={(e) => setNewWoTitle(e.target.value)}
                placeholder="Judul Pekerjaan (mis: Ganti Oli 20rb km)"
                required
                className="h-9 rounded border border-outline-variant px-2.5 text-xs"
              />
              <input
                type="text"
                value={newWoVendor}
                onChange={(e) => setNewWoVendor(e.target.value)}
                placeholder="Nama Bengkel / Vendor"
                className="h-9 rounded border border-outline-variant px-2.5 text-xs"
              />
              <input
                type="number"
                min={0}
                value={newWoEstCost}
                onChange={(e) => setNewWoEstCost(Number(e.target.value))}
                placeholder="Estimasi Biaya (Rp)"
                className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />
              <IdDateTimeInput
                value={newWoWorkDate}
                onChange={setNewWoWorkDate}
                title="Tanggal Masuk / Pekerjaan Bengkel"
                wrapperClassName="w-full"
                className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />
              <input
                type="text"
                value={newWoDesc}
                onChange={(e) => setNewWoDesc(e.target.value)}
                placeholder="Deskripsi kerusakan / servis..."
                className="h-9 rounded border border-outline-variant px-2.5 text-xs md:col-span-2"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowWoForm(false)}
                  className="h-9 rounded border border-outline-variant px-3 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white"
                >
                  Simpan Work Order
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={woStatusFilter}
                  onChange={(e) => {
                    setWoStatusFilter(e.target.value as typeof woStatusFilter);
                    workOrderPager.setPage(1);
                  }}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
                >
                  <option value="all">Semua Status WO</option>
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <IdDateInput
                  value={woDateFrom}
                  onChange={(val) => {
                    setWoDateFrom(val);
                    workOrderPager.setPage(1);
                  }}
                  title="Dari Tanggal"
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                />
                <span className="text-xs text-on-surface-variant">s/d</span>
                <IdDateInput
                  value={woDateTo}
                  onChange={(val) => {
                    setWoDateTo(val);
                    workOrderPager.setPage(1);
                  }}
                  title="Sampai Tanggal"
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                />
                {(woStatusFilter !== 'all' || woSearch !== '' || woDateFrom !== '' || woDateTo !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setWoStatusFilter('all');
                      setWoDateFrom('');
                      setWoDateTo('');
                      setWoSearch('');
                      workOrderPager.setPage(1);
                    }}
                    className="text-xs font-semibold text-secondary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <TableSearchInput
                value={woSearch}
                onChange={(val) => {
                  setWoSearch(val);
                  workOrderPager.setPage(1);
                }}
                placeholder="Cari kode WO, plat, pekerjaan, vendor..."
                className="w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
            <table className="w-full card-table text-left text-sm">
              <thead className="border-b border-surface-container bg-surface-container-low">
                <tr>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode WO</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Unit</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">
                    Tanggal &amp; Downtime
                  </th>
                  <th className="label-caps px-3 py-2.5 text-on-surface-variant">Pekerjaan</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                    Biaya Aktual
                  </th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {loadingQueue && workOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                        Memuat work orders...
                      </span>
                    </td>
                  </tr>
                ) : workOrderPager.paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                      Tidak ada work order yang cocok.
                    </td>
                  </tr>
                ) : (
                  workOrderPager.paginatedItems.map((wo) => (
                  <tr key={wo.id} className="align-middle hover:bg-surface-bright">
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                      {wo.work_order_code}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface">
                      {wo.vehicle?.plate_number}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[11px] text-on-surface">
                      <div>Masuk: {formatAuditDateTime(wo.work_date ?? wo.created_at)}</div>
                      {wo.completed_at ? (
                        <div className="text-[10px] text-[#009668]">
                          Selesai: {formatAuditDateTime(wo.completed_at)}
                          {formatDurationGap(wo.work_date ?? wo.created_at, wo.completed_at)
                            ? ` (${formatDurationGap(wo.work_date ?? wo.created_at, wo.completed_at)})`
                            : ''}
                        </div>
                      ) : (
                        <div className="text-[10px] text-on-surface-variant">
                          PIC: {wo.creator?.name ?? '-'}
                        </div>
                      )}
                    </td>
                    <td className="max-w-xs px-3 py-2.5 text-xs">
                      <div className="font-semibold text-on-surface">{wo.title}</div>
                      {wo.vendor_name && (
                        <div className="text-[11px] text-on-surface-variant">{wo.vendor_name}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={
                          wo.status === 'completed'
                            ? 'active'
                            : wo.status === 'in_progress'
                              ? 'warning'
                              : 'alert'
                        }
                        label={wo.status.replace('_', ' ').toUpperCase()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                      <div>
                        {wo.actual_cost != null
                          ? `Rp ${Number(wo.actual_cost).toLocaleString('id-ID')}`
                          : `Est. Rp ${Number(wo.estimated_cost).toLocaleString('id-ID')}`}
                      </div>
                      {wo.receipt_photo && (
                        <a
                          href={wo.receipt_photo}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] font-semibold text-secondary underline"
                        >
                          Lihat Nota
                        </a>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        {wo.status === 'open' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditWoModal(wo)}
                              title="Edit Work Order"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                            >
                              <Edit3 className="h-3 w-3 text-secondary" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartWorkOrder(wo)}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container"
                            >
                              <Play className="h-3 w-3 text-secondary" /> Kerjakan
                            </button>
                          </>
                        )}
                        {(wo.status === 'open' || wo.status === 'in_progress') && (
                          <button
                            type="button"
                            onClick={() => {
                              setCompleteTarget(wo);
                              setActualCost(Number(wo.estimated_cost) || 0);
                              setVendorName(wo.vendor_name ?? '');
                              setReceiptPhoto('');
                            }}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded bg-primary-slate px-2 py-1 text-[11px] font-semibold text-white hover:bg-primary-container"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Selesaikan
                          </button>
                        )}
                        {wo.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelWoTarget(wo);
                              setCancelWoReason('');
                            }}
                            title="Batalkan Work Order"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-error hover:bg-error-container/40"
                          >
                            <Ban className="h-3 w-3" /> Batal
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
            </div>
            <PaginationBar
              page={workOrderPager.page}
              lastPage={workOrderPager.lastPage}
              perPage={workOrderPager.perPage}
              total={workOrderPager.total}
              from={workOrderPager.from}
              to={workOrderPager.to}
              onPageChange={workOrderPager.setPage}
              onPerPageChange={workOrderPager.setPerPage}
              unitLabel="work order"
            />
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4">
            <FileSearch className="h-5 w-5 text-secondary" />
            <span className="label-caps text-on-surface-variant">Pilih Kendaraan:</span>
            <select
              value={auditVehicleId}
              onChange={(e) => setAuditVehicleId(Number(e.target.value))}
              className="h-9 rounded border border-outline-variant px-3 font-telemetry text-xs"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate_number} — {v.brand} {v.model}
                </option>
              ))}
            </select>
          </div>

          {loadingAudit ? (
            <div className="flex items-center justify-center rounded-lg border border-surface-container bg-surface-container-lowest p-8 text-xs text-on-surface-variant">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-secondary" />
              Memuat riwayat audit unit...
            </div>
          ) : (
            auditData && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
                <h3 className="label-caps mb-3 text-on-surface-variant">
                  Riwayat Inspeksi ({auditData.inspections.length})
                </h3>
                <div className="space-y-2">
                  {auditData.inspections.map((ins) => (
                    <div
                      key={ins.id}
                      onClick={() => setDetailInspection(ins)}
                      className="cursor-pointer rounded border border-surface-container bg-surface-container-low/60 p-2.5 text-xs transition-colors hover:border-secondary/50 hover:bg-surface-container-low"
                    >
                      <div className="flex justify-between font-telemetry font-bold">
                        <span>{ins.inspection_code}</span>
                        <span className="inline-flex items-center gap-1.5">
                          <span>{ins.result.toUpperCase()}</span>
                          <Eye className="h-3 w-3 text-secondary" />
                        </span>
                      </div>
                      <p className="mt-1 text-on-surface-variant">{ins.notes ?? '-'}</p>
                      <p className="mt-1 font-telemetry text-[10px] text-on-surface-variant">
                        Odometer: {ins.odometer.toLocaleString('id-ID')} km •{' '}
                        {formatAuditDateTime(ins.inspected_at ?? ins.created_at)}
                        {ins.inspector ? ` • Inspector: ${ins.inspector.name}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
                <h3 className="label-caps mb-3 text-on-surface-variant">
                  Riwayat Maintenance Work Order ({auditData.work_orders.length})
                </h3>
                <div className="space-y-2">
                  {auditData.work_orders.map((wo) => (
                    <div
                      key={wo.id}
                      className="rounded border border-surface-container bg-surface-container-low/60 p-2.5 text-xs"
                    >
                      <div className="flex justify-between font-telemetry font-bold">
                        <span>{wo.work_order_code}</span>
                        <span>{wo.status.toUpperCase()}</span>
                      </div>
                      <p className="mt-1 font-semibold text-on-surface">{wo.title}</p>
                      <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
                        Vendor: {wo.vendor_name ?? '-'} • Biaya:{' '}
                        {wo.actual_cost != null
                          ? `Rp ${Number(wo.actual_cost).toLocaleString('id-ID')}`
                          : 'Belum selesai'}
                      </p>
                      <p className="mt-0.5 font-telemetry text-[10px] text-on-surface-variant">
                        Masuk: {formatAuditDateTime(wo.work_date ?? wo.created_at)}
                        {wo.completed_at ? ` • Selesai: ${formatAuditDateTime(wo.completed_at)}` : ''}
                        {wo.completer ? ` (${wo.completer.name})` : wo.creator ? ` (${wo.creator.name})` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:col-span-2">
                <h3 className="label-caps mb-3 text-on-surface-variant">
                  Log Transisi Status Armada ({auditData.status_logs.length})
                </h3>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {auditData.status_logs.map((sl) => (
                    <div
                      key={sl.id}
                      className="rounded border border-surface-container bg-surface-container-low/60 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between font-telemetry font-bold text-on-surface">
                        <span>
                          {(sl.previous_status ?? '-').toUpperCase()} → {sl.new_status.toUpperCase()}
                        </span>
                        <span className="text-[10px] font-normal text-on-surface-variant">
                          {formatAuditDateTime(sl.created_at)}
                        </span>
                      </div>
                      <p className="mt-1 text-on-surface-variant">{sl.notes ?? '-'}</p>
                      {sl.creator && (
                        <p className="mt-0.5 font-telemetry text-[10px] text-secondary">
                          Petugas: {sl.creator.name}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            )
          )}
        </div>
      )}

      {/* Complete Work Order Modal -> Triggers Pending Expense to Finance */}
      {completeTarget && (
        <div
          onClick={() => setCompleteTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCompleteWorkOrder}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-secondary" />
                <div>
                  <p className="label-caps text-on-surface-variant">
                    Selesaikan &amp; Ajukan ke Finance
                  </p>
                  <h3 className="font-telemetry text-sm font-bold text-on-surface">
                    {completeTarget.work_order_code}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Biaya Aktual Bengkel (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={actualCost}
                onChange={(e) => setActualCost(Number(e.target.value))}
                required
                className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />
              <p className="mt-1 text-[11px] text-on-surface-variant">
                Nominal akan masuk ke antrean verifikasi Tim Keuangan (`pending_approval`).
              </p>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Bengkel / Vendor
              </label>
              <input
                type="text"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              />
            </div>

            <ImageUploadField
              label="Foto Nota / Struk Bengkel (Opsional)"
              folder="receipts"
              value={receiptPhoto}
              onChange={setReceiptPhoto}
              hint="Upload struk bengkel via drag & drop atau kamera HP"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white"
              >
                Selesaikan Work Order
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Work Order Modal */}
      {editWoTarget && (
        <div
          onClick={() => setEditWoTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditWo}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Edit Work Order (OPEN)</p>
                <h3 className="font-telemetry text-sm font-bold text-on-surface">
                  {editWoTarget.work_order_code} — {editWoTarget.vehicle?.plate_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditWoTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Tipe Pekerjaan</label>
              <select
                value={edWoType}
                onChange={(e) =>
                  setEdWoType(
                    e.target.value as 'routine_service' | 'repair' | 'incident_repair' | 'towing'
                  )
                }
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="routine_service">Servis Berkala</option>
                <option value="repair">Perbaikan Umum</option>
                <option value="incident_repair">Perbaikan Pasca-Insiden</option>
                <option value="towing">Towing / Derek</option>
              </select>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Judul Pekerjaan</label>
              <input
                type="text"
                value={edWoTitle}
                onChange={(e) => setEdWoTitle(e.target.value)}
                required
                minLength={3}
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Bengkel / Vendor</label>
                <input
                  type="text"
                  value={edWoVendor}
                  onChange={(e) => setEdWoVendor(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Estimasi Biaya</label>
                <input
                  type="number"
                  min={0}
                  value={edWoEstCost}
                  onChange={(e) => setEdWoEstCost(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Deskripsi</label>
              <input
                type="text"
                value={edWoDesc}
                onChange={(e) => setEdWoDesc(e.target.value)}
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            {edWoError && <p className="text-xs font-medium text-error">{edWoError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditWoTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingWo}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingWo ? 'Menyimpan...' : 'Simpan Work Order'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Work Order Confirmation Modal */}
      {cancelWoTarget && (
        <div
          onClick={() => setCancelWoTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCancelWo}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-error">Batalkan Work Order</p>
                <h3 className="font-telemetry text-sm font-bold text-on-surface">
                  {cancelWoTarget.work_order_code} — {cancelWoTarget.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelWoTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Pembatalan (Opsional)
              </label>
              <input
                type="text"
                value={cancelWoReason}
                onChange={(e) => setCancelWoReason(e.target.value)}
                placeholder="Contoh: Salah buat WO / digabung dengan WO lain..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelWoTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={cancellingWo}
                className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cancellingWo ? 'Membatalkan...' : 'Konfirmasi Batalkan'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Inspection Detail Modal */}
      <InspectionDetailModal
        inspection={detailInspection}
        relatedWorkOrder={
          detailInspection
            ? (workOrders.find((wo) => wo.inspection_id === detailInspection.id) ??
                auditData?.work_orders.find((wo) => wo.inspection_id === detailInspection.id) ??
                null)
            : null
        }
        onClose={() => setDetailInspection(null)}
      />
    </div>
  );
}
