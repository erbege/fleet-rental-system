import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, LocateFixed, Shield } from 'lucide-react';
import type { Geofence, Vehicle, VehicleLocation } from '../lib/api';

export interface DraftGeofence {
  lat: number;
  lng: number;
  radiusMeters: number;
  name?: string;
}

interface LiveMapProps {
  vehicles: Vehicle[];
  selectedVehicle: Vehicle | null;
  onSelectVehicle: (vehicle: Vehicle) => void;
  geofences?: Geofence[];
  routePoints?: VehicleLocation[];
  activeReplayIndex?: number | null;
  draftGeofence?: DraftGeofence | null;
  isPickingGeofence?: boolean;
  onPickGeofenceLocation?: (lat: number, lng: number) => void;
  focusCoords?: { lat: number; lng: number; zoom?: number } | null;
}

export function LiveMap({
  vehicles,
  selectedVehicle,
  onSelectVehicle,
  geofences = [],
  routePoints = [],
  activeReplayIndex = null,
  draftGeofence = null,
  isPickingGeofence = false,
  onPickGeofenceLocation,
  focusCoords = null,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const geofenceLayerRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const replayMarkerLayerRef = useRef<L.LayerGroup | null>(null);
  const pickingRef = useRef(isPickingGeofence);
  const onPickRef = useRef(onPickGeofenceLocation);
  const [showGeofences, setShowGeofences] = useState(true);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number }>({
    lat: -6.2088,
    lng: 106.8456,
  });
  const [mapZoom, setMapZoom] = useState<number>(11);
  const [crsMode, setCrsMode] = useState<'EPSG:4326' | 'EPSG:3857'>('EPSG:4326');

  useEffect(() => {
    pickingRef.current = isPickingGeofence;
  }, [isPickingGeofence]);

  useEffect(() => {
    onPickRef.current = onPickGeofenceLocation;
  }, [onPickGeofenceLocation]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, { zoomControl: true }).setView([-6.2088, 106.8456], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    geofenceLayerRef.current = L.layerGroup().addTo(map);
    draftLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    replayMarkerLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const syncFromCenter = () => {
      const center = map.getCenter();
      setCursorCoords({ lat: center.lat, lng: center.lng });
      setMapZoom(map.getZoom());
    };

    const handleMouseMove = (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
    };

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (!pickingRef.current) return;
      onPickRef.current?.(
        Number(e.latlng.lat.toFixed(6)),
        Number(e.latlng.lng.toFixed(6))
      );
    };

    map.on('mousemove', handleMouseMove);
    map.on('mouseout', syncFromCenter);
    map.on('move', syncFromCenter);
    map.on('zoomend', syncFromCenter);
    map.on('click', handleMapClick);
    syncFromCenter();

    const syncSize = () => {
      mapRef.current?.invalidateSize({ animate: false, pan: false });
    };
    window.requestAnimationFrame(syncSize);
    const initTimer = window.setTimeout(syncSize, 150);

    let resizeTimer: number | null = null;
    const observer = new ResizeObserver(() => {
      syncSize();
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(syncSize, 240);
    });
    observer.observe(containerRef.current);

    return () => {
      window.clearTimeout(initTimer);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      map.off('mousemove', handleMouseMove);
      map.off('mouseout', syncFromCenter);
      map.off('move', syncFromCenter);
      map.off('zoomend', syncFromCenter);
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Paksa Leaflet redraw saat mode pick geofence aktif/non-aktif
  // sehingga tile dan overlay tidak hilang saat overlay tooltip muncul/hilang
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.invalidateSize({ animate: false, pan: false });
  }, [isPickingGeofence]);

  // Render vehicle markers
  useEffect(() => {
    if (!markersRef.current) return;
    markersRef.current.clearLayers();

    vehicles.forEach((v) => {
      if (v.last_latitude == null || v.last_longitude == null) return;
      const isSelected = selectedVehicle?.id === v.id;
      const color = v.engine_cut_off_active
        ? '#BA1A1A'
        : v.status === 'rented'
          ? '#006591'
          : v.status === 'available'
            ? '#009668'
            : '#64748B';

      const marker = L.circleMarker([v.last_latitude, v.last_longitude], {
        radius: isSelected ? 11 : 8,
        color: isSelected ? '#0F172A' : color,
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.9,
      }).bindPopup(
        `<div style="font-family: 'JetBrains Mono', monospace; font-size: 12px;">
          <strong>${v.plate_number}</strong><br/>
          ${v.brand} ${v.model}<br/>
          Speed: ${v.last_speed_kmh} km/h
        </div>`
      );

      marker.on('click', () => onSelectVehicle(v));
      marker.addTo(markersRef.current!);
    });
  }, [vehicles, selectedVehicle, onSelectVehicle]);

  // Render Geofence circles
  useEffect(() => {
    if (!geofenceLayerRef.current) return;
    geofenceLayerRef.current.clearLayers();
    if (!showGeofences) return;

    geofences
      .filter((g) => g.is_active)
      .forEach((g) => {
        L.circle([g.center_lat, g.center_lng], {
          radius: g.radius_meters,
          color: '#006591',
          weight: 1.8,
          dashArray: '6 4',
          fillColor: '#006591',
          fillOpacity: 0.06,
        })
          .bindTooltip(`${g.name} (${(g.radius_meters / 1000).toFixed(1)} km)`, {
            sticky: true,
          })
          .addTo(geofenceLayerRef.current!);
      });
  }, [geofences, showGeofences]);

  // Render interactive Draft Geofence preview circle + draggable center pin
  useEffect(() => {
    if (!draftLayerRef.current) return;
    draftLayerRef.current.clearLayers();
    if (!draftGeofence) return;

    const previewCircle = L.circle([draftGeofence.lat, draftGeofence.lng], {
      radius: draftGeofence.radiusMeters,
      color: '#0EA5E9',
      weight: 2.5,
      dashArray: '6 4',
      fillColor: '#39B8FD',
      fillOpacity: 0.16,
    }).addTo(draftLayerRef.current);

    const pinIcon = L.divIcon({
      className: '',
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0EA5E9;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.4);cursor:grab;"></div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11],
    });

    const pinMarker = L.marker([draftGeofence.lat, draftGeofence.lng], {
      draggable: true,
      icon: pinIcon,
      zIndexOffset: 1000,
    })
      .bindTooltip(
        `${draftGeofence.name?.trim() || 'Zona Baru'} (${(draftGeofence.radiusMeters / 1000).toFixed(2)} km) — Geser pin`,
        { direction: 'top', offset: [0, -10] }
      )
      .addTo(draftLayerRef.current);

    pinMarker.on('drag', () => {
      const pos = pinMarker.getLatLng();
      previewCircle.setLatLng(pos);
    });

    pinMarker.on('dragend', () => {
      const pos = pinMarker.getLatLng();
      onPickRef.current?.(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
    });
  }, [draftGeofence]);

  // Fly to focused coordinates (e.g. from address search or recenter button)
  useEffect(() => {
    if (!focusCoords || !mapRef.current) return;
    const targetZoom = focusCoords.zoom ?? Math.max(mapRef.current.getZoom(), 13);
    mapRef.current.flyTo([focusCoords.lat, focusCoords.lng], targetZoom, {
      duration: 0.6,
    });
  }, [focusCoords]);

  // Render static Route Replay base trail & fitBounds once per route load
  useEffect(() => {
    if (!routeLayerRef.current || !mapRef.current) return;
    routeLayerRef.current.clearLayers();

    if (routePoints.length === 0) return;

    const latLngs: L.LatLngExpression[] = routePoints.map((p) => [p.latitude, p.longitude]);

    const polyline = L.polyline(latLngs, {
      color: '#64748B',
      weight: 3,
      dashArray: '5 5',
      opacity: 0.7,
    }).addTo(routeLayerRef.current);

    routePoints.forEach((p, idx) => {
      if (idx === 0 || idx === routePoints.length - 1) {
        L.circleMarker([p.latitude, p.longitude], {
          radius: 5,
          color: idx === 0 ? '#10B981' : '#0F172A',
          fillColor: idx === 0 ? '#10B981' : '#0F172A',
          fillOpacity: 1,
        })
          .bindTooltip(
            `${idx === 0 ? 'Start' : 'End'}: ${new Date(p.recorded_at).toLocaleTimeString('id-ID')} (${p.speed_kmh} km/h)`
          )
          .addTo(routeLayerRef.current!);
      }
    });

    if (latLngs.length > 1) {
      mapRef.current.fitBounds(polyline.getBounds(), { padding: [36, 36] });
    }
  }, [routePoints]);

  // Render active playback segment & moving marker without re-fitting bounds
  useEffect(() => {
    if (!replayMarkerLayerRef.current) return;
    replayMarkerLayerRef.current.clearLayers();

    if (routePoints.length === 0 || activeReplayIndex == null) return;
    const clampedIdx = Math.max(0, Math.min(activeReplayIndex, routePoints.length - 1));
    const traveled = routePoints.slice(0, clampedIdx + 1);
    const current = routePoints[clampedIdx];

    if (traveled.length > 1) {
      L.polyline(
        traveled.map((p) => [p.latitude, p.longitude] as L.LatLngExpression),
        {
          color: '#0EA5E9',
          weight: 4,
          opacity: 0.95,
        }
      ).addTo(replayMarkerLayerRef.current);
    }

    L.circleMarker([current.latitude, current.longitude], {
      radius: 9,
      color: '#0F172A',
      weight: 3,
      fillColor: current.power_cut ? '#EF4444' : '#39B8FD',
      fillOpacity: 1,
    })
      .bindTooltip(
        `${new Date(current.recorded_at).toLocaleTimeString('id-ID')} • ${current.speed_kmh} km/h`,
        { permanent: true, direction: 'top', offset: [0, -8] }
      )
      .addTo(replayMarkerLayerRef.current);
  }, [routePoints, activeReplayIndex]);

  useEffect(() => {
    if (
      routePoints.length === 0 &&
      mapRef.current &&
      selectedVehicle?.last_latitude != null &&
      selectedVehicle?.last_longitude != null
    ) {
      mapRef.current.panTo([selectedVehicle.last_latitude, selectedVehicle.last_longitude], {
        animate: true,
      });
    }
  }, [selectedVehicle, routePoints.length]);

  const handleRecenter = () => {
    if (!mapRef.current) return;
    if (selectedVehicle?.last_latitude != null && selectedVehicle?.last_longitude != null) {
      mapRef.current.setView([selectedVehicle.last_latitude, selectedVehicle.last_longitude], 12);
    } else {
      mapRef.current.setView([-6.2088, 106.8456], 11);
    }
  };

  const formattedCoordText = (() => {
    if (crsMode === 'EPSG:3857') {
      const projected = L.CRS.EPSG3857.project(L.latLng(cursorCoords.lat, cursorCoords.lng));
      return `${projected.x.toFixed(1)} mE, ${projected.y.toFixed(1)} mN`;
    }
    return `${cursorCoords.lat.toFixed(5)}, ${cursorCoords.lng.toFixed(5)}`;
  })();

  return (
    <div
      className={`relative z-0 flex h-[420px] w-full flex-col sm:h-[480px] lg:h-full lg:min-h-[460px] ${
        isPickingGeofence ? '[&_.leaflet-container]:!cursor-crosshair' : ''
      }`}
    >
      <div ref={containerRef} className="min-h-[420px] w-full flex-1 lg:min-h-[460px]" />

      {isPickingGeofence && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-[400] flex -translate-x-1/2 items-center gap-2 rounded-full border border-secondary/40 bg-primary-slate/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md">
          <Crosshair className="h-3.5 w-3.5 text-secondary-sky" />
          <span>Klik di peta atau geser pin biru untuk menentukan pusat geofence</span>
        </div>
      )}

      {/* Top-Right Map HUD Controls */}
      <div className="absolute right-3 top-3 z-[400] flex flex-col gap-1.5 rounded bg-surface-container-lowest/90 p-1.5 shadow backdrop-blur-md">
        <button
          type="button"
          onClick={() => setShowGeofences((s) => !s)}
          title="Toggle Geofence Boundaries"
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
            showGeofences
              ? 'bg-secondary-container text-on-secondary-container shadow-sm'
              : 'text-on-surface hover:bg-surface-container'
          }`}
        >
          <Shield className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleRecenter}
          title="Re-center Fleet"
          className="flex h-7 w-7 items-center justify-center rounded text-on-surface transition-colors hover:bg-surface-container"
        >
          <LocateFixed className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom-Left Avionics Coordinate Bar (Desktop only) */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] hidden flex-wrap items-center gap-3 rounded bg-surface-container-lowest/90 px-2.5 py-1 font-telemetry text-[11px] text-on-surface-variant shadow backdrop-blur-md lg:flex">
        <span>
          CURSOR: <strong className="text-on-surface">{formattedCoordText}</strong>
        </span>
        <button
          type="button"
          onClick={() =>
            setCrsMode((prev) => (prev === 'EPSG:4326' ? 'EPSG:3857' : 'EPSG:4326'))
          }
          title="Klik untuk ganti sistem koordinat (WGS84 EPSG:4326 / Web Mercator EPSG:3857)"
          className="pointer-events-auto rounded px-1.5 py-0.5 transition-colors hover:bg-surface-container"
        >
          CRS: <strong className="text-secondary">{crsMode}</strong> • Z{mapZoom}
        </button>
        {routePoints.length > 0 && (
          <span className="font-semibold text-secondary">
            REPLAY: {(activeReplayIndex ?? 0) + 1}/{routePoints.length} PTS
          </span>
        )}
      </div>
    </div>
  );
}
