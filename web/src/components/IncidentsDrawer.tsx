import { useState, type FormEvent } from 'react';
import { LifeBuoy, Plus, X } from 'lucide-react';
import { api, type Vehicle, type VehicleIncident } from '../lib/api';
import { StatusChip } from './StatusChip';
import { ImageUploadField } from './ImageUploadField';

interface IncidentsDrawerProps {
  open: boolean;
  incidents: VehicleIncident[];
  vehicles: Vehicle[];
  defaultVehicleId?: number | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function IncidentsDrawer({
  open,
  incidents,
  vehicles,
  defaultVehicleId,
  onClose,
  onUpdated,
}: IncidentsDrawerProps) {
  const [showForm, setShowForm] = useState(false);
  const [vehicleId, setVehicleId] = useState<number>(defaultVehicleId ?? vehicles[0]?.id ?? 0);
  const [type, setType] = useState<VehicleIncident['type']>('breakdown');
  const [severity, setSeverity] = useState<VehicleIncident['severity']>('high');
  const [description, setDescription] = useState('');
  const [evidencePhotos, setEvidencePhotos] = useState<string[]>([]);

  if (!open) return null;

  const handleReport = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/incidents', {
      vehicle_id: vehicleId || defaultVehicleId || vehicles[0]?.id,
      type,
      severity,
      description,
      evidence_photos: evidencePhotos.length > 0 ? evidencePhotos : null,
    });
    setDescription('');
    setEvidencePhotos([]);
    setShowForm(false);
    onUpdated();
  };

  const handleStatusChange = async (
    incidentId: number,
    status: VehicleIncident['status']
  ) => {
    await api.patch(`/incidents/${incidentId}`, { status });
    onUpdated();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1050] flex justify-end bg-primary-slate/45 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col border-l border-surface-container bg-surface-container-lowest shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-surface-container bg-surface-container-low px-4 py-3">
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-error" />
            <div>
              <p className="label-caps text-on-surface-variant">Roadside Assistance &amp; SOS</p>
              <h2 className="text-base font-bold text-on-surface">
                Insiden Perjalanan ({incidents.length})
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowForm((s) => !s)}
              className="inline-flex items-center gap-1 rounded bg-primary-slate px-2.5 py-1 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Lapor Insiden
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {showForm && (
            <form
              onSubmit={handleReport}
              className="space-y-2.5 rounded-lg border border-secondary/30 bg-surface-container-low p-3"
            >
              <select
                value={vehicleId || defaultVehicleId || vehicles[0]?.id}
                onChange={(e) => setVehicleId(Number(e.target.value))}
                className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as VehicleIncident['type'])}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs"
                >
                  <option value="breakdown">Mogok / Mesin Mati</option>
                  <option value="accident">Kecelakaan</option>
                  <option value="flat_tire">Ban Pecah / Bocor</option>
                  <option value="towing">Butuh Derek (Towing)</option>
                </select>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as VehicleIncident['severity'])}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                minLength={5}
                placeholder="Kronologi & lokasi kejadian..."
                className="w-full rounded border border-outline-variant bg-surface-container-lowest p-2 text-xs"
              />
              <ImageUploadField
                multiple
                label="Foto Bukti Insiden (Opsional)"
                folder="incidents"
                value={evidencePhotos}
                onChange={setEvidencePhotos}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded bg-error px-3 py-1 text-xs font-semibold text-white"
                >
                  Kirim Laporan SOS
                </button>
              </div>
            </form>
          )}

          {incidents.map((inc) => (
            <div
              key={inc.id}
              className="rounded-lg border border-surface-container bg-surface-container-low/60 p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-telemetry font-bold text-on-surface">
                    {inc.incident_code} • {inc.vehicle?.plate_number}
                  </span>
                  <span className="ml-2 uppercase text-on-surface-variant">({inc.type})</span>
                </div>
                <StatusChip
                  variant={
                    inc.status === 'resolved' || inc.status === 'vehicle_swapped'
                      ? 'active'
                      : inc.severity === 'critical' || inc.severity === 'high'
                        ? 'alert'
                        : 'warning'
                  }
                  label={inc.status.replace(/_/g, ' ').toUpperCase()}
                />
              </div>
              <p className="mt-1.5 text-on-surface">{inc.description}</p>
              {inc.evidence_photos && inc.evidence_photos.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {inc.evidence_photos.map((photoUrl, idx) => (
                    <a
                      key={`${photoUrl}-${idx}`}
                      href={photoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block h-12 w-12 overflow-hidden rounded border border-outline-variant bg-surface-container-lowest"
                    >
                      <img
                        src={photoUrl}
                        alt={`Bukti ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-surface-container pt-2">
                <span className="font-telemetry text-[11px] text-on-surface-variant">
                  {new Date(inc.created_at).toLocaleString('id-ID')}
                </span>
                {inc.status !== 'resolved' && (
                  <div className="flex gap-1.5">
                    {inc.status === 'reported' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(inc.id, 'rescue_dispatched')}
                        className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-0.5 text-[11px] font-semibold hover:bg-surface-container"
                      >
                        Kirim Petugas
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusChange(inc.id, 'resolved')}
                      className="rounded bg-primary-slate px-2 py-0.5 text-[11px] font-semibold text-white"
                    >
                      Tandai Selesai
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
