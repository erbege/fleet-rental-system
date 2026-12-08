import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Loader2, X } from 'lucide-react';
import { api, type VehicleAuditReport } from '../lib/api';

interface UnitProfitabilityAuditModalProps {
  vehicleId: number | null;
  startDate?: string;
  endDate?: string;
  categoryLabels: Record<string, string>;
  onClose: () => void;
}

export function UnitProfitabilityAuditModal({
  vehicleId,
  startDate,
  endDate,
  categoryLabels,
  onClose,
}: UnitProfitabilityAuditModalProps) {
  const [data, setData] = useState<VehicleAuditReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const loadAudit = useCallback(async () => {
    if (!vehicleId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get<VehicleAuditReport>(`/finance/vehicles/${vehicleId}/audit`, {
        params: {
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        },
      });
      setData(res.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? 'Gagal memuat detail audit profitabilitas unit.');
    } finally {
      setLoading(false);
    }
  }, [vehicleId, startDate, endDate]);

  useEffect(() => {
    if (vehicleId) {
      setData(null);
      loadAudit();
    }
  }, [vehicleId, loadAudit]);

  if (!vehicleId) return null;

  const handlePrintPdf = async () => {
    if (!vehicleId) return;
    setExportingPdf(true);
    try {
      await api
        .get(`/finance/vehicles/${vehicleId}/audit`, {
          params: {
            start_date: startDate || undefined,
            end_date: endDate || undefined,
            log_export: 1,
          },
        })
        .catch(() => {});
    } finally {
      setExportingPdf(false);
    }

    document.body.classList.add('printing-unit-audit');
    const cleanup = () => {
      document.body.classList.remove('printing-unit-audit');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1500);
  };

  const renderRoiChart = (report: VehicleAuditReport) => {
    const points = report.monthly_roi;
    const width = 760;
    const height = 195;
    const padLeft = 58;
    const padRight = 38;
    const padTop = 30;
    const padBottom = 34;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const rawValues = points.map((p) => p.roi_pct);
    const minVal = Math.min(0, ...rawValues, 60);
    const maxVal = Math.max(100, ...rawValues, 80);
    const span = Math.max(20, maxVal - minVal);

    const toX = (idx: number) =>
      points.length <= 1 ? padLeft + innerW / 2 : padLeft + (idx / (points.length - 1)) * innerW;
    const toY = (val: number) => padTop + ((maxVal - val) / span) * innerH;

    const targetY = toY(75);
    const coords = points.map((pt, idx) => ({
      ...pt,
      x: toX(idx),
      y: toY(pt.roi_pct),
    }));

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const baselineY = toY(minVal);
    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : '';

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full select-none overflow-visible"
        role="img"
        aria-label="Grafik Tren ROI Bulanan 6 Bulan Terakhir"
      >
        <defs>
          <linearGradient id="roiAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Bottom axis line */}
        <line
          x1={padLeft}
          y1={baselineY}
          x2={width - padRight}
          y2={baselineY}
          stroke="currentColor"
          strokeOpacity="0.14"
        />

        {/* 75% Target dashed reference line */}
        {targetY >= padTop && targetY <= baselineY && (
          <>
            <line
              x1={padLeft}
              y1={targetY}
              x2={width - padRight}
              y2={targetY}
              stroke="currentColor"
              strokeOpacity="0.32"
              strokeDasharray="4 4"
            />
            <text
              x={padLeft - 8}
              y={targetY + 3.5}
              textAnchor="end"
              className="fill-outline font-mono text-[10px]"
            >
              Target 75%
            </text>
          </>
        )}

        {/* Shaded Area */}
        {areaPath && <path d={areaPath} fill="url(#roiAreaGrad)" />}

        {/* Curve Line */}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#009668"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Data Nodes + Labels */}
        {coords.map((c, idx) => {
          const isLast = idx === coords.length - 1;
          return (
            <g key={c.month_key}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isLast ? 4.5 : 3.5}
                fill="#009668"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={c.x}
                y={c.y - 10}
                textAnchor="middle"
                className="fill-on-tertiary-container font-mono text-[11px] font-bold"
              >
                {c.roi_pct.toFixed(1)}%
              </text>
              <text
                x={c.x}
                y={height - 10}
                textAnchor="middle"
                className={`font-sans text-[11px] ${
                  isLast ? 'fill-on-surface font-bold' : 'fill-on-surface-variant font-medium'
                }`}
              >
                {c.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div
        id="unit-audit-print-area"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-outline-variant/40 bg-surface-container-lowest shadow-2xl"
      >
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-surface-container bg-surface-container-lowest px-6 py-4">
          <div>
            <span className="inline-block rounded bg-primary-slate px-2 py-0.5 font-telemetry text-[10px] font-bold tracking-wider text-white uppercase">
              AUDIT UNIT • PER-UNIT ACCOUNTING
            </span>
            <h2 className="mt-1.5 text-lg font-bold tracking-tight text-on-surface">
              {data
                ? `Audit Profitabilitas: ${data.vehicle.brand} ${data.vehicle.model} (${data.vehicle.plate_number})`
                : 'Audit Profitabilitas Unit'}
            </h2>
            {data && (
              <p className="mt-0.5 font-telemetry text-[11px] text-on-surface-variant">
                VIN: {data.vehicle.chassis_number || '-'} • Periode: {data.period.label}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup audit profitabilitas"
            title="Tutup Modal"
            className="no-print flex h-8 w-8 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-surface-container-low/35 p-6">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-on-surface-variant">
              <Loader2 className="h-5 w-5 animate-spin text-secondary" />
              Menghitung audit profitabilitas &amp; tren ROI unit...
            </div>
          ) : error ? (
            <div className="rounded-lg border border-error/30 bg-error-container px-4 py-3 text-xs text-error">
              {error}
            </div>
          ) : data ? (
            <>
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-3.5 shadow-xs">
                  <span className="label-caps text-[10px] text-on-surface-variant">
                    Total Gross Revenue
                  </span>
                  <p className="mt-1.5 font-telemetry text-xl font-bold text-on-surface">
                    Rp {data.summary.total_income.toLocaleString('id-ID')}
                  </p>
                  <p className="mt-1 text-[11px] text-on-surface-variant">
                    {data.summary.trip_count} Trip • {data.summary.rental_days} Hari Sewa
                  </p>
                </div>

                <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-3.5 shadow-xs">
                  <span className="label-caps text-[10px] text-on-surface-variant">
                    Total Beban Unit
                  </span>
                  <p className="mt-1.5 font-telemetry text-xl font-bold text-error">
                    Rp {data.summary.total_expense.toLocaleString('id-ID')}
                  </p>
                  <p className="mt-1 text-[11px] text-on-surface-variant">
                    Rasio Beban {data.summary.expense_ratio_pct.toFixed(1)}%
                  </p>
                </div>

                <div
                  className={`rounded-lg border p-3.5 shadow-xs ${
                    data.summary.net_profit >= 0
                      ? 'border-tertiary-emerald/45 bg-tertiary-emerald/10'
                      : 'border-error/40 bg-error-container/30'
                  }`}
                >
                  <span
                    className={`label-caps text-[10px] ${
                      data.summary.net_profit >= 0 ? 'text-on-tertiary-container' : 'text-error'
                    }`}
                  >
                    Net Profit Unit
                  </span>
                  <p
                    className={`mt-1.5 font-telemetry text-xl font-bold ${
                      data.summary.net_profit >= 0 ? 'text-on-tertiary-container' : 'text-error'
                    }`}
                  >
                    Rp {data.summary.net_profit.toLocaleString('id-ID')}
                  </p>
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      data.summary.net_profit >= 0 ? 'text-on-tertiary-container' : 'text-error'
                    }`}
                  >
                    ROI {data.summary.roi_margin_pct.toFixed(1)}% •{' '}
                    {data.summary.roi_margin_pct >= 75
                      ? 'High Performer'
                      : data.summary.net_profit >= 0
                        ? 'Performansi Normal'
                        : 'Perlu Evaluasi'}
                  </p>
                </div>

                <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-3.5 shadow-xs">
                  <span className="label-caps text-[10px] text-on-surface-variant">
                    Cost Per Kilometer
                  </span>
                  <p className="mt-1.5 font-telemetry text-xl font-bold text-on-surface">
                    {data.summary.cost_per_km != null
                      ? `Rp ${data.summary.cost_per_km.toLocaleString('id-ID')} / km`
                      : 'N/A'}
                  </p>
                  <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
                    {data.summary.distance_km.toLocaleString('id-ID')} km ditempuh
                  </p>
                </div>
              </div>

              {/* 2-Column Breakdown & History */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Expense Breakdown */}
                <div className="flex flex-col justify-between rounded-lg border border-surface-container bg-surface-container-lowest p-4">
                  <div>
                    <h3 className="text-sm font-bold text-on-surface">
                      Rincian Beban Operasional Unit
                    </h3>
                    <div className="mt-3 space-y-2.5 text-xs">
                      {data.expense_breakdown.length === 0 ? (
                        <p className="py-6 text-center text-on-surface-variant">
                          Belum ada beban operasional terealisasi pada periode ini.
                        </p>
                      ) : (
                        data.expense_breakdown.map((item) => (
                          <div
                            key={item.category}
                            className="flex items-center justify-between gap-2 text-on-surface-variant"
                          >
                            <span>
                              {categoryLabels[item.category] ?? item.category} ({item.tx_count}x)
                            </span>
                            <span className="font-telemetry font-medium text-on-surface">
                              Rp {item.total_amount.toLocaleString('id-ID')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-surface-container pt-3 text-xs font-bold">
                    <span className="text-on-surface">Total Beban Terakumulasi</span>
                    <span className="font-telemetry text-error">
                      Rp {data.summary.total_expense.toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>

                {/* Recent Transactions & Contracts */}
                <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
                  <h3 className="text-sm font-bold text-on-surface">
                    Riwayat Transaksi &amp; Kontrak Terkait
                  </h3>
                  <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                    {data.recent_history.length === 0 ? (
                      <p className="py-6 text-center text-xs text-on-surface-variant">
                        Belum ada transaksi atau kontrak tercatat untuk unit ini.
                      </p>
                    ) : (
                      data.recent_history.map((item) => {
                        const isIncome = item.type === 'income';
                        const isVoid = item.status_badge === 'VOID';
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-surface-container bg-surface-container-low/55 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-telemetry text-xs font-bold text-on-surface">
                                {item.code}
                              </p>
                              <p className="truncate text-[11px] text-on-surface-variant">
                                {item.subtitle}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={`font-telemetry text-xs font-bold ${
                                  isVoid
                                    ? 'text-on-surface-variant line-through'
                                    : isIncome
                                      ? 'text-on-tertiary-container'
                                      : 'text-error'
                                }`}
                              >
                                {isIncome ? '+' : '-'}Rp {item.amount.toLocaleString('id-ID')}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-telemetry text-[10px] font-bold ${
                                  item.status_badge === 'LUNAS'
                                    ? 'bg-tertiary-emerald/15 text-on-tertiary-container'
                                    : item.status_badge === 'VERIFIED'
                                      ? 'bg-secondary-fixed text-secondary'
                                      : item.status_badge === 'VOID'
                                        ? 'bg-error-container text-error'
                                        : 'bg-surface-container text-on-surface-variant'
                                }`}
                              >
                                {item.status_badge}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* 6-Month ROI Trend Chart */}
              <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-on-surface">
                      Tren ROI Bulanan Unit (6 Bulan Terakhir)
                    </h3>
                    <p className="text-[11px] text-on-surface-variant">
                      Perbandingan persentase ROI bulanan terhadap target minimal 75%
                    </p>
                  </div>
                  <span className="rounded bg-tertiary-emerald/15 px-2.5 py-1 font-telemetry text-[11px] font-bold text-on-tertiary-container">
                    Rata-rata: {data.avg_roi_pct.toFixed(1)}%
                  </span>
                </div>
                {renderRoiChart(data)}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-container bg-surface-container-lowest px-6 py-3.5">
          <div className="flex items-center gap-1.5 font-telemetry text-[11px] text-on-surface-variant">
            <CheckCircle2 className="h-3.5 w-3.5 text-secondary" />
            <span>Audit Trail Immutable • Tercatat di security_audit_logs</span>
          </div>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-4 text-xs font-semibold text-on-surface hover:bg-surface-container"
            >
              TUTUP
            </button>
            <button
              type="button"
              disabled={!data || exportingPdf}
              onClick={handlePrintPdf}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-primary-slate px-4 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {exportingPdf ? 'MENYIAPKAN...' : 'EKSPOR LAPORAN AUDIT (PDF)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
