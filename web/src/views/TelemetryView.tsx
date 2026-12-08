import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Car,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Edit3,
  Gauge,
  MapPin,
  Navigation,
  Pause,
  PauseCircle,
  Play,
  RotateCcw,
  Route,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  LifeBuoy,
  User,
  UserCheck,
  Warehouse,
  X,
} from 'lucide-react';
import {
  api,
  hasAnyPermission,
  type Geofence,
  type UserRole,
  type Vehicle,
  type VehicleAlert,
  type VehicleLocation,
} from '../lib/api';
import { LiveMap } from '../components/LiveMap';
import { StatusChip } from '../components/StatusChip';
import { VehicleStatusBadge } from '../components/VehicleStatusBadge';
import { EngineCutOffModal } from '../components/EngineCutOffModal';

interface TelemetryViewProps {
  vehicles: Vehicle[];
  alerts: VehicleAlert[];
  geofences: Geofence[];
  userRole: UserRole;
  userPermissions?: string[];
  searchQuery: string;
  selectedVehicleId?: number | null;
  onSelectVehicle?: (id: number | null) => void;
  onOpenAlerts: () => void;
  onOpenIncidents: () => void;
  onRefresh: () => void;
}

export function TelemetryView({
  vehicles,
  alerts,
  geofences,
  userRole,
  userPermissions,
  searchQuery,
  selectedVehicleId,
  onSelectVehicle,
  onOpenAlerts,
  onOpenIncidents,
  onRefresh,
}: TelemetryViewProps) {
  const [filter, setFilter] = useState<'all' | 'moving' | 'idle' | 'alert'>('all');
  const [fleetListCollapsed, setFleetListCollapsed] = useState<boolean>(
    () => localStorage.getItem('fleet_telemetry_list_collapsed') === 'true'
  );
  const [internalSelectedId, setInternalSelectedId] = useState<number | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('map');
  const [cutOffTarget, setCutOffTarget] = useState<Vehicle | null>(null);

  // Route Replay state
  const [routePoints, setRoutePoints] = useState<VehicleLocation[]>([]);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeEmptyMsg, setRouteEmptyMsg] = useState('');
  const [replayIndex, setReplayIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);

  // Geofence create & manage state
  const [showFenceForm, setShowFenceForm] = useState(false);
  const [fenceName, setFenceName] = useState('');
  const [fenceLat, setFenceLat] = useState(-6.2088);
  const [fenceLng, setFenceLng] = useState(106.8456);
  const [fenceRadius, setFenceRadius] = useState(15000);
  const [isPickingGeofence, setIsPickingGeofence] = useState(false);
  const [isAdjustingEditOnMap, setIsAdjustingEditOnMap] = useState(false);
  const [focusCoords, setFocusCoords] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null
  );
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<
    Array<{ label: string; sublabel: string; lat: number; lng: number }>
  >([]);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [fenceManagerOpen, setFenceManagerOpen] = useState(false);
  const [editFence, setEditFence] = useState<Geofence | null>(null);
  const [edFenceName, setEdFenceName] = useState('');
  const [edFenceLat, setEdFenceLat] = useState(0);
  const [edFenceLng, setEdFenceLng] = useState(0);
  const [edFenceRadius, setEdFenceRadius] = useState(15000);
  const [edFenceActive, setEdFenceActive] = useState(true);
  const [fenceError, setFenceError] = useState('');

  // 2-second Press-and-Hold state for Hazardous Override
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimerRef = useRef<number | null>(null);

  const canControlOps = hasAnyPermission(
    { role: userRole, permissions: userPermissions },
    ['vehicles.cutoff', 'geofences.manage']
  );
  const activeSelectedId = selectedVehicleId ?? internalSelectedId;

  const selectVehicle = (id: number | null) => {
    setInternalSelectedId(id);
    onSelectVehicle?.(id);
    setRoutePoints([]);
    setRouteEmptyMsg('');
    setIsPlaying(false);
    setReplayIndex(0);
  };

  useEffect(() => {
    if (!isPlaying || routePoints.length <= 1) return;
    const intervalMs = Math.round(1000 / replaySpeed);
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= routePoints.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, replaySpeed, routePoints.length]);

  useEffect(() => {
    localStorage.setItem('fleet_telemetry_list_collapsed', String(fleetListCollapsed));
  }, [fleetListCollapsed]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    };
  }, []);

  // Debounced geocoding search (Photon OpenStreetMap API) for geofence placement
  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 3) {
      setPlaceResults([]);
      setSearchingPlace(false);
      return;
    }
    const controller = new AbortController();
    setSearchingPlace(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lat=-6.2088&lon=106.8456`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error('Geocoding failed');
        const data = (await res.json()) as {
          features?: Array<{
            geometry?: { coordinates?: [number, number] };
            properties?: {
              name?: string;
              street?: string;
              city?: string;
              county?: string;
              state?: string;
              country?: string;
            };
          }>;
        };
        const mapped = (data.features ?? [])
          .filter((f) => f.geometry?.coordinates?.length === 2)
          .map((f) => {
            const [lng, lat] = f.geometry!.coordinates!;
            const p = f.properties ?? {};
            const label = p.name || p.street || p.city || 'Lokasi';
            const sublabel = [p.street, p.city || p.county, p.state, p.country]
              .filter((part, idx, arr) => part && part !== label && arr.indexOf(part) === idx)
              .join(', ');
            return { label, sublabel, lat, lng };
          });
        setPlaceResults(mapped);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setPlaceResults([]);
        }
      } finally {
        setSearchingPlace(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery]);

  const movingCount = vehicles.filter((v) => v.last_speed_kmh >= 5).length;
  const idleCount = vehicles.filter((v) => v.status === 'rented' && v.last_speed_kmh < 5).length;
  const garageCount = vehicles.filter((v) => v.status === 'in_garage').length;

  const filtered = vehicles.filter((v) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      v.plate_number.toLowerCase().includes(q) ||
      v.brand.toLowerCase().includes(q) ||
      v.model.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filter === 'moving') return v.last_speed_kmh >= 5;
    if (filter === 'idle') return v.last_speed_kmh < 5 && v.status !== 'in_garage';
    if (filter === 'alert') return v.engine_cut_off_active || (v.alerts?.length ?? 0) > 0;
    return true;
  });

  const selectedVehicle =
    activeSelectedId != null ? (vehicles.find((v) => v.id === activeSelectedId) ?? null) : null;

  const handleLoadRoute = async () => {
    if (!selectedVehicle) return;
    setLoadingRoute(true);
    setRouteEmptyMsg('');
    try {
      const res = await api.get(`/vehicles/${selectedVehicle.id}/route`);
      const pts: VehicleLocation[] = (res.data.data ?? []).sort(
        (a: VehicleLocation, b: VehicleLocation) =>
          new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime()
      );
      setRoutePoints(pts);
      setReplayIndex(0);
      if (pts.length === 0) {
        setRouteEmptyMsg('Belum ada histori rute GPS untuk unit ini.');
      } else {
        setIsPlaying(true);
      }
    } finally {
      setLoadingRoute(false);
    }
  };

  const openCreateGeofence = () => {
    if (showFenceForm) {
      setShowFenceForm(false);
      setIsPickingGeofence(false);
      return;
    }
    const lat = selectedVehicle?.last_latitude ?? -6.2088;
    const lng = selectedVehicle?.last_longitude ?? 106.8456;
    setFenceLat(lat);
    setFenceLng(lng);
    setPlaceQuery('');
    setPlaceResults([]);
    setShowFenceForm(true);
    setIsPickingGeofence(true);
  };

  const handleSelectPlace = (place: { label: string; lat: number; lng: number }) => {
    const lat = Number(place.lat.toFixed(6));
    const lng = Number(place.lng.toFixed(6));
    if (isAdjustingEditOnMap && editFence) {
      setEdFenceLat(lat);
      setEdFenceLng(lng);
    } else {
      setFenceLat(lat);
      setFenceLng(lng);
      if (!fenceName.trim()) {
        setFenceName(place.label);
      }
    }
    setFocusCoords({ lat, lng, zoom: 14 });
    setPlaceQuery(place.label);
    setPlaceResults([]);
  };

  const handlePickGeofenceLocation = (lat: number, lng: number) => {
    if (isAdjustingEditOnMap && editFence) {
      setEdFenceLat(lat);
      setEdFenceLng(lng);
    } else {
      setFenceLat(lat);
      setFenceLng(lng);
    }
  };

  const handleCreateGeofence = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/geofences', {
      name: fenceName,
      center_lat: fenceLat,
      center_lng: fenceLng,
      radius_meters: fenceRadius,
      is_active: true,
    });
    setFenceName('');
    setPlaceQuery('');
    setPlaceResults([]);
    setShowFenceForm(false);
    setIsPickingGeofence(false);
    onRefresh();
  };

  const openEditGeofence = (g: Geofence) => {
    setEditFence(g);
    setEdFenceName(g.name);
    setEdFenceLat(Number(g.center_lat));
    setEdFenceLng(Number(g.center_lng));
    setEdFenceRadius(Number(g.radius_meters));
    setEdFenceActive(Boolean(g.is_active));
    setFenceError('');
  };

  const handleSaveEditGeofence = async (e: FormEvent) => {
    e.preventDefault();
    if (!editFence) return;
    setFenceError('');
    try {
      await api.patch(`/geofences/${editFence.id}`, {
        name: edFenceName,
        center_lat: edFenceLat,
        center_lng: edFenceLng,
        radius_meters: edFenceRadius,
        is_active: edFenceActive,
      });
      setEditFence(null);
      onRefresh();
    } catch {
      setFenceError('Gagal memperbarui geofence.');
    }
  };

  const handleToggleGeofence = async (g: Geofence) => {
    await api.patch(`/geofences/${g.id}`, { is_active: !g.is_active });
    onRefresh();
  };

  const handleDeleteGeofence = async (id: number) => {
    await api.delete(`/geofences/${id}`);
    if (editFence?.id === id) setEditFence(null);
    onRefresh();
  };

  const startHoldCutOff = (vehicle: Vehicle) => {
    if (vehicle.engine_cut_off_active) {
      setCutOffTarget(vehicle);
      return;
    }
    const start = Date.now();
    holdTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / 2000) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
        setHoldProgress(0);
        setCutOffTarget(vehicle);
      }
    }, 50);
  };

  const cancelHoldCutOff = () => {
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldProgress(0);
  };

  return (
    <div className="flex flex-col p-2 lg:p-6">
      {/* Top 5-Column Telemetry Metrics Bar */}
      <section className="grid grid-cols-2 gap-2 border-b border-surface-container bg-surface-container-low p-2 md:grid-cols-5">
        <div className="flex flex-col rounded bg-surface-container-lowest p-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="label-caps text-on-surface-variant">Total Armada</span>
            <Car className="h-4 w-4 text-secondary" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-telemetry text-xl font-bold text-on-surface">{vehicles.length}</span>
            <span className="label-caps text-on-surface-variant">UNIT</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-telemetry text-[11px] text-on-surface-variant">
              {geofences.filter((g) => g.is_active).length} Active Geofences
            </span>
            {canControlOps && (
              <button
                type="button"
                onClick={() => setFenceManagerOpen(true)}
                className="font-telemetry text-[10px] font-semibold text-secondary underline"
              >
                Kelola
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col rounded bg-surface-container-lowest p-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="label-caps text-on-surface-variant">Bergerak (Live)</span>
            <Navigation className="h-4 w-4 text-on-tertiary-container" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-telemetry text-xl font-bold text-on-tertiary-container">
              {movingCount}
            </span>
            <span className="label-caps text-on-surface-variant">UNIT</span>
          </div>
          <span className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Speed ≥ 5 km/h
          </span>
        </div>

        <div className="flex flex-col rounded bg-surface-container-lowest p-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="label-caps text-on-surface-variant">Parkir / Idle</span>
            <PauseCircle className="h-4 w-4 text-secondary-container" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-telemetry text-xl font-bold text-on-surface">{idleCount}</span>
            <span className="label-caps text-on-surface-variant">UNIT</span>
          </div>
          <span className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Rented Standby (&lt; 5 km/h)
          </span>
        </div>

        <div className="flex flex-col rounded bg-surface-container-lowest p-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="label-caps text-on-surface-variant">Di Garasi Depo</span>
            <Warehouse className="h-4 w-4 text-outline" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-telemetry text-xl font-bold text-on-surface">{garageCount}</span>
            <span className="label-caps text-on-surface-variant">UNIT</span>
          </div>
          <span className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Maintenance / Inspeksi
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAlerts}
          className="col-span-2 flex flex-col rounded bg-error-container p-2.5 text-left text-on-error-container shadow-sm transition-opacity hover:opacity-90 md:col-span-1"
        >
          <div className="flex items-center justify-between">
            <span className="label-caps">Anomali Terdeteksi</span>
            <AlertTriangle className="h-4 w-4 text-error animate-pulse" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-telemetry text-xl font-bold text-error">{alerts.length}</span>
            <span className="label-caps">Alert Aktif</span>
          </div>
          <span className="mt-1 font-telemetry text-[11px] font-semibold underline">
            Buka Security Drawer →
          </span>
        </button>
      </section>

      {/* Mobile compact unit strip + view switcher (Map visible by default) */}
      <div
        className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 flex flex-col gap-1.5 border-b border-surface-container bg-surface/95 p-2 backdrop-blur lg:hidden"
        aria-label="Navigasi unit mobile"
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap">
            {(
              [
                ['all', `All (${vehicles.length})`],
                ['moving', `Live (${movingCount})`],
                ['idle', 'Idle'],
                ['alert', `Alert (${alerts.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`label-caps shrink-0 rounded px-2 py-1 text-[10px] transition-colors ${
                  filter === key
                    ? 'bg-primary-container text-on-primary'
                    : key === 'alert'
                      ? 'bg-surface-container text-error'
                      : 'bg-surface-container text-on-surface-variant'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setMobileView((v) => (v === 'map' ? 'list' : 'map'))}
            className="shrink-0 rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-[11px] font-semibold text-on-surface"
          >
            {mobileView === 'map' ? 'List Lengkap' : 'Lihat Peta'}
          </button>
        </div>

        {mobileView === 'map' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {filtered.map((v) => {
              const isSelected = selectedVehicle?.id === v.id;
              const hasAlert = v.engine_cut_off_active || (v.alerts?.length ?? 0) > 0;
              const dotColor = hasAlert
                ? 'bg-error'
                : v.last_speed_kmh >= 5
                  ? 'bg-on-tertiary-container'
                  : v.status === 'in_garage'
                    ? 'bg-outline-variant'
                    : 'bg-secondary';
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => selectVehicle(v.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-telemetry text-[11px] font-bold transition-colors ${
                    isSelected
                      ? 'border-secondary bg-secondary/10 text-secondary'
                      : 'border-outline-variant/60 bg-surface-container-lowest text-on-surface'
                  }`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                  <span>{v.plate_number}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3-Column Split Telemetry Deck */}
      <div className="flex flex-col overflow-hidden bg-surface lg:h-[calc(100vh-11.5rem)] lg:flex-row">
        {/* Left Column: Live Fleet Stream (Collapsible) */}
        <div
          className={`flex shrink-0 flex-col border-r border-surface-container bg-surface-container-low transition-all duration-200 ${
            fleetListCollapsed ? 'w-full lg:w-28' : 'w-full lg:w-72'
          } ${mobileView === 'map' ? 'hidden lg:flex' : 'flex'}`}
        >
          <div
            className={`flex items-center border-b border-surface-container bg-surface-container-lowest p-1.5 ${
              fleetListCollapsed ? 'justify-center' : 'justify-between gap-1'
            }`}
          >
            {!fleetListCollapsed && (
              <div className="flex flex-wrap items-center gap-0.5">
                {(
                  [
                    ['all', `All (${vehicles.length})`],
                    ['moving', `Live (${movingCount})`],
                    ['idle', 'Idle'],
                    ['alert', `Alert (${alerts.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`label-caps rounded px-1.5 py-1 text-[10px] transition-colors ${
                      filter === key
                        ? 'bg-primary-container text-on-primary'
                        : key === 'alert'
                          ? 'text-error hover:bg-error-container'
                          : 'text-on-surface-variant hover:bg-surface-container'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setFleetListCollapsed((c) => !c)}
              title={fleetListCollapsed ? 'Expand Fleet List' : 'Collapse Fleet List'}
              aria-label={fleetListCollapsed ? 'Expand Fleet List' : 'Collapse Fleet List'}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
            >
              {fleetListCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-1.5">
            {filtered.map((v) => {
              const isSelected = selectedVehicle?.id === v.id;
              const hasAlert = v.engine_cut_off_active || (v.alerts?.length ?? 0) > 0;
              const borderClass = hasAlert
                ? 'border-l-error bg-error-container/25'
                : v.last_speed_kmh >= 5
                  ? 'border-l-secondary bg-surface-container-lowest'
                  : v.status === 'in_garage'
                    ? 'border-l-outline-variant bg-surface-container-lowest'
                    : 'border-l-secondary-container bg-surface-container-lowest';

              if (fleetListCollapsed) {
                const dotColor = hasAlert
                  ? 'bg-error'
                  : v.last_speed_kmh >= 5
                    ? 'bg-on-tertiary-container'
                    : v.status === 'in_garage'
                      ? 'bg-outline-variant'
                      : 'bg-secondary';
                return (
                  <button
                    key={v.id}
                    type="button"
                    title={`${v.plate_number} • ${v.brand} ${v.model} (${v.last_speed_kmh} km/h)`}
                    onClick={() => selectVehicle(v.id)}
                    className={`flex items-center justify-center gap-1.5 rounded bg-surface-container-lowest px-1.5 py-2 shadow-sm transition-colors hover:bg-surface-bright ${
                      isSelected ? 'ring-1 ring-secondary' : ''
                    }`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                    <span className="truncate font-telemetry text-[11px] font-bold text-on-surface">
                      {v.plate_number}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => selectVehicle(v.id)}
                  className={`flex w-full flex-col gap-1 rounded border-l-4 p-2 text-left shadow-sm transition-colors hover:bg-surface-bright ${borderClass} ${
                    isSelected ? 'ring-1 ring-secondary' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-telemetry text-[13px] font-bold text-on-surface">
                      {v.plate_number}
                    </span>
                    <VehicleStatusBadge vehicle={v} showTelemetry />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium text-on-surface">
                      {v.brand} {v.model}
                    </span>
                    <span className="shrink-0 font-telemetry text-[11px] text-on-surface-variant">
                      {v.device_imei ? `...${v.device_imei.slice(-4)}` : 'No GPS'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center Column: Interactive Map */}
        <div
          className={`relative min-w-0 flex-1 bg-surface-container-highest ${
            mobileView === 'list' ? 'hidden lg:block' : 'block'
          }`}
        >
          <LiveMap
            vehicles={vehicles}
            selectedVehicle={selectedVehicle}
            onSelectVehicle={(v) => selectVehicle(v.id)}
            geofences={geofences}
            routePoints={routePoints}
            activeReplayIndex={routePoints.length > 0 ? replayIndex : null}
            draftGeofence={
              isAdjustingEditOnMap && editFence
                ? {
                    lat: edFenceLat,
                    lng: edFenceLng,
                    radiusMeters: edFenceRadius,
                    name: edFenceName,
                  }
                : showFenceForm
                  ? {
                      lat: fenceLat,
                      lng: fenceLng,
                      radiusMeters: fenceRadius,
                      name: fenceName,
                    }
                  : null
            }
            isPickingGeofence={isPickingGeofence || isAdjustingEditOnMap}
            onPickGeofenceLocation={handlePickGeofenceLocation}
            focusCoords={focusCoords}
          />

          {isAdjustingEditOnMap && editFence && (
            <div className="absolute bottom-12 left-1/2 z-[400] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-secondary/40 bg-surface-container-lowest/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
              <span className="font-semibold text-on-surface">
                Edit: {edFenceName} ({edFenceLat.toFixed(5)}, {edFenceLng.toFixed(5)})
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsAdjustingEditOnMap(false);
                  setFenceManagerOpen(true);
                }}
                className="rounded bg-secondary px-2.5 py-1 font-semibold text-white"
              >
                Selesai &amp; Kembali
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Telemetry Inspector (Bottom sheet on mobile, side panel on desktop) */}
        {selectedVehicle && (
          <div className="fixed inset-x-0 bottom-0 top-auto z-[950] flex max-h-[82dvh] w-full shrink-0 flex-col overflow-y-auto rounded-t-2xl border-t border-outline-variant/50 bg-surface-container-lowest pb-[env(safe-area-inset-bottom)] shadow-2xl lg:static lg:inset-auto lg:z-auto lg:max-h-none lg:w-96 lg:rounded-none lg:border-t-0 lg:border-l lg:border-surface-container lg:pb-0">
            <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-outline-variant/60 lg:hidden" />
            <div className="flex items-center justify-between border-b border-surface-container bg-surface-container-low p-3">
              <div>
                <span className="label-caps text-on-surface-variant">Telemetry Inspector</span>
                <h3 className="text-base font-bold text-on-surface">
                  {selectedVehicle.brand} {selectedVehicle.model}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <StatusChip variant="active" label="LIVE SYNC" pulse />
                <button
                  type="button"
                  onClick={() => selectVehicle(null)}
                  title="Tutup Inspector"
                  aria-label="Tutup Inspector"
                  className="rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

              <div className="flex flex-col gap-3 p-3">
                <div className="flex items-center justify-between rounded bg-surface-container-low p-2.5">
                  <div>
                    <p className="font-telemetry text-lg font-bold text-on-surface">
                      {selectedVehicle.plate_number}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Status: <strong className="uppercase">{selectedVehicle.status}</strong>
                    </p>
                  </div>
                  <StatusChip variant="encrypted" label="AES-256" />
                </div>

                {/* Active Driver / User Panel */}
                <div className="flex items-center gap-3 rounded border border-surface-container bg-surface-container-low p-2.5">
                  {selectedVehicle.active_rental ? (
                    selectedVehicle.active_rental.with_driver &&
                    selectedVehicle.active_rental.driver ? (
                      <>
                        {selectedVehicle.active_rental.driver.photo_url ? (
                          <img
                            src={selectedVehicle.active_rental.driver.photo_url}
                            alt={selectedVehicle.active_rental.driver.name}
                            className="h-12 w-12 shrink-0 rounded-full border border-outline-variant object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-container font-telemetry text-sm font-bold text-white">
                            {selectedVehicle.active_rental.driver.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((w) => w[0])
                              .join('')
                              .toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="label-caps text-on-surface-variant">
                              Pengemudi Bertugas
                            </span>
                            <UserCheck className="h-3.5 w-3.5 text-secondary" />
                          </div>
                          <p className="truncate text-sm font-bold text-on-surface">
                            {selectedVehicle.active_rental.driver.name}
                          </p>
                          <p className="truncate font-telemetry text-[11px] text-on-surface-variant">
                            {selectedVehicle.active_rental.driver.driver_code} •{' '}
                            {selectedVehicle.active_rental.driver.employment_type === 'permanent'
                              ? 'Supir Tetap'
                              : 'Freelance'}{' '}
                            • {selectedVehicle.active_rental.rental_code}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-container font-telemetry text-sm font-bold text-on-surface">
                          <User className="h-5 w-5 text-secondary" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="label-caps text-on-surface-variant">
                            Pengemudi (Lepas Kunci)
                          </span>
                          <p className="truncate text-sm font-bold text-on-surface">
                            {selectedVehicle.active_rental.customer_name}
                          </p>
                          <p className="truncate font-telemetry text-[11px] text-on-surface-variant">
                            Kontrak {selectedVehicle.active_rental.rental_code} •{' '}
                            {selectedVehicle.active_rental.service_package ?? 'standard'}
                          </p>
                        </div>
                      </>
                    )
                  ) : (
                    <>
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                        <User className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="label-caps text-on-surface-variant">Pengemudi Aktif</span>
                        <p className="text-xs text-on-surface-variant">
                          Unit sedang tidak digunakan ({selectedVehicle.status})
                        </p>
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded bg-surface-container-low p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="label-caps text-on-surface-variant">Speed</span>
                      <Gauge className="h-4 w-4 text-secondary" />
                    </div>
                    <p className="mt-1 font-telemetry text-xl font-bold text-on-surface">
                      {selectedVehicle.last_speed_kmh} <span className="text-xs">km/h</span>
                    </p>
                  </div>

                  <div className="rounded bg-surface-container-low p-2.5">
                    <span className="label-caps text-on-surface-variant">Cut-Off State</span>
                    <p
                      className={`mt-1 font-telemetry text-sm font-bold ${
                        selectedVehicle.engine_cut_off_active
                          ? 'text-error'
                          : 'text-on-tertiary-container'
                      }`}
                    >
                      {selectedVehicle.engine_cut_off_active
                        ? 'IMMOBILIZED'
                        : selectedVehicle.engine_cut_off_mode === 'arm_standby'
                          ? 'ARMED STANDBY'
                          : 'NORMAL'}
                    </p>
                  </div>
                </div>

                <div className="rounded bg-surface-container-low p-2.5">
                  <span className="label-caps text-on-surface-variant">Last GPS Coordinates</span>
                  <p className="mt-1 font-telemetry text-xs font-medium text-on-surface">
                    {selectedVehicle.last_latitude != null && selectedVehicle.last_longitude != null
                      ? `${selectedVehicle.last_latitude}, ${selectedVehicle.last_longitude}`
                      : 'Belum ada data koordinat'}
                  </p>
                </div>

                {/* Route Replay & Geofence Controls */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={loadingRoute}
                    onClick={
                      routePoints.length > 0
                        ? () => {
                            setIsPlaying(false);
                            setRoutePoints([]);
                            setReplayIndex(0);
                          }
                        : handleLoadRoute
                    }
                    className="flex items-center justify-center gap-1.5 rounded border border-outline-variant px-2.5 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                  >
                    {routePoints.length > 0 ? (
                      <>
                        <X className="h-3.5 w-3.5" /> Tutup Replay
                      </>
                    ) : (
                      <>
                        <Route className="h-3.5 w-3.5 text-secondary" />{' '}
                        {loadingRoute ? 'Memuat...' : 'Route Replay'}
                      </>
                    )}
                  </button>

                  {canControlOps && (
                    <button
                      type="button"
                      onClick={openCreateGeofence}
                      className={`flex items-center justify-center gap-1.5 rounded border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        showFenceForm
                          ? 'border-secondary bg-secondary-fixed/50 text-on-secondary-container'
                          : 'border-outline-variant text-on-surface hover:border-secondary hover:bg-secondary-fixed/30'
                      }`}
                    >
                      <Shield className="h-3.5 w-3.5 text-secondary" /> + Geofence
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onOpenIncidents}
                  className="flex w-full items-center justify-center gap-1.5 rounded border border-outline-variant px-2.5 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container"
                >
                  <LifeBuoy className="h-3.5 w-3.5 text-error" /> Lapor / Kelola Insiden Perjalanan
                </button>

                {routeEmptyMsg && (
                  <p className="rounded bg-surface-container-low px-2.5 py-1.5 text-xs text-on-surface-variant">
                    {routeEmptyMsg}
                  </p>
                )}

                {routePoints.length > 0 && (() => {
                  const frame = routePoints[Math.min(replayIndex, routePoints.length - 1)];
                  return (
                    <div className="space-y-2 rounded border border-secondary/30 bg-surface-container-low p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="label-caps text-secondary">Route Replay Player</span>
                        <div className="flex items-center gap-1">
                          {([1, 2, 4] as const).map((spd) => (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => setReplaySpeed(spd)}
                              className={`rounded px-1.5 py-0.5 font-telemetry text-[10px] font-bold ${
                                replaySpeed === spd
                                  ? 'bg-primary-container text-white'
                                  : 'bg-surface-container text-on-surface-variant'
                              }`}
                            >
                              {spd}x
                            </button>
                          ))}
                        </div>
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, routePoints.length - 1)}
                        value={replayIndex}
                        onChange={(e) => {
                          setIsPlaying(false);
                          setReplayIndex(Number(e.target.value));
                        }}
                        className="w-full accent-secondary"
                      />

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (replayIndex >= routePoints.length - 1) setReplayIndex(0);
                              setIsPlaying((p) => !p);
                            }}
                            className="inline-flex items-center gap-1 rounded bg-primary-slate px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            {isPlaying ? (
                              <>
                                <Pause className="h-3 w-3" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" /> Play
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsPlaying(false);
                              setReplayIndex(0);
                            }}
                            title="Reset"
                            className="rounded border border-outline-variant p-1 text-on-surface hover:bg-surface-container"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="text-right font-telemetry text-[11px] text-on-surface">
                          <div>{new Date(frame.recorded_at).toLocaleTimeString('id-ID')}</div>
                          <div className="text-on-surface-variant">
                            {frame.speed_kmh} km/h • {frame.battery_voltage ?? '-'}V •{' '}
                            {frame.ignition ? 'ACC ON' : 'OFF'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {showFenceForm && canControlOps && (
                  <form
                    onSubmit={handleCreateGeofence}
                    className="space-y-2.5 rounded border border-secondary/30 bg-surface-container-low p-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="label-caps text-on-surface-variant">
                        Tambah Geofence Interaktif
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowFenceForm(false);
                          setIsPickingGeofence(false);
                        }}
                        className="rounded p-0.5 text-on-surface-variant hover:bg-surface-container"
                        title="Tutup Form"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Pencarian Alamat / Nama Tempat */}
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-on-surface-variant" />
                      <input
                        type="text"
                        placeholder="Cari alamat / lokasi (mis: Bandara Soetta)..."
                        value={placeQuery}
                        onChange={(e) => setPlaceQuery(e.target.value)}
                        className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest pl-7 pr-2 text-xs text-on-surface"
                      />
                      {searchingPlace && (
                        <span className="absolute right-2 top-2 text-[10px] text-on-surface-variant">
                          Mencari...
                        </span>
                      )}
                      {placeResults.length > 0 && (
                        <div className="absolute left-0 right-0 top-9 z-20 max-h-44 overflow-y-auto rounded border border-outline-variant bg-surface-container-lowest shadow-lg">
                          {placeResults.map((place, idx) => (
                            <button
                              key={`${place.lat}-${place.lng}-${idx}`}
                              type="button"
                              onClick={() => handleSelectPlace(place)}
                              className="flex w-full items-start gap-2 border-b border-surface-container px-2.5 py-1.5 text-left text-xs last:border-b-0 hover:bg-secondary-fixed/30"
                            >
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-on-surface">
                                  {place.label}
                                </span>
                                {place.sublabel && (
                                  <span className="block truncate text-[10px] text-on-surface-variant">
                                    {place.sublabel}
                                  </span>
                                )}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quick Actions: Pilih di Peta / Posisi Unit */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsPickingGeofence((p) => !p)}
                        className={`flex items-center justify-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                          isPickingGeofence
                            ? 'border-secondary bg-secondary text-white'
                            : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container'
                        }`}
                      >
                        <Crosshair className="h-3 w-3" />
                        {isPickingGeofence ? 'Mode Klik Aktif' : 'Pilih di Peta'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const lat = selectedVehicle?.last_latitude ?? -6.2088;
                          const lng = selectedVehicle?.last_longitude ?? 106.8456;
                          setFenceLat(lat);
                          setFenceLng(lng);
                          setFocusCoords({ lat, lng, zoom: 13 });
                        }}
                        className="flex items-center justify-center gap-1 rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-container"
                      >
                        <Navigation className="h-3 w-3 text-secondary" />
                        Posisi Unit
                      </button>
                    </div>

                    {/* Koordinat Terpilih (Read-Only) */}
                    <div className="flex items-center justify-between rounded bg-surface-container px-2 py-1 font-telemetry text-[11px] text-on-surface-variant">
                      <span>Pusat Zona:</span>
                      <span className="font-semibold text-on-surface">
                        {fenceLat.toFixed(5)}, {fenceLng.toFixed(5)}
                      </span>
                    </div>

                    <input
                      type="text"
                      placeholder="Nama Zona (mis: Jabodetabek)"
                      value={fenceName}
                      onChange={(e) => setFenceName(e.target.value)}
                      required
                      className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs"
                    />

                    {/* Radius Slider + Preset + Input */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-on-surface-variant">Radius Zona</span>
                        <span className="font-telemetry font-semibold text-on-surface">
                          {(fenceRadius / 1000).toFixed(1)} km ({fenceRadius.toLocaleString('id-ID')} m)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={500}
                        max={50000}
                        step={500}
                        value={Math.min(50000, fenceRadius)}
                        onChange={(e) => setFenceRadius(Number(e.target.value))}
                        className="w-full accent-secondary"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[500, 1000, 5000, 15000, 25000].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setFenceRadius(preset)}
                            className={`rounded px-1.5 py-0.5 font-telemetry text-[10px] font-semibold ${
                              fenceRadius === preset
                                ? 'bg-secondary text-white'
                                : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container'
                            }`}
                          >
                            {preset >= 1000 ? `${preset / 1000}km` : `${preset}m`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={500}
                        step={500}
                        value={fenceRadius}
                        onChange={(e) => setFenceRadius(Number(e.target.value))}
                        className="h-8 flex-1 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs"
                        title="Radius (meter)"
                      />
                      <button
                        type="submit"
                        className="h-8 rounded bg-primary-slate px-3 text-xs font-semibold text-white hover:bg-primary-slate/90"
                      >
                        Simpan
                      </button>
                    </div>
                  </form>
                )}

                {/* Hazardous Override Button (2-Second Press-and-Hold) */}
                {canControlOps && (
                  <button
                    type="button"
                    onMouseDown={() => startHoldCutOff(selectedVehicle)}
                    onMouseUp={cancelHoldCutOff}
                    onMouseLeave={cancelHoldCutOff}
                    onTouchStart={() => startHoldCutOff(selectedVehicle)}
                    onTouchEnd={cancelHoldCutOff}
                    className={`relative mt-1 flex w-full items-center justify-center gap-2 overflow-hidden rounded border px-3 py-2.5 text-xs font-bold transition-colors ${
                      selectedVehicle.engine_cut_off_active
                        ? 'border-on-tertiary-container bg-[#ECFDF5] text-on-tertiary-container hover:bg-[#D1FAE5]'
                        : 'border-error bg-error-container/40 text-error hover:bg-error-container'
                    }`}
                  >
                    {holdProgress > 0 && (
                      <span
                        className="absolute inset-y-0 left-0 bg-error/25 transition-none"
                        style={{ width: `${holdProgress}%` }}
                      />
                    )}
                    <ShieldAlert className="relative z-10 h-4 w-4" />
                    <span className="relative z-10">
                      {selectedVehicle.engine_cut_off_active
                        ? 'Restore Engine Power'
                        : holdProgress > 0
                          ? 'Tahan 2 Detik untuk Konfirmasi...'
                          : 'Tahan 2 Detik: Remote Engine Cut-Off'}
                    </span>
                  </button>
                )}
              </div>
          </div>
        )}
      </div>

      {cutOffTarget && (
        <EngineCutOffModal
          vehicle={cutOffTarget}
          onClose={() => setCutOffTarget(null)}
          onSuccess={onRefresh}
        />
      )}

      {fenceManagerOpen && (
        <div
          onClick={() => setFenceManagerOpen(false)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Telemetry Boundary Zones</p>
                <h3 className="text-base font-bold text-on-surface">
                  Kelola Zona Geofence ({geofences.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFenceManagerOpen(false)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editFence && (
              <form
                onSubmit={handleSaveEditGeofence}
                className="grid grid-cols-1 gap-2.5 rounded-lg border border-secondary/30 bg-surface-container-low p-3 sm:grid-cols-2"
              >
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">Nama Zona</label>
                  <input
                    type="text"
                    value={edFenceName}
                    onChange={(e) => setEdFenceName(e.target.value)}
                    required
                    className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
                  />
                </div>
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">Radius (meter)</label>
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={edFenceRadius}
                    onChange={(e) => setEdFenceRadius(Number(e.target.value))}
                    required
                    className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">Center Lat</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={edFenceLat}
                    onChange={(e) => setEdFenceLat(Number(e.target.value))}
                    required
                    className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">Center Lng</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={edFenceLng}
                    onChange={(e) => setEdFenceLng(Number(e.target.value))}
                    required
                    className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-on-surface">
                  <input
                    type="checkbox"
                    checked={edFenceActive}
                    onChange={(e) => setEdFenceActive(e.target.checked)}
                  />
                  Zona Aktif Memicu Alert
                </label>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdjustingEditOnMap(true);
                      setFenceManagerOpen(false);
                      setFocusCoords({ lat: edFenceLat, lng: edFenceLng, zoom: 13 });
                    }}
                    className="flex h-8 items-center gap-1 rounded border border-secondary/50 bg-secondary-fixed/30 px-3 text-xs font-semibold text-secondary"
                  >
                    <Crosshair className="h-3.5 w-3.5" /> Sesuaikan di Peta
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditFence(null);
                      setIsAdjustingEditOnMap(false);
                    }}
                    className="h-8 rounded border border-outline-variant px-3 text-xs font-semibold text-on-surface"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="h-8 rounded bg-secondary px-3 text-xs font-semibold text-white"
                  >
                    Simpan Zona
                  </button>
                </div>
                {fenceError && <p className="col-span-full text-xs text-error">{fenceError}</p>}
              </form>
            )}

            <div className="overflow-x-auto rounded-lg border border-surface-container">
              <table className="w-full card-table text-left text-xs">
                <thead className="border-b border-surface-container bg-surface-container-low">
                  <tr>
                    <th className="label-caps px-3 py-2 text-on-surface-variant">Zona</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Koordinat</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-right text-on-surface-variant">Radius</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Status</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-right text-on-surface-variant">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {geofences.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-on-surface-variant">
                        Belum ada zona geofence. Pilih unit lalu klik "+ Geofence" di panel kanan.
                      </td>
                    </tr>
                  ) : (
                    geofences.map((g) => (
                      <tr key={g.id} className="align-middle hover:bg-surface-bright">
                        <td className="px-3 py-2 font-semibold text-on-surface">{g.name}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-telemetry text-on-surface-variant">
                          {Number(g.center_lat).toFixed(4)}, {Number(g.center_lng).toFixed(4)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-telemetry text-on-surface">
                          {(g.radius_meters / 1000).toFixed(1)} km
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <button
                            type="button"
                            onClick={() => handleToggleGeofence(g)}
                            title="Klik untuk aktif/nonaktifkan zona"
                          >
                            <StatusChip
                              variant={g.is_active ? 'active' : 'idle'}
                              label={g.is_active ? 'AKTIF' : 'NONAKTIF'}
                            />
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditGeofence(g)}
                              className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-on-surface hover:border-secondary"
                            >
                              <Edit3 className="h-3 w-3 text-secondary" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGeofence(g.id)}
                              className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-error hover:bg-error-container/40"
                            >
                              <Trash2 className="h-3 w-3" /> Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
