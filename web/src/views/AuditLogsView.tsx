import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { api, type ActivityLogEntry } from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { PaginationBar } from '../components/PaginationBar';
import { TableSearchInput } from '../components/TableSearchInput';
import { IdDateInput } from '../components/DateInput';
import { formatAuditDateTime } from '../lib/formatDate';

interface AuditLogsViewProps {
  searchQuery?: string;
}

interface AuditMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
  from: number | null;
  to: number | null;
}

export function AuditLogsView({ searchQuery = '' }: AuditLogsViewProps) {
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [channels, setChannels] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [localSearch, setLocalSearch] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [channel, setChannel] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [meta, setMeta] = useState<AuditMeta>({
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: 0,
    from: 0,
    to: 0,
  });

  const combinedSearch = [searchQuery.trim(), localSearch.trim()].filter(Boolean).join(' ');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(combinedSearch);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [combinedSearch]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{
        data: ActivityLogEntry[];
        meta?: AuditMeta;
        channels?: string[];
      }>('/activity-logs', {
        params: {
          q: debouncedQuery || undefined,
          channel: channel !== 'all' ? channel : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          page,
          per_page: perPage,
        },
      });
      setLogs(res.data.data ?? []);
      if (res.data.channels) {
        setChannels(res.data.channels);
      }
      if (res.data.meta) {
        setMeta(res.data.meta);
      } else {
        const list = res.data.data ?? [];
        setMeta({
          current_page: 1,
          last_page: 1,
          per_page: perPage,
          total: list.length,
          from: list.length > 0 ? 1 : 0,
          to: list.length,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, channel, dateFrom, dateTo, page, perPage]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const hasFilters = Boolean(localSearch || channel !== 'all' || dateFrom || dateTo);

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-6 w-6 text-secondary" />
          <div>
            <span className="label-caps text-on-surface-variant">
              Spatie Activitylog • Immutable Audit Trail (Owner Only)
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              Log Aktivitas &amp; Keamanan Sistem
            </h1>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-surface-container bg-surface-container-lowest px-4 py-3">
        <TableSearchInput
          value={localSearch}
          onChange={setLocalSearch}
          placeholder="Cari event, aktor, email, atau deskripsi..."
          className="w-full sm:w-72"
        />

        <select
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value);
            setPage(1);
          }}
          className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
        >
          <option value="all">Semua Channel</option>
          {(channels.length > 0 ? channels : ['default', 'auth', 'security']).map((ch) => (
            <option key={ch} value={ch}>
              {ch.toUpperCase()}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
          <span>Dari:</span>
          <IdDateInput
            value={dateFrom}
            onChange={(val) => {
              setDateFrom(val);
              setPage(1);
            }}
            className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
          />
          <span>s/d</span>
          <IdDateInput
            value={dateTo}
            onChange={(val) => {
              setDateTo(val);
              setPage(1);
            }}
            className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setLocalSearch('');
              setChannel('all');
              setDateFrom('');
              setDateTo('');
              setPage(1);
            }}
            className="text-xs font-semibold text-secondary hover:underline"
          >
            Reset Filter
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="overflow-x-auto">
          <table className="w-full card-table text-left text-sm">
            <thead className="border-b border-surface-container bg-surface-container-low">
              <tr>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Waktu</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Channel</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Event</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Aktor</th>
                <th className="label-caps px-3 py-2.5 text-on-surface-variant">Deskripsi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                      Memuat log aktivitas...
                    </span>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                    Tidak ada log aktivitas yang sesuai filter.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="align-middle hover:bg-surface-bright">
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface-variant">
                      {formatAuditDateTime(log.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={
                          log.log_name === 'security'
                            ? 'alert'
                            : log.log_name === 'auth'
                              ? 'idle'
                              : 'active'
                        }
                        label={log.log_name.toUpperCase()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                      {log.event ?? '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-on-surface">
                      {log.causer?.name ?? 'System'}
                    </td>
                    <td className="max-w-md px-3 py-2.5 text-xs leading-snug text-on-surface-variant">
                      {log.description}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={meta.current_page}
          lastPage={meta.last_page}
          perPage={perPage}
          total={meta.total}
          from={meta.from}
          to={meta.to}
          onPageChange={setPage}
          onPerPageChange={(next) => {
            setPerPage(next);
            setPage(1);
          }}
          pageSizeOptions={[15, 20, 50, 100]}
          unitLabel="log"
        />
      </div>
    </div>
  );
}
