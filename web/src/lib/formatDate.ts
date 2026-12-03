/**
 * Consistent Indonesian audit date/time formatting helpers across operational & accounting tables.
 */

/**
 * Normalize backend timestamps: Laravel stores timestamps in UTC (`APP_TIMEZONE=UTC`),
 * while raw PostgreSQL json_build_object() omits the trailing `Z`/`+00:00` offset.
 * Appending `Z` when no offset is present ensures consistent local (WIB) rendering across all modules.
 */
function parseBackendTimestamp(value?: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = hasExplicitTz
    ? trimmed
    : `${trimmed.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatAuditDateTime(value?: string | null): string {
  const d = parseBackendTimestamp(value);
  if (!d) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  const seconds = pad(d.getSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

export function formatAuditDate(value?: string | null): string {
  const d = parseBackendTimestamp(value);
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function toLocalDateTimeInput(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDurationGap(startIso?: string | null, endIso?: string | null): string | null {
  const startDate = parseBackendTimestamp(startIso);
  const endDate = parseBackendTimestamp(endIso);
  if (!startDate || !endDate) return null;
  const start = startDate.getTime();
  const end = endDate.getTime();
  if (end < start) return null;
  const totalMinutes = Math.round((end - start) / 60000);
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const hours = Math.floor(totalMinutes / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}h ${remHours}j` : `${days} hari`;
}
