import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Download,
  Gauge,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  api,
  exportAnalyticsCsv,
  fetchExecutiveReport,
  fetchFleetUtilizationReport,
  fetchOperationsRiskReport,
  fetchReceivablesEscrowReport,
  hasAnyPermission,
  hasPermission,
  payRentalInvoice,
  runRecurringBillingCron,
  type Garage,
  type ReportExecutiveResponse,
  type ReportFilterParams,
  type ReportFleetUtilizationResponse,
  type ReportOperationsRiskResponse,
  type ReportReceivablesEscrowResponse,
  type UserRole,
} from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { IdDateInput } from '../components/DateInput';
import { formatAuditDate } from '../lib/formatDate';

interface ReportsViewProps {
  userRole: UserRole;
  userPermissions?: string[];
  onRefresh?: () => void;
}

type ReportTab = 'executive' | 'utilization' | 'ar_aging' | 'operations';

const BILLING_LABELS: Record<string, string> = {
  prepaid: 'Prepaid Lunas',
  postpaid: 'Postpaid (Bayar Akhir)',
  monthly_invoice: 'Invoice Bulanan',
  corporate_po: 'Corporate PO',
};

const PACKAGE_LABELS: Record<string, string> = {
  standard: 'Reguler',
  all_in: 'All-In Service',
  tour: 'Wisata / Tour',
  shuttle_project: 'Shuttle & Proyek',
  carsharing: 'Carsharing Hub',
};

function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ReportsView({ userRole, userPermissions, onRefresh }: ReportsViewProps) {
  const navigate = useNavigate();
  const authUser = { role: userRole, permissions: userPermissions };
  const canExport = hasPermission(authUser, 'reports.export');
  const canPayInvoice = hasPermission(authUser, 'rentals.create');
  const canRunCron = hasAnyPermission(authUser, ['rentals.complete', 'finance.verify']);

  const [activeTab, setActiveTab] = useState<ReportTab>('executive');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toYmd(d);
  });
  const [endDate, setEndDate] = useState(() => toYmd(new Date()));
  const [garageId, setGarageId] = useState<number | ''>('');
  const [servicePackage, setServicePackage] = useState('');
  const [billingCycle, setBillingCycle] = useState('');

  const [garages, setGarages] = useState<Garage[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [payingId, setPayingId] = useState<number | null>(null);
  const [simDate, setSimDate] = useState(() => toYmd(new Date()));
  const [runningCron, setRunningCron] = useState(false);
  const [cronResultMsg, setCronResultMsg] = useState('');
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [executive, setExecutive] = useState<ReportExecutiveResponse | null>(null);
  const [utilization, setUtilization] = useState<ReportFleetUtilizationResponse | null>(null);
  const [receivables, setReceivables] = useState<ReportReceivablesEscrowResponse | null>(null);
  const [operations, setOperations] = useState<ReportOperationsRiskResponse | null>(null);

  useEffect(() => {
    api
      .get('/settings')
      .then((res) => setGarages(res.data.garages ?? []))
      .catch(() => {});
  }, []);

  const queryParams: ReportFilterParams = useMemo(
    () => ({
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      as_of_date: endDate || undefined,
      garage_id: garageId || undefined,
      service_package: servicePackage || undefined,
      billing_cycle: billingCycle || undefined,
    }),
    [startDate, endDate, garageId, servicePackage, billingCycle]
  );

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (activeTab === 'executive') {
        const res = await fetchExecutiveReport(queryParams);
        setExecutive(res.data);
      } else if (activeTab === 'utilization') {
        const res = await fetchFleetUtilizationReport(queryParams);
        setUtilization(res.data);
      } else if (activeTab === 'ar_aging') {
        const res = await fetchReceivablesEscrowReport(queryParams);
        setReceivables(res.data);
      } else {
        const res = await fetchOperationsRiskReport(queryParams);
        setOperations(res.data);
      }
    } finally {
      setLoading(false);
    }
  }, [activeTab, queryParams]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const applyPreset = (preset: '7d' | '30d' | 'month' | 'year') => {
    const now = new Date();
    const end = toYmd(now);
    const start = new Date(now);
    if (preset === '7d') start.setDate(now.getDate() - 6);
    else if (preset === '30d') start.setDate(now.getDate() - 29);
    else if (preset === 'month') start.setDate(1);
    else {
      start.setMonth(0);
      start.setDate(1);
    }
    setStartDate(toYmd(start));
    setEndDate(end);
  };

  const handleExport = async () => {
    if (!canExport || exporting) return;
    setExporting(true);
    try {
      const res = await exportAnalyticsCsv(activeTab, queryParams);
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `laporan-${activeTab}-${toYmd(new Date())}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const handleQuickPayInvoice = async (invoiceId: number) => {
    if (!canPayInvoice || payingId !== null) return;
    setPayingId(invoiceId);
    try {
      await payRentalInvoice(invoiceId, { notes: 'Pelunasan cepat dari modul Laporan Piutang' });
      await loadTab();
      onRefresh?.();
    } finally {
      setPayingId(null);
    }
  };

  const handleRunCronSimulation = async (overrideAsOf?: string) => {
    if (!canRunCron || runningCron) return;
    setRunningCron(true);
    setCronResultMsg('');
    try {
      const targetDate = overrideAsOf ?? (simDate ? `${simDate}T23:59:59` : undefined);
      const res = await runRecurringBillingCron(targetDate);
      const s = res.data.summary;
      const list =
        s.issued_invoice_numbers.length > 0
          ? ` (${s.issued_invoice_numbers.join(', ')})`
          : '';
      setCronResultMsg(
        `Cron selesai per ${formatAuditDate(res.data.as_of)}: ${s.rentals_processed} kontrak diperiksa, ${s.invoices_issued} invoice baru terbit${list}, ${s.overdue_marked} invoice ditandai overdue.`
      );
      await loadTab();
      onRefresh?.();
    } finally {
      setRunningCron(false);
    }
  };

  const utilPager = useClientPagination(utilization?.vehicles ?? [], 10);
  const arPager = useClientPagination(receivables?.overdue_invoices ?? [], 10);

  const maxCashflowVal = useMemo(() => {
    const rows = executive?.cashflow_trend ?? [];
    return Math.max(1, ...rows.map((r) => Math.max(r.income, r.expense)));
  }, [executive]);

  return (
    <div className="space-y-6 p-3 sm:p-5 lg:p-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            Executive Analytics &amp; Operational Insights
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Laporan &amp; Insight Bisnis Armada
          </h1>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-surface-container-low disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-secondary" />
              {exporting ? 'Mengekspor...' : 'Export CSV Tab Aktif'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-surface-container-low"
          >
            <Printer className="h-3.5 w-3.5 text-on-surface-variant" /> Cetak Ringkasan
          </button>
        </div>
      </div>

      {/* Global Filter Bar */}
      <div className="no-print flex flex-wrap items-end gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label-caps mr-1 text-on-surface-variant">Preset:</span>
          {[
            { id: '7d', label: '7 Hari' },
            { id: '30d', label: '30 Hari' },
            { id: 'month', label: 'Bulan Ini' },
            { id: 'year', label: 'Tahun Ini' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id as '7d' | '30d' | 'month' | 'year')}
              className="rounded border border-outline-variant bg-surface-container-low px-2.5 py-1.5 text-[11px] font-semibold text-on-surface hover:border-secondary hover:text-secondary"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div>
          <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">Mulai</label>
          <IdDateInput
            value={startDate}
            onChange={setStartDate}
            className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs"
          />
        </div>
        <div>
          <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">Sampai</label>
          <IdDateInput
            value={endDate}
            onChange={setEndDate}
            className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs"
          />
        </div>
        <div>
          <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">Garasi / Cabang</label>
          <select
            value={garageId}
            onChange={(e) => setGarageId(e.target.value ? Number(e.target.value) : '')}
            className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 text-xs"
          >
            <option value="">Semua Garasi</option>
            {garages.map((g) => (
              <option key={g.id} value={g.id}>
                {g.code} — {g.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">Paket</label>
          <select
            value={servicePackage}
            onChange={(e) => setServicePackage(e.target.value)}
            className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 text-xs"
          >
            <option value="">Semua Paket</option>
            {Object.entries(PACKAGE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">Skema Tagihan</label>
          <select
            value={billingCycle}
            onChange={(e) => setBillingCycle(e.target.value)}
            className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 text-xs"
          >
            <option value="">Semua Skema</option>
            {Object.entries(BILLING_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        {loading && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-secondary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat analitik...
          </span>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="no-print flex flex-nowrap gap-1.5 overflow-x-auto border-b border-surface-container pb-3 lg:flex-wrap">
        {[
          { id: 'executive', label: '1. Ringkasan Eksekutif & Cashflow', icon: TrendingUp },
          { id: 'utilization', label: '2. Utilisasi & ROI Armada', icon: Gauge },
          { id: 'ar_aging', label: '3. Piutang (AR Aging) & Termin Tahunan', icon: CalendarClock },
          { id: 'operations', label: '4. Operasional, SDM & Risiko Telemetri', icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as ReportTab)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-primary-slate text-white shadow-sm'
                  : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: EXECUTIVE & CASHFLOW */}
      {activeTab === 'executive' && executive && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Realized Revenue</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-[#009668]">
                Rp {executive.kpis.realized_income.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {executive.kpis.scoped_rental_count} kontrak pada periode
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Realized Expense</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-error">
                Rp {executive.kpis.realized_expense.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                Servis, BBM, Gaji &amp; Ops
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Net Profit &amp; Margin</span>
              <p
                className={`mt-1 font-telemetry text-xl font-bold ${
                  executive.kpis.net_profit >= 0 ? 'text-on-surface' : 'text-error'
                }`}
              >
                Rp {executive.kpis.net_profit.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 font-telemetry text-[11px] font-semibold text-secondary">
                Margin: {executive.kpis.profit_margin_pct}%
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Piutang &amp; Postpaid</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-amber-600 dark:text-amber-400">
                Rp {executive.kpis.outstanding_receivables.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 font-telemetry text-[11px] text-on-surface-variant">
                Berjalan (Draft): Rp {executive.kpis.postpaid_draft_pipeline.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Annual MRR &amp; Escrow</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-secondary">
                Rp {executive.kpis.active_annual_mrr.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 font-telemetry text-[11px] text-on-surface-variant">
                Escrow Held: Rp {executive.kpis.escrow_held_balance.toLocaleString('id-ID')}
              </p>
            </div>
          </div>

          {/* Actionable Insights Banner */}
          {executive.insights.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {executive.insights.map((ins, i) => (
                <div
                  key={`${ins.title}-${i}`}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-4 ${
                    ins.severity === 'critical'
                      ? 'border-error/40 bg-error-container/30'
                      : ins.severity === 'warning'
                        ? 'border-amber-400/50 bg-amber-50/70 dark:bg-amber-950/30'
                        : 'border-secondary/30 bg-secondary/5'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-on-surface">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          ins.severity === 'critical'
                            ? 'text-error'
                            : ins.severity === 'warning'
                              ? 'text-amber-600'
                              : 'text-secondary'
                        }`}
                      />
                      {ins.title}
                    </div>
                    <p className="mt-1 text-xs text-on-surface-variant">{ins.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(ins.action_path)}
                    className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-secondary hover:underline"
                  >
                    {ins.action_label} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Cashflow Trend (Vertical Bar / Line Chart with Toggle) */}
          <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {chartType === 'bar' ? (
                  <BarChart3 className="h-4 w-4 text-secondary" />
                ) : (
                  <TrendingUp className="h-4 w-4 text-secondary" />
                )}
                <h2 className="label-caps text-on-surface-variant">
                  Tren Pemasukan vs Pengeluaran ({formatAuditDate(executive.period.start_date)} s/d{' '}
                  {formatAuditDate(executive.period.end_date)})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#009668]" /> Pemasukan
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-error" /> Pengeluaran
                </span>
                <div className="no-print inline-flex rounded-md border border-outline-variant bg-surface-container-low p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartType('bar')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      chartType === 'bar'
                        ? 'bg-primary-slate text-white shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <BarChart3 className="h-3 w-3" /> Batang
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartType('line')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      chartType === 'line'
                        ? 'bg-primary-slate text-white shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <TrendingUp className="h-3 w-3" /> Garis
                  </button>
                </div>
              </div>
            </div>
            {executive.cashflow_trend.length === 0 ? (
              <p className="py-6 text-center text-xs text-on-surface-variant">
                Belum ada transaksi terealisasi pada rentang filter ini.
              </p>
            ) : (() => {
              const rows = executive.cashflow_trend;
              const formatCompactRp = (val: number) => {
                if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace('.0', '')} jt`;
                if (val >= 1_000) return `${Math.round(val / 1_000)} rb`;
                return String(Math.round(val));
              };
              const hovered = hoveredIdx !== null ? rows[hoveredIdx] : null;

              if (chartType === 'bar') {
                return (
                  <div className="space-y-2">
                    <div className="flex h-64 gap-3 pt-2">
                      {/* Y-Axis Scale */}
                      <div className="flex h-full flex-col justify-between pb-6 text-right font-telemetry text-[10px] text-on-surface-variant">
                        <span>{formatCompactRp(maxCashflowVal)}</span>
                        <span>{formatCompactRp(maxCashflowVal * 0.75)}</span>
                        <span>{formatCompactRp(maxCashflowVal * 0.5)}</span>
                        <span>{formatCompactRp(maxCashflowVal * 0.25)}</span>
                        <span>0</span>
                      </div>
                      {/* Vertical Bars Canvas */}
                      <div className="relative flex-1 overflow-x-auto">
                        <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
                          {[0, 1, 2, 3, 4].map((g) => (
                            <div key={g} className="w-full border-t border-dashed border-surface-container" />
                          ))}
                        </div>
                        <div className="relative z-10 flex h-full min-w-full items-end gap-2">
                          {rows.map((pt, idx) => {
                            const incPct = pt.income > 0 ? Math.max(3, (pt.income / maxCashflowVal) * 100) : 0;
                            const expPct = pt.expense > 0 ? Math.max(3, (pt.expense / maxCashflowVal) * 100) : 0;
                            const isHovered = hoveredIdx === idx;
                            return (
                              <div
                                key={pt.period}
                                onMouseEnter={() => setHoveredIdx(idx)}
                                onMouseLeave={() => setHoveredIdx(null)}
                                className={`flex h-full min-w-[44px] flex-1 flex-col items-center justify-end rounded px-1 transition-colors ${
                                  isHovered ? 'bg-surface-container-low/80' : ''
                                }`}
                              >
                                <div className="flex h-full w-full items-end justify-center gap-1 pb-1">
                                  <div
                                    className="w-3.5 rounded-t bg-[#009668] transition-all duration-300 sm:w-4"
                                    style={{ height: `${incPct}%` }}
                                    title={`Pemasukan ${pt.label}: Rp ${pt.income.toLocaleString('id-ID')}`}
                                  />
                                  <div
                                    className="w-3.5 rounded-t bg-error transition-all duration-300 sm:w-4"
                                    style={{ height: `${expPct}%` }}
                                    title={`Pengeluaran ${pt.label}: Rp ${pt.expense.toLocaleString('id-ID')}`}
                                  />
                                </div>
                                <span className="h-5 whitespace-nowrap pt-1 font-telemetry text-[10px] font-semibold text-on-surface-variant">
                                  {pt.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {hovered && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-1.5 font-telemetry text-[11px]">
                        <span className="font-bold text-on-surface">Periode {hovered.label}</span>
                        <div className="flex flex-wrap items-center gap-4">
                          <span className="text-[#009668]">
                            Pemasukan: +Rp {hovered.income.toLocaleString('id-ID')}
                          </span>
                          <span className="text-error">
                            Pengeluaran: -Rp {hovered.expense.toLocaleString('id-ID')}
                          </span>
                          <span className="font-bold text-on-surface">
                            Net: Rp {hovered.net_profit.toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              // Line Chart SVG
              const svgW = 760;
              const svgH = 220;
              const padL = 52;
              const padR = 20;
              const padT = 16;
              const padB = 28;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;
              const count = rows.length;
              const getX = (i: number) =>
                count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
              const getY = (val: number) =>
                padT + plotH - Math.min(1, Math.max(0, val / maxCashflowVal)) * plotH;

              const incomePoints = rows.map((r, i) => `${getX(i)},${getY(r.income)}`).join(' ');
              const expensePoints = rows.map((r, i) => `${getX(i)},${getY(r.expense)}`).join(' ');
              const incomeArea =
                count > 0
                  ? `${getX(0)},${padT + plotH} ${incomePoints} ${getX(count - 1)},${padT + plotH}`
                  : '';

              return (
                <div className="space-y-2">
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="h-60 w-full min-w-[520px]"
                      role="img"
                      aria-label="Grafik Garis Tren Pemasukan vs Pengeluaran"
                    >
                      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y = padT + plotH * (1 - ratio);
                        return (
                          <g key={ratio}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={svgW - padR}
                              y2={y}
                              stroke="currentColor"
                              className="text-surface-container"
                              strokeDasharray="4 4"
                            />
                            <text
                              x={padL - 8}
                              y={y + 3}
                              textAnchor="end"
                              className="fill-on-surface-variant font-telemetry text-[10px]"
                            >
                              {formatCompactRp(maxCashflowVal * ratio)}
                            </text>
                          </g>
                        );
                      })}

                      {count > 1 && (
                        <polygon points={incomeArea} fill="#009668" fillOpacity="0.08" />
                      )}

                      <polyline
                        fill="none"
                        stroke="#009668"
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={incomePoints}
                      />
                      <polyline
                        fill="none"
                        stroke="#DC2626"
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={expensePoints}
                      />

                      {rows.map((pt, idx) => {
                        const x = getX(idx);
                        const yInc = getY(pt.income);
                        const yExp = getY(pt.expense);
                        const active = hoveredIdx === idx;
                        return (
                          <g
                            key={pt.period}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            className="cursor-pointer"
                          >
                            {active && (
                              <line
                                x1={x}
                                y1={padT}
                                x2={x}
                                y2={padT + plotH}
                                stroke="currentColor"
                                className="text-secondary/40"
                                strokeWidth={1}
                              />
                            )}
                            <circle
                              cx={x}
                              cy={yInc}
                              r={active ? 5.5 : 4}
                              fill="#009668"
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                            <circle
                              cx={x}
                              cy={yExp}
                              r={active ? 5.5 : 4}
                              fill="#DC2626"
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                            <text
                              x={x}
                              y={svgH - 6}
                              textAnchor="middle"
                              className="fill-on-surface-variant font-telemetry text-[10px]"
                            >
                              {pt.label}
                            </text>
                            <rect
                              x={x - 16}
                              y={padT}
                              width={32}
                              height={plotH + 16}
                              fill="transparent"
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                  {hovered && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-surface-container bg-surface-container-low px-3 py-1.5 font-telemetry text-[11px]">
                      <span className="font-bold text-on-surface">Periode {hovered.label}</span>
                      <div className="flex flex-wrap items-center gap-4">
                        <span className="text-[#009668]">
                          Pemasukan: +Rp {hovered.income.toLocaleString('id-ID')}
                        </span>
                        <span className="text-error">
                          Pengeluaran: -Rp {hovered.expense.toLocaleString('id-ID')}
                        </span>
                        <span className="font-bold text-on-surface">
                          Net: Rp {hovered.net_profit.toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Package & Billing Cycle Breakdowns */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
              <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
                <h2 className="label-caps text-on-surface-variant">
                  Komposisi per Paket Layanan
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full card-table text-left text-xs">
                  <thead className="border-b border-surface-container bg-surface-container-low/50">
                    <tr>
                      <th className="label-caps px-3 py-2 text-on-surface-variant">Paket</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Kontrak</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Nilai Kontrak</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Tertagih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container">
                    {executive.revenue_by_package.map((row) => (
                      <tr key={row.service_package}>
                        <td className="px-3 py-2.5 font-semibold text-on-surface">
                          {PACKAGE_LABELS[row.service_package] ?? row.service_package}
                        </td>
                        <td className="px-3 py-2.5 text-right font-telemetry">{row.contract_count}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry">
                          Rp {row.contract_value.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-semibold text-[#009668]">
                          Rp {row.collected_amount.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
              <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
                <h2 className="label-caps text-on-surface-variant">
                  Realisasi per Skema Tagihan (Prepaid vs Postpaid vs Bulanan)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full card-table text-left text-xs">
                  <thead className="border-b border-surface-container bg-surface-container-low/50">
                    <tr>
                      <th className="label-caps px-3 py-2 text-on-surface-variant">Skema</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Qty</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Dibayar</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Sisa Tagihan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container">
                    {executive.revenue_by_billing_cycle.map((row) => (
                      <tr key={row.billing_cycle}>
                        <td className="px-3 py-2.5 font-semibold text-on-surface">
                          {BILLING_LABELS[row.billing_cycle] ?? row.billing_cycle}
                        </td>
                        <td className="px-3 py-2.5 text-right font-telemetry">{row.contract_count}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-[#009668]">
                          Rp {row.total_paid.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-semibold text-amber-600">
                          Rp {row.outstanding.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FLEET UTILIZATION & ROI */}
      {activeTab === 'utilization' && utilization && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Total Armada Aktif</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-on-surface">
                {utilization.summary.vehicle_count} Unit
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                Rentang {utilization.period.calendar_days} hari kalender
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Rata-Rata Utilisasi</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-secondary">
                {utilization.summary.avg_utilization_pct}%
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Rata-Rata RevPAV / Hari</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-[#009668]">
                Rp {utilization.summary.avg_revpav.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Unit Biaya Tinggi (&gt;40%)</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-error">
                {utilization.summary.high_cost_units} Unit
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
              <h2 className="label-caps text-on-surface-variant">
                Peringkat Utilisasi, Downtime &amp; Net ROI Per Unit
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full card-table text-left text-xs">
                <thead className="border-b border-surface-container bg-surface-container-low/50">
                  <tr>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Unit</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Distribusi Hari</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Utilisasi</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Pendapatan</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Total Biaya</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Net ROI</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">RevPAV</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kesehatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {utilPager.paginatedItems.map((v) => {
                    const total = Math.max(1, v.rented_days + v.maintenance_days + v.idle_days);
                    return (
                      <tr key={v.vehicle_id} className="align-middle hover:bg-surface-bright">
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="font-telemetry font-bold text-on-surface">{v.plate_number}</div>
                          <div className="text-[11px] text-on-surface-variant">
                            {v.brand} {v.model}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 lg:min-w-[170px]">
                          <div className="flex h-2 w-full overflow-hidden rounded bg-surface-container">
                            <div
                              className="bg-secondary"
                              style={{ width: `${(v.rented_days / total) * 100}%` }}
                              title={`Sewa: ${v.rented_days} hari`}
                            />
                            <div
                              className="bg-amber-500"
                              style={{ width: `${(v.maintenance_days / total) * 100}%` }}
                              title={`Garasi/Servis: ${v.maintenance_days} hari`}
                            />
                          </div>
                          <div className="mt-1 font-telemetry text-[10px] text-on-surface-variant">
                            Sewa {v.rented_days}h • Servis {v.maintenance_days}h • Idle {v.idle_days}h
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-bold text-secondary">
                          {v.utilization_pct}%
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-[#009668]">
                          Rp {v.revenue.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-error">
                          Rp {v.total_expense.toLocaleString('id-ID')}
                          <div className="text-[10px] text-on-surface-variant">
                            ({v.cost_to_income_pct}%)
                          </div>
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-bold ${
                            v.net_roi >= 0 ? 'text-on-surface' : 'text-error'
                          }`}
                        >
                          Rp {v.net_roi.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry">
                          Rp {v.revpav.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <StatusChip
                            variant={
                              v.health_status === 'optimal'
                                ? 'active'
                                : v.health_status === 'high_cost'
                                  ? 'alert'
                                  : v.health_status === 'underutilized'
                                    ? 'warning'
                                    : 'idle'
                            }
                            label={v.health_status.toUpperCase()}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={utilPager.page}
              lastPage={utilPager.lastPage}
              perPage={utilPager.perPage}
              total={utilPager.total}
              from={utilPager.from}
              to={utilPager.to}
              onPageChange={utilPager.setPage}
              onPerPageChange={utilPager.setPerPage}
              unitLabel="unit"
            />
          </div>
        </div>
      )}

      {/* TAB 3: AR AGING, RECURRING SCHEDULE & ESCROW */}
      {activeTab === 'ar_aging' && receivables && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { key: 'not_due', title: 'Belum Jatuh Tempo', cls: 'text-secondary' },
              { key: 'days_1_7', title: 'Telat 1 – 7 Hari', cls: 'text-amber-600' },
              { key: 'days_8_30', title: 'Telat 8 – 30 Hari', cls: 'text-orange-600' },
              { key: 'over_30', title: 'Telat > 30 Hari', cls: 'text-error' },
            ].map((b) => {
              const bucket =
                receivables.ar_aging[b.key as keyof typeof receivables.ar_aging];
              return (
                <div
                  key={b.key}
                  className="rounded-lg border border-surface-container bg-surface-container-lowest p-4"
                >
                  <span className="label-caps text-on-surface-variant">{b.title}</span>
                  <p className={`mt-1 font-telemetry text-xl font-bold ${b.cls}`}>
                    Rp {bucket.amount.toLocaleString('id-ID')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-on-surface-variant">
                    {bucket.count} invoice terbuka
                  </p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Collection Rate Postpaid</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-[#009668]">
                {receivables.postpaid_collection_rate_pct}%
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                Kontrak postpaid selesai
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Postpaid Berjalan (Draft)</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-on-surface">
                Rp {receivables.postpaid_draft_amount.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {receivables.postpaid_draft_count} unit masih disewa
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Escrow Deposit Mengendap</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-secondary">
                Rp {receivables.escrow_summary.held_amount.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {receivables.escrow_summary.awaiting_reconciliation_count} menunggu rekonsiliasi
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Rata-Rata Rekonsiliasi</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-on-surface">
                {receivables.escrow_summary.avg_reconcile_hours} Jam
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                Applied: Rp {receivables.escrow_summary.total_applied.toLocaleString('id-ID')}
              </p>
            </div>
          </div>

          {/* Upcoming Recurring Monthly Invoices */}
          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container bg-surface-container-low px-4 py-3">
              <h2 className="label-caps text-on-surface-variant">
                Jadwal Penerbitan Invoice Bulanan Kontrak Tahunan ({receivables.recurring_schedule_upcoming.length})
              </h2>
              {canRunCron && (
                <div className="no-print flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setMonth(d.getMonth() + 1);
                      setSimDate(toYmd(d));
                    }}
                    className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-[11px] font-semibold text-on-surface hover:border-secondary"
                  >
                    +1 Bln
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setMonth(d.getMonth() + 3);
                      setSimDate(toYmd(d));
                    }}
                    className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-[11px] font-semibold text-on-surface hover:border-secondary"
                  >
                    +3 Bln
                  </button>
                  <IdDateInput
                    value={simDate}
                    onChange={setSimDate}
                    title="Tanggal Simulasi Cron"
                    className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs"
                  />
                  <button
                    type="button"
                    disabled={runningCron}
                    onClick={() => handleRunCronSimulation()}
                    className="inline-flex h-8 items-center gap-1.5 rounded bg-primary-slate px-3 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${runningCron ? 'animate-spin' : ''}`} />
                    {runningCron ? 'Menjalankan...' : 'Jalankan / Simulasi Cron'}
                  </button>
                </div>
              )}
            </div>
            {cronResultMsg && (
              <div className="border-b border-surface-container bg-[#ECFDF5] px-4 py-2 text-xs font-medium text-[#009668]">
                {cronResultMsg}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full card-table text-left text-xs">
                <thead className="border-b border-surface-container bg-surface-container-low/50">
                  <tr>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Kontrak &amp; Unit</th>
                    <th className="label-caps px-3 py-2 text-on-surface-variant">Penyewa</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Progres Termin</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Timing</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-right text-on-surface-variant">Nominal / Bln</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Jadwal Terbit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {receivables.recurring_schedule_upcoming.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-on-surface-variant">
                        Tidak ada jadwal termin bulanan aktif saat ini.
                      </td>
                    </tr>
                  ) : (
                    receivables.recurring_schedule_upcoming.map((s) => (
                      <tr key={s.rental_id} className="hover:bg-surface-bright">
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="font-telemetry font-bold text-on-surface">{s.rental_code}</div>
                          <div className="font-telemetry text-[11px] text-secondary">{s.plate_number}</div>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-on-surface">{s.customer_name}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-telemetry">
                          {s.issued_periods} / {s.total_periods} termin
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 uppercase text-on-surface-variant">
                          {s.monthly_billing_timing}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-semibold">
                          Rp {s.monthly_recurring_amount.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-secondary">
                          {formatAuditDate(s.next_billing_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Open & Overdue Invoices */}
          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
              <h2 className="label-caps text-on-surface-variant">
                Daftar Piutang Invoice Terbuka ({receivables.overdue_invoices.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full card-table text-left text-xs">
                <thead className="border-b border-surface-container bg-surface-container-low/50">
                  <tr>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">No. Invoice</th>
                    <th className="label-caps px-3 py-2 text-on-surface-variant">Kontrak &amp; Penyewa</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Jatuh Tempo</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-on-surface-variant">Status</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-right text-on-surface-variant">Sisa Tagihan</th>
                    <th className="label-caps whitespace-nowrap px-3 py-2 text-right text-on-surface-variant">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {arPager.paginatedItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-on-surface-variant">
                        Semua tagihan invoice sudah lunas.
                      </td>
                    </tr>
                  ) : (
                    arPager.paginatedItems.map((inv) => (
                      <tr key={inv.invoice_id} className="hover:bg-surface-bright">
                        <td className="whitespace-nowrap px-3 py-2.5 font-telemetry font-bold">
                          {inv.invoice_number}
                          <div className="text-[10px] font-normal uppercase text-on-surface-variant">
                            {BILLING_LABELS[inv.billing_cycle] ?? inv.billing_cycle}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-on-surface">{inv.customer_name}</div>
                          <div className="font-telemetry text-[11px] text-secondary">{inv.rental_code}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-telemetry">
                          {formatAuditDate(inv.due_date)}
                          {inv.days_overdue > 0 && (
                            <span className="ml-1.5 rounded bg-error-container px-1.5 py-0.5 text-[10px] font-bold text-error">
                              Telat {inv.days_overdue}h
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <StatusChip
                            variant={inv.status === 'partial' ? 'warning' : 'alert'}
                            label={inv.status.toUpperCase()}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry font-bold text-error">
                          Rp {inv.remaining_due.toLocaleString('id-ID')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          {canPayInvoice && (
                            <button
                              type="button"
                              disabled={payingId === inv.invoice_id}
                              onClick={() => handleQuickPayInvoice(inv.invoice_id)}
                              className="inline-flex items-center gap-1 rounded bg-secondary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {payingId === inv.invoice_id ? '...' : 'Lunasi'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={arPager.page}
              lastPage={arPager.lastPage}
              perPage={arPager.perPage}
              total={arPager.total}
              from={arPager.from}
              to={arPager.to}
              onPageChange={arPager.setPage}
              onPerPageChange={arPager.setPerPage}
              unitLabel="invoice"
            />
          </div>
        </div>
      )}

      {/* TAB 4: OPERATIONS, SDM & TELEMETRY RISK */}
      {activeTab === 'operations' && operations && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Realisasi Uang Jalan</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-on-surface">
                Rp {operations.driver_settlement.total_spent.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                Dari alokasi Rp {operations.driver_settlement.total_allocated.toLocaleString('id-ID')} (
                {operations.driver_settlement.unsettled_advances} belum settle)
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Total Payout Supir (Paid)</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-secondary">
                Rp {operations.driver_settlement.payout_paid_total.toLocaleString('id-ID')}
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {operations.driver_settlement.payout_pending_count} payout tertunda
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Rasio Return Terlambat</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-amber-600">
                {operations.operational_rates.late_return_rate_pct}%
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {operations.operational_rates.late_returns} dari{' '}
                {operations.operational_rates.completed_rentals} sewa selesai
              </p>
            </div>
            <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
              <span className="label-caps text-on-surface-variant">Rasio Pembatalan &amp; Insiden</span>
              <p className="mt-1 font-telemetry text-xl font-bold text-error">
                {operations.operational_rates.cancellation_rate_pct}%
              </p>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {operations.operational_rates.cancelled_rentals} batal •{' '}
                {operations.operational_rates.incident_count} insiden
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
              <div className="flex items-center gap-2 border-b border-surface-container bg-surface-container-low px-4 py-3">
                <Wallet className="h-4 w-4 text-secondary" />
                <h2 className="label-caps text-on-surface-variant">
                  Rincian Biaya Perjalanan Supir &amp; Peringatan Telemetri
                </h2>
              </div>
              <div className="grid grid-cols-1 divide-y divide-surface-container sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="p-4 space-y-2 text-xs">
                  <div className="label-caps text-[10px] text-on-surface-variant">Biaya Trip per Kategori</div>
                  {operations.driver_settlement.expenses_by_category.length === 0 ? (
                    <p className="text-on-surface-variant">Tidak ada pengeluaran trip.</p>
                  ) : (
                    operations.driver_settlement.expenses_by_category.map((e) => (
                      <div key={e.category} className="flex justify-between">
                        <span className="uppercase">{e.category} ({e.count})</span>
                        <span className="font-telemetry font-semibold">
                          Rp {e.amount.toLocaleString('id-ID')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <div className="label-caps text-[10px] text-on-surface-variant">Alert GPS / Keamanan</div>
                  {operations.telemetry_alerts.length === 0 ? (
                    <p className="text-on-surface-variant">Tidak ada alert telemetri pada periode ini.</p>
                  ) : (
                    operations.telemetry_alerts.map((a) => (
                      <div key={a.type} className="flex justify-between">
                        <span className="uppercase">{a.type.replaceAll('_', ' ')}</span>
                        <span className="font-telemetry font-semibold">
                          {a.total} total ({a.unresolved} aktif)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
              <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
                <h2 className="label-caps text-on-surface-variant">
                  Unit dengan Skor Risiko Tertinggi
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full card-table text-left text-xs">
                  <thead className="border-b border-surface-container bg-surface-container-low/50">
                    <tr>
                      <th className="label-caps px-3 py-2 text-on-surface-variant">Unit</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Alert</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Insiden</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Telat Return</th>
                      <th className="label-caps px-3 py-2 text-right text-on-surface-variant">Skor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container">
                    {operations.top_risk_units.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-on-surface-variant">
                          Seluruh armada beroperasi aman tanpa catatan risiko.
                        </td>
                      </tr>
                    ) : (
                      operations.top_risk_units.map((u) => (
                        <tr key={u.vehicle_id}>
                          <td className="px-3 py-2">
                            <div className="font-telemetry font-bold text-on-surface">{u.plate_number}</div>
                            <div className="text-[10px] text-on-surface-variant">{u.vehicle_name}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-telemetry">{u.alert_count}</td>
                          <td className="px-3 py-2 text-right font-telemetry text-error">{u.incident_count}</td>
                          <td className="px-3 py-2 text-right font-telemetry text-amber-600">{u.late_return_count}</td>
                          <td className="px-3 py-2 text-right font-telemetry font-bold">{u.risk_score}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
