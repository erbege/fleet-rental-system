import type { Vehicle } from '../lib/api';
import { StatusChip } from './StatusChip';

interface VehicleStatusBadgeProps {
  vehicle: Vehicle;
  showTelemetry?: boolean;
}

export function VehicleStatusBadge({ vehicle, showTelemetry = true }: VehicleStatusBadgeProps) {
  if (vehicle.engine_cut_off_active) {
    return <StatusChip variant="alert" label="CUT-OFF" pulse />;
  }

  const activeAlerts = vehicle.alerts ?? [];
  const criticalAlert = activeAlerts.find(
    (a) => a.type === 'tamper' || a.type === 'geofence_violation'
  );
  if (criticalAlert && showTelemetry) {
    return (
      <StatusChip
        variant="alert"
        label={criticalAlert.type === 'tamper' ? 'TAMPER' : 'GEOFENCE'}
        pulse
      />
    );
  }

  if (vehicle.engine_cut_off_mode === 'arm_standby' && showTelemetry) {
    return <StatusChip variant="warning" label="ARMED STANDBY" pulse />;
  }

  const overdueAlert = activeAlerts.find((a) => a.type === 'overdue');
  if (overdueAlert && showTelemetry) {
    return <StatusChip variant="warning" label="OVERDUE" pulse />;
  }

  if (vehicle.status === 'rented') {
    if (showTelemetry && vehicle.last_speed_kmh >= 5) {
      return <StatusChip variant="active" label={`RENTED • ${vehicle.last_speed_kmh} km/h`} pulse />;
    }
    return <StatusChip variant="idle" label={showTelemetry ? 'RENTED • IDLE' : 'RENTED'} />;
  }

  if (vehicle.status === 'available') {
    return <StatusChip variant="active" label="AVAILABLE" />;
  }

  return <StatusChip variant="warning" label="IN GARAGE" />;
}
