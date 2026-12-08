import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { Ban, Check, Download, Edit3, Plus, Printer, ShieldCheck, X } from 'lucide-react';
import {
  api,
  fetchDepositReconciliationQueue,
  hasAnyPermission,
  hasPermission,
  type FinancialTransaction,
  type ProfitLossReport,
  type UserRole,
  type Vehicle,
} from '../lib/api';
import { DepositReconciliationPanel } from '../components/DepositReconciliationPanel';
import { StatusChip } from '../components/StatusChip';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';
import { UnitProfitabilityAuditModal } from '../components/UnitProfitabilityAuditModal';
import { IdDateInput } from '../components/DateInput';
import { formatAuditDateTime } from '../lib/formatDate';

interface FinanceViewProps {
  report: ProfitLossReport | null;
  transactions: FinancialTransaction[];
  vehicles: Vehicle[];
  userRole: UserRole;
  userPermissions?: string[];
  searchQuery?: string;
  onRefresh: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  rental_fee: 'Pendapatan Sewa Unit',
  late_fee: 'Denda Keterlambatan',
  damage_compensation: 'Klaim Kerusakan',
  security_deposit: 'Deposit Jaminan (Escrow)',
  cancellation_fee: 'Hangus Pembatalan Booking',
  cleaning_fee: 'Biaya Pembersihan / Salon',
  deposit_offset: 'Penyesuaian Potong Deposit',
  trip_operational_expense: 'Tol, BBM & Uang Jalan Trip',
  driver_payroll: 'Gaji Supir Tetap',
  driver_trip_fee: 'Fee Trip Supir Freelance',
  maintenance: 'Servis / Oli / Ban',
  stnk_tax: 'STNK / Asuransi',
  gps_quota: 'Kuota GPS',
  fuel: 'BBM Langsung',
  general_expense: 'Operasional Umum',
};

export function FinanceView({
  report,
  transactions,
  vehicles,
  userRole,
  userPermissions,
  searchQuery = '',
  onRefresh,
}: FinanceViewProps) {
  const authUser = { role: userRole, permissions: userPermissions };
  const canApproveAdjustment = hasPermission(authUser, 'finance.approve_adjustment');
  const canVoidTransaction = hasPermission(authUser, 'finance.void');
  const canReconcileDeposit = hasAnyPermission(authUser, ['finance.verify', 'rentals.complete']);
  const [activeTab, setActiveTab] = useState<'pnl' | 'deposits'>('pnl');
  const [awaitingDepositCount, setAwaitingDepositCount] = useState<number>(0);

  useEffect(() => {
    fetchDepositReconciliationQueue('awaiting')
      .then((res) => setAwaitingDepositCount(res.data.summary.awaiting_reconciliation_count))
      .catch(() => {});
  }, [transactions.length]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [periodReport, setPeriodReport] = useState<ProfitLossReport | null>(null);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [exporting, setExporting] = useState<'profit_loss' | 'transactions' | null>(null);
  const [auditVehicleId, setAuditVehicleId] = useState<number | null>(null);

  useEffect(() => {
    if (!startDate && !endDate) {
      setPeriodReport(null);
      return;
    }
    let cancelled = false;
    setLoadingPeriod(true);
    api
      .get<ProfitLossReport>('/finance/reports/profit-loss', {
        params: {
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        },
      })
      .then((res) => {
        if (!cancelled) setPeriodReport(res.data);
      })
      .finally(() => {
        if (!cancelled) setLoadingPeriod(false);
      });
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, transactions.length]);

  const activeReport = startDate || endDate ? (periodReport ?? report) : report;

  const summary = activeReport?.summary ?? {
    total_income: 0,
    total_expense: 0,
    net_profit: 0,
    pending_receivables: 0,
    pending_payables: 0,
  };

  const perVehicleRows = activeReport?.per_vehicle ?? [];
  const totalUnitIncomeBase = Math.max(
    summary.total_income,
    perVehicleRows.reduce((acc, r) => acc + Number(r.total_income || 0), 0)
  );
  const totalUnitExpenseBase = Math.max(
    summary.total_expense,
    perVehicleRows.reduce((acc, r) => acc + Number(r.total_expense || 0), 0)
  );

  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'approved' | 'pending_approval' | 'rejected'>('all');
  const [localSearch, setLocalSearch] = useState('');

  const filteredTransactions = transactions.filter((trx) => {
    if (filterType !== 'all' && trx.type !== filterType) return false;
    if (filterCategory !== 'all' && trx.category !== filterCategory) return false;
    if (filterStatus !== 'all' && trx.approval_status !== filterStatus) return false;
    if (startDate || endDate) {
      const trxDate = String(trx.transaction_date ?? '').slice(0, 10);
      if (startDate && trxDate < startDate) return false;
      if (endDate && trxDate > endDate) return false;
    }
    const catLabel = CATEGORY_LABELS[trx.category] ?? trx.category;
    return (
      matchesSearchQuery(searchQuery, trx.transaction_code, trx.notes, catLabel, trx.amount) &&
      matchesSearchQuery(localSearch, trx.transaction_code, trx.notes, catLabel, trx.amount)
    );
  });
  const trxPager = useClientPagination(filteredTransactions, 15);

  const handleExportCsv = async (scope: 'profit_loss' | 'transactions') => {
    setExporting(scope);
    try {
      const res = await api.get<Blob>('/finance/export', {
        params: {
          scope,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          type: scope === 'transactions' && filterType !== 'all' ? filterType : undefined,
          category: scope === 'transactions' && filterCategory !== 'all' ? filterCategory : undefined,
          approval_status:
            scope === 'transactions' && filterStatus !== 'all' ? filterStatus : undefined,
        },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `laporan-${scope === 'profit_loss' ? 'laba-rugi' : 'jurnal'}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState('maintenance');
  const [amount, setAmount] = useState(250000);
  const [vehicleId, setVehicleId] = useState<string>('');
  const [bankInfo, setBankInfo] = useState('');
  const [notes, setNotes] = useState('');

  // Adjustment, Verification & Void modal state
  const [adjTarget, setAdjTarget] = useState<FinancialTransaction | null>(null);
  const [adjMode, setAdjMode] = useState<'request' | 'approve' | 'verify' | 'void'>('request');
  const [adjAmount, setAdjAmount] = useState(0);
  const [adjBankInfo, setAdjBankInfo] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const handleCreateTransaction = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/finance/transactions', {
      type,
      category,
      amount,
      vehicle_id: vehicleId ? Number(vehicleId) : null,
      bank_account_info: bankInfo || null,
      notes: notes || null,
      idempotency_key: crypto.randomUUID(),
    });
    setNotes('');
    setBankInfo('');
    setShowForm(false);
    onRefresh();
  };

  const handleAdjustmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjTarget) return;

    if (adjMode === 'verify') {
      await api.post(`/finance/transactions/${adjTarget.id}/verify`, {
        bank_account_info: adjBankInfo || null,
        reason: adjReason || 'Verified maintenance expense',
      });
    } else if (adjMode === 'void' && canVoidTransaction) {
      await api.post(`/finance/transactions/${adjTarget.id}/void`, {
        reason: adjReason,
      });
    } else if (adjMode === 'approve' && canApproveAdjustment) {
      await api.post(`/finance/transactions/${adjTarget.id}/approve-adjustment`, {
        amount: adjAmount,
        reason: adjReason,
      });
    } else {
      await api.post(`/finance/transactions/${adjTarget.id}/request-adjustment`, {
        new_amount: adjAmount,
        reason: adjReason,
      });
    }

    setAdjTarget(null);
    setAdjReason('');
    setAdjBankInfo('');
    onRefresh();
  };

  return (
    <div className="space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            Atomic Accounting &amp; Idempotency Ledger
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Keuangan &amp; Profitabilitas Armada
          </h1>
          {(startDate || endDate) && (
            <p className="mt-0.5 font-telemetry text-[11px] text-secondary">
              Periode Laporan: {startDate || 'Awal'} s/d {endDate || 'Sekarang'}
              {loadingPeriod ? ' • Memuat...' : ''}
            </p>
          )}
        </div>
        <div className="no-print flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="inline-flex max-w-full overflow-x-auto whitespace-nowrap rounded border border-outline-variant bg-surface-container-lowest p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('pnl')}
              className={`rounded px-3 py-1.5 transition-colors ${
                activeTab === 'pnl'
                  ? 'bg-primary-slate text-white'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Laba Rugi &amp; Jurnal
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('deposits')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors ${
                activeTab === 'deposits'
                  ? 'bg-secondary text-white'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Rekonsiliasi Deposit
              {awaitingDepositCount > 0 && (
                <span className="rounded-full bg-[#F59E0B] px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-white">
                  {awaitingDepositCount}
                </span>
              )}
            </button>
          </div>
          {activeTab === 'pnl' && (
            <>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExportCsv('profit_loss')}
                className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-surface-container-low disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-secondary" />
                {exporting === 'profit_loss' ? 'Mengekspor...' : 'Export Laba/Rugi CSV'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExportCsv('transactions')}
                className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-surface-container-low disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-secondary" />
                {exporting === 'transactions' ? 'Mengekspor...' : 'Export Jurnal CSV'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-surface-container-low"
              >
                <Printer className="h-3.5 w-3.5 text-on-surface-variant" /> Cetak Laporan
              </button>
              <button
                type="button"
                onClick={() => setShowForm((s) => !s)}
                className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
              >
                <Plus className="h-4 w-4" /> Catat Transaksi
              </button>
            </>
          )}
        </div>
      </div>

      {activeTab === 'deposits' ? (
        <DepositReconciliationPanel
          canReconcile={canReconcileDeposit}
          onSettled={onRefresh}
          onSummaryChange={(s) => setAwaitingDepositCount(s.awaiting_reconciliation_count)}
        />
      ) : (
        <>

      {/* Period Date Filter Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-2.5 rounded-lg border border-surface-container bg-surface-container-lowest px-4 py-2.5 text-xs">
        <span className="label-caps text-on-surface-variant">Filter Periode Laporan:</span>
        <IdDateInput
          value={startDate}
          onChange={(val) => {
            setStartDate(val);
            trxPager.setPage(1);
          }}
          className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
        />
        <span className="text-on-surface-variant">s/d</span>
        <IdDateInput
          value={endDate}
          onChange={(val) => {
            setEndDate(val);
            trxPager.setPage(1);
          }}
          className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
        />
        {(startDate || endDate) && (
          <button
            type="button"
            onClick={() => {
              setStartDate('');
              setEndDate('');
              trxPager.setPage(1);
            }}
            className="font-semibold text-secondary hover:underline"
          >
            Reset Periode
          </button>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={handleCreateTransaction}
          className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-6"
        >
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'income' | 'expense')}
            className="h-9 rounded border border-outline-variant px-2 text-xs"
          >
            <option value="expense">Pengeluaran (Expense)</option>
            <option value="income">Pemasukan (Income)</option>
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2 text-xs"
          >
            <option value="maintenance">Servis / Oli / Ban</option>
            <option value="trip_operational_expense">Tol, BBM &amp; Uang Jalan Trip</option>
            <option value="driver_payroll">Gaji Supir Tetap</option>
            <option value="driver_trip_fee">Fee Trip Supir Freelance</option>
            <option value="stnk_tax">STNK / Asuransi</option>
            <option value="gps_quota">Kuota GPS</option>
            <option value="fuel">BBM</option>
            <option value="general_expense">Operasional Umum</option>
            <option value="rental_fee">Biaya Sewa</option>
            <option value="late_fee">Denda Keterlambatan</option>
          </select>
          <input
            type="number"
            min={1}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            required
            placeholder="Nominal (Rp)"
            className="h-9 rounded border border-outline-variant px-2.5 font-telemetry text-xs"
          />
          <select
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            className="h-9 rounded border border-outline-variant px-2 text-xs"
          >
            <option value="">Umum (Non-Unit)</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate_number}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan transaksi..."
            className="h-9 rounded border border-outline-variant px-2.5 text-xs"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="h-9 flex-1 rounded bg-secondary px-3 text-xs font-semibold text-white hover:bg-secondary-sky"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="h-9 rounded border border-outline-variant px-3 text-xs font-semibold text-on-surface"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Summary Stat Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Pemasukan Terealisasi (Paid)</span>
          <p className="mt-2 font-telemetry text-2xl font-bold text-on-tertiary-container">
            Rp {summary.total_income.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Piutang Invoice / PO: Rp {Number(summary.pending_receivables ?? 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Pengeluaran Terealisasi (Paid)</span>
          <p className="mt-2 font-telemetry text-2xl font-bold text-error">
            Rp {summary.total_expense.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
            Menunggu Verifikasi: Rp {Number(summary.pending_payables ?? 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm">
          <span className="label-caps text-on-surface-variant">Laba Bersih (Net Profit)</span>
          <p className="mt-2 font-telemetry text-2xl font-bold text-on-surface">
            Rp {summary.net_profit.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-[11px] text-on-surface-variant">
            Termasuk biaya tol/BBM trip &amp; payroll supir
          </p>
        </div>
      </section>

      {/* Rekap Kategori Multi-Layanan */}
      {activeReport?.by_category && activeReport.by_category.length > 0 && (
        <section className="rounded-lg border border-surface-container bg-surface-container-lowest p-4">
          <h2 className="label-caps mb-3 text-on-surface-variant">
            Rekap Pemasukan &amp; Beban per Kategori
          </h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {activeReport.by_category.map((cat) => (
              <button
                key={`${cat.type}-${cat.category}`}
                type="button"
                onClick={() => {
                  setFilterType(cat.type);
                  setFilterCategory(cat.category);
                }}
                className="rounded border border-surface-container bg-surface-container-low px-3 py-2 text-left transition-colors hover:border-secondary"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-on-surface-variant">
                    {CATEGORY_LABELS[cat.category] ?? cat.category}
                  </span>
                  <span className="font-telemetry text-[10px] text-on-surface-variant">
                    {cat.tx_count}x
                  </span>
                </div>
                <div
                  className={`mt-1 font-telemetry text-sm font-bold ${
                    cat.type === 'income' ? 'text-on-tertiary-container' : 'text-error'
                  }`}
                >
                  {cat.type === 'income' ? '+' : '-'} Rp{' '}
                  {cat.total_amount.toLocaleString('id-ID')}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Per-Vehicle Profitability Table */}
      <section className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-container bg-surface-container-low px-4 py-2.5">
          <h2 className="label-caps text-on-surface-variant">Profitability Per Unit Kendaraan</h2>
          <span className="text-[11px] font-medium text-secondary">
            Klik baris kendaraan untuk membuka Modal Audit Detail
          </span>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low/50">
            <tr>
              <th className="label-caps whitespace-nowrap px-4 py-2 text-on-surface-variant">Plat Nomor</th>
              <th className="label-caps px-4 py-2 text-on-surface-variant">Unit</th>
              <th className="label-caps whitespace-nowrap px-4 py-2 text-right text-on-surface-variant">Pemasukan</th>
              <th className="label-caps whitespace-nowrap px-4 py-2 text-right text-on-surface-variant">Pengeluaran</th>
              <th className="label-caps whitespace-nowrap px-4 py-2 text-right text-on-surface-variant">Net Profit</th>
            </tr>
          </thead>
          <tbody>
            {perVehicleRows.map((row) => {
              const incomePct =
                totalUnitIncomeBase > 0
                  ? Math.min(100, Math.max(0, (Number(row.total_income || 0) / totalUnitIncomeBase) * 100))
                  : 0;
              const expensePct =
                totalUnitExpenseBase > 0
                  ? Math.min(100, Math.max(0, (Number(row.total_expense || 0) / totalUnitExpenseBase) * 100))
                  : 0;

              return (
                <Fragment key={row.vehicle_id}>
                  <tr
                    role="button"
                    tabIndex={0}
                    onClick={() => setAuditVehicleId(row.vehicle_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setAuditVehicleId(row.vehicle_id);
                      }
                    }}
                    title={`Klik untuk melihat Audit Profitabilitas ${row.plate_number}`}
                    className="group cursor-pointer hover:bg-surface-bright"
                  >
                    <td className="whitespace-nowrap px-4 pt-2 pb-1 font-telemetry text-xs font-bold text-on-surface group-hover:text-secondary">
                      {row.plate_number}
                    </td>
                    <td className="px-4 pt-2 pb-1 text-[13px] text-on-surface">
                      {row.brand} {row.model}
                    </td>
                    <td className="whitespace-nowrap px-4 pt-2 pb-1 text-right font-telemetry text-xs text-on-tertiary-container">
                      Rp {row.total_income.toLocaleString('id-ID')}
                    </td>
                    <td className="whitespace-nowrap px-4 pt-2 pb-1 text-right font-telemetry text-xs text-error">
                      Rp {row.total_expense.toLocaleString('id-ID')}
                    </td>
                    <td className="whitespace-nowrap px-4 pt-2 pb-1 text-right font-telemetry text-xs font-bold text-on-surface">
                      Rp {row.net_profit.toLocaleString('id-ID')}
                    </td>
                  </tr>
                  <tr
                    onClick={() => setAuditVehicleId(row.vehicle_id)}
                    className="cursor-pointer border-b border-surface-container last:border-b-0 hover:bg-surface-bright"
                  >
                    <td colSpan={5} className="px-4 pt-0 pb-2">
                      <div className="flex flex-col gap-0 overflow-hidden rounded-sm">
                        <div className="h-1.5 w-full bg-surface-container/60">
                          <div
                            className="h-full bg-tertiary-emerald transition-all duration-300"
                            style={{ width: `${incomePct}%` }}
                          />
                        </div>
                        <div className="h-1.5 w-full bg-surface-container/60">
                          <div
                            className="h-full bg-error-bright transition-all duration-300"
                            style={{ width: `${expensePct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
        </div>
      </section>

      {/* Recent Ledger Transactions */}
      <section className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-container bg-surface-container-low px-4 py-2.5">
          <h2 className="label-caps text-on-surface-variant">Jurnal Transaksi Terbaru</h2>
          <div className="flex flex-wrap items-center gap-2">
            <TableSearchInput
              value={localSearch}
              onChange={(val) => {
                setLocalSearch(val);
                trxPager.setPage(1);
              }}
              placeholder="Cari kode, kategori, catatan..."
              className="w-full sm:w-56"
            />
            <select
              value={filterType}
              onChange={(e) => {
                setFilterType(e.target.value as 'all' | 'income' | 'expense');
                trxPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
            >
              <option value="all">Semua Tipe</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>
            <select
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                trxPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
            >
              <option value="all">Semua Kategori</option>
              {Array.from(
                new Set([
                  ...Object.keys(CATEGORY_LABELS),
                  ...transactions.map((t) => t.category),
                ])
              ).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat] ?? cat}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value as typeof filterStatus);
                trxPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
            >
              <option value="all">Semua Status</option>
              <option value="approved">Approved</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="rejected">Void / Rejected</option>
            </select>
            {(filterType !== 'all' || filterCategory !== 'all' || filterStatus !== 'all' || localSearch !== '') && (
              <button
                type="button"
                onClick={() => {
                  setFilterType('all');
                  setFilterCategory('all');
                  setFilterStatus('all');
                  setLocalSearch('');
                  trxPager.setPage(1);
                }}
                className="text-xs font-semibold text-secondary hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low/50">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Tanggal Audit</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Tipe &amp; Kategori</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Catatan</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Nominal</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {trxPager.paginatedItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  Tidak ada transaksi yang sesuai filter atau pencarian.
                </td>
              </tr>
            ) : (
              trxPager.paginatedItems.map((trx) => {
                const trxDay = String(trx.transaction_date ?? '').slice(0, 10);
                const createdDay = String(trx.created_at ?? '').slice(0, 10);
                const hasBackdatedInput = createdDay !== '' && trxDay !== '' && createdDay !== trxDay;
                return (
              <tr key={trx.id} className="align-middle hover:bg-surface-bright">
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-semibold text-on-surface">
                  {trx.transaction_code}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[11px] text-on-surface">
                  <div>{formatAuditDateTime(trx.transaction_date)}</div>
                  {trx.voided_at && (
                    <div className="text-[10px] text-error">
                      Void: {formatAuditDateTime(trx.voided_at)}
                    </div>
                  )}
                  {!trx.voided_at && hasBackdatedInput && (
                    <div className="text-[10px] text-on-surface-variant">
                      Input: {formatAuditDateTime(trx.created_at)}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <div className="flex flex-col items-start gap-1">
                    <StatusChip
                      variant={trx.type === 'income' ? 'active' : 'alert'}
                      label={trx.type.toUpperCase()}
                    />
                    <span className="font-telemetry text-[11px] text-on-surface-variant">
                      {CATEGORY_LABELS[trx.category] ?? trx.category}
                    </span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <div className="flex flex-col items-start gap-1">
                    <StatusChip
                      variant={
                        trx.approval_status === 'rejected'
                          ? 'alert'
                          : trx.approval_status === 'pending_approval'
                            ? 'warning'
                            : 'idle'
                      }
                      label={
                        trx.voided_at || trx.approval_status === 'rejected'
                          ? 'VOID'
                          : trx.approval_status.replace('_', ' ').toUpperCase()
                      }
                    />
                    {trx.is_escrow && (
                      <StatusChip variant="warning" label="ESCROW" />
                    )}
                    {trx.payment_status !== 'paid' && trx.approval_status !== 'rejected' && (
                      <StatusChip
                        variant="alert"
                        label={trx.payment_status.toUpperCase()}
                      />
                    )}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs leading-snug text-on-surface-variant lg:min-w-[140px] lg:max-w-[230px]">
                  {trx.notes ?? '-'}
                </td>
                <td
                  className={`whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs font-bold ${
                    trx.approval_status === 'rejected'
                      ? 'text-on-surface-variant line-through'
                      : 'text-on-surface'
                  }`}
                >
                  Rp {trx.amount.toLocaleString('id-ID')}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  {trx.approval_status === 'rejected' ? (
                    <span className="font-telemetry text-[11px] text-error">
                      {trx.void_reason ? `Void: ${trx.void_reason}` : 'VOID'}
                    </span>
                  ) : (
                    <div className="inline-flex items-center gap-1.5">
                      {trx.approval_status === 'pending_approval' && trx.work_order_id != null ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjTarget(trx);
                            setAdjMode('verify');
                            setAdjAmount(trx.amount);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-1 text-xs font-semibold text-white hover:bg-secondary-sky"
                        >
                          <Check className="h-3 w-3" /> Verifikasi
                        </button>
                      ) : trx.approval_status === 'pending_approval' && canApproveAdjustment ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjTarget(trx);
                            setAdjMode('approve');
                            setAdjAmount(trx.amount);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-on-tertiary-container px-2 py-1 text-xs font-semibold text-white"
                        >
                          <Check className="h-3 w-3" /> Approve
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjTarget(trx);
                            setAdjMode('request');
                            setAdjAmount(trx.amount);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-xs font-medium text-on-surface hover:bg-surface-container"
                        >
                          <Edit3 className="h-3 w-3" /> Koreksi
                        </button>
                      )}
                      {canVoidTransaction && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjTarget(trx);
                            setAdjMode('void');
                            setAdjAmount(trx.amount);
                            setAdjReason('');
                          }}
                          title="Batalkan / Void Transaksi"
                          className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-xs font-medium text-error hover:bg-error-container/40"
                        >
                          <Ban className="h-3 w-3" /> Void
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
              );
              }))}
          </tbody>
        </table>
        </div>
        <PaginationBar
          page={trxPager.page}
          lastPage={trxPager.lastPage}
          perPage={trxPager.perPage}
          total={trxPager.total}
          from={trxPager.from}
          to={trxPager.to}
          onPageChange={trxPager.setPage}
          onPerPageChange={trxPager.setPerPage}
          pageSizeOptions={[10, 15, 25, 50]}
          unitLabel="transaksi"
        />
      </section>
        </>
      )}

      {adjTarget && (
        <div
          onClick={() => setAdjTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAdjustmentSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">
                  {adjMode === 'verify'
                    ? 'Verifikasi Biaya Maintenance'
                    : adjMode === 'void'
                      ? 'Void / Batalkan Transaksi (Owner)'
                      : adjMode === 'approve'
                        ? 'Owner Approval'
                        : 'Request Adjustment'}
                </p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {adjTarget.transaction_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAdjTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {adjMode === 'verify' ? (
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Sumber Rekening Pembayaran (AES-256)
                </label>
                <input
                  type="text"
                  value={adjBankInfo}
                  onChange={(e) => setAdjBankInfo(e.target.value)}
                  placeholder="Contoh: BCA 1234567890"
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
            ) : adjMode === 'void' ? (
              <p className="rounded bg-error-container/40 p-2.5 text-xs text-error">
                Transaksi senilai <strong>Rp {adjTarget.amount.toLocaleString('id-ID')}</strong>{' '}
                akan ditandai VOID dan dikeluarkan dari kalkulasi Laba/Rugi tanpa menghapus jejak
                jurnal.
              </p>
            ) : (
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Nominal Baru (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(Number(e.target.value))}
                  required
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
            )}

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Catatan / Alasan (Audit Log)
              </label>
              <input
                type="text"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                required={adjMode !== 'verify'}
                minLength={adjMode === 'void' ? 3 : undefined}
                placeholder="Catatan verifikasi atau alasan koreksi/void..."
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                className={`rounded px-4 py-1.5 text-xs font-semibold text-white ${
                  adjMode === 'void' ? 'bg-error' : 'bg-primary-slate hover:bg-primary-container'
                }`}
              >
                {adjMode === 'verify'
                  ? 'Verifikasi & Setujui Pengeluaran'
                  : adjMode === 'void'
                    ? 'Konfirmasi Void Transaksi'
                    : adjMode === 'approve'
                      ? 'Approve Adjustment'
                      : 'Ajukan ke Owner'}
              </button>
            </div>
          </form>
        </div>
      )}

      <UnitProfitabilityAuditModal
        vehicleId={auditVehicleId}
        startDate={startDate}
        endDate={endDate}
        categoryLabels={CATEGORY_LABELS}
        onClose={() => setAuditVehicleId(null)}
      />
    </div>
  );
}
