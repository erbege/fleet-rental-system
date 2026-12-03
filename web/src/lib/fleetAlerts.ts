import type { Rental, Vehicle } from './api';

export interface StnkExpiryStatus {
  status: 'expired' | 'expiring_soon' | 'valid' | 'unset';
  daysRemaining: number | null;
  label: string;
}

export interface RentalOverdueInfo {
  isOverdue: boolean;
  overdueHours: number;
  label: string;
}

export function getStnkStatus(stnkExpiryDate?: string | null, warningDays = 30): StnkExpiryStatus {
  if (!stnkExpiryDate) {
    return { status: 'unset', daysRemaining: null, label: 'Belum Diisi' };
  }
  const parsed = new Date(`${String(stnkExpiryDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { status: 'unset', daysRemaining: null, label: 'Tanggal Tidak Valid' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((parsed.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      status: 'expired',
      daysRemaining: diffDays,
      label: `STNK EXPIRED (${Math.abs(diffDays)} hr lalu)`,
    };
  }
  if (diffDays <= warningDays) {
    return {
      status: 'expiring_soon',
      daysRemaining: diffDays,
      label: diffDays === 0 ? 'STNK JATUH TEMPO HARI INI' : `STNK ${diffDays} HARI LAGI`,
    };
  }
  return {
    status: 'valid',
    daysRemaining: diffDays,
    label: `Berlaku s/d ${parsed.toLocaleDateString('id-ID')}`,
  };
}

export function getRentalOverdueInfo(rental: Rental): RentalOverdueInfo {
  if (rental.status === 'completed' || rental.status === 'cancelled' || rental.status === 'draft') {
    return { isOverdue: false, overdueHours: 0, label: '' };
  }

  const deadlineRaw = rental.grace_until || rental.end_date;
  const deadline = new Date(deadlineRaw);
  if (Number.isNaN(deadline.getTime())) {
    return {
      isOverdue: rental.status === 'overdue',
      overdueHours: 0,
      label: rental.status === 'overdue' ? 'OVERDUE' : '',
    };
  }

  const nowMs = Date.now();
  const diffMs = nowMs - deadline.getTime();
  if (rental.status !== 'overdue' && diffMs <= 0) {
    return { isOverdue: false, overdueHours: 0, label: '' };
  }

  const hours = Math.max(1, Math.ceil(Math.max(0, diffMs) / (1000 * 60 * 60)));
  const label =
    hours >= 24 ? `OVERDUE +${Math.floor(hours / 24)} hr` : `OVERDUE +${hours} jam`;

  return { isOverdue: true, overdueHours: hours, label };
}

export interface StnkWarningItem {
  vehicle: Vehicle;
  stnk: StnkExpiryStatus;
}

export interface OverdueRentalItem {
  rental: Rental;
  overdue: RentalOverdueInfo;
}

export function collectOperationalWarnings(vehicles: Vehicle[], rentals: Rental[]) {
  const stnkWarnings: StnkWarningItem[] = vehicles
    .map((vehicle) => ({ vehicle, stnk: getStnkStatus(vehicle.stnk_expiry_date) }))
    .filter((item) => item.stnk.status === 'expired' || item.stnk.status === 'expiring_soon')
    .sort((a, b) => (a.stnk.daysRemaining ?? 999) - (b.stnk.daysRemaining ?? 999));

  const overdueRentals: OverdueRentalItem[] = rentals
    .map((rental) => ({ rental, overdue: getRentalOverdueInfo(rental) }))
    .filter((item) => item.overdue.isOverdue)
    .sort((a, b) => b.overdue.overdueHours - a.overdue.overdueHours);

  return { stnkWarnings, overdueRentals };
}
