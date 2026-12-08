import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Lock,
  Plus,
  Wallet,
  X,
} from 'lucide-react';
import { ActivateBookingModal } from '../components/ActivateBookingModal';
import {
  api,
  generateNextRentalInvoice,
  hasAnyPermission,
  hasPermission,
  payRentalInvoice,
  type Driver,
  type Garage,
  type OperationalWallet,
  type Rental,
  type RentalInvoice,
  type UserRole,
  type Vehicle,
} from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';
import { IdDateInput, IdDateTimeInput } from '../components/DateInput';
import { getRentalOverdueInfo } from '../lib/fleetAlerts';
import { formatAuditDate, formatAuditDateTime } from '../lib/formatDate';

interface RentalsViewProps {
  rentals: Rental[];
  vehicles: Vehicle[];
  userRole: UserRole;
  userPermissions?: string[];
  searchQuery: string;
  onRefresh: () => void;
}

export function RentalsView({
  rentals,
  vehicles,
  userRole,
  userPermissions,
  searchQuery,
  onRefresh,
}: RentalsViewProps) {
  const navigate = useNavigate();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [garages, setGarages] = useState<Garage[]>([]);
  const [wallets, setWallets] = useState<OperationalWallet[]>([]);

  // Quick Trip Advance modal state
  const [advRental, setAdvRental] = useState<Rental | null>(null);
  const [advCashWalletId, setAdvCashWalletId] = useState<number>(0);
  const [advEtollWalletId, setAdvEtollWalletId] = useState<number>(0);
  const [advFuelWalletId, setAdvFuelWalletId] = useState<number>(0);
  const [advCashAmount, setAdvCashAmount] = useState<number>(500000);
  const [advEtollAlloc, setAdvEtollAlloc] = useState<number>(200000);
  const [advFuelAlloc, setAdvFuelAlloc] = useState<number>(350000);
  const [advDistanceKm, setAdvDistanceKm] = useState<number>(150);
  const [advModalError, setAdvModalError] = useState('');

  useEffect(() => {
    if (!advRental || wallets.length > 0) return;
    api
      .get('/wallets')
      .then((wRes) => {
        const wList: OperationalWallet[] = wRes.data.data ?? [];
        setWallets(wList);
        const cashW = wList.find((w) => w.type === 'cash_box');
        const etollW = wList.find((w) => w.type === 'e_toll_card');
        const fuelW = wList.find((w) => w.type === 'mypertamina');
        if (cashW) setAdvCashWalletId(cashW.id);
        if (etollW) setAdvEtollWalletId(etollW.id);
        if (fuelW) setAdvFuelWalletId(fuelW.id);
      })
      .catch(() => {});
  }, [advRental, wallets.length]);

  // Settlement modal state
  const [settleRental, setSettleRental] = useState<Rental | null>(null);
  const [lateFee, setLateFee] = useState(0);
  const [damageFee, setDamageFee] = useState(0);
  const [extraMileageFee, setExtraMileageFee] = useState(0);
  const [settlementMode, setSettlementMode] = useState<'pay_now' | 'deduct_deposit' | 'keep_receivable'>('keep_receivable');
  const [settlePayAmount, setSettlePayAmount] = useState(0);
  const [depositAction, setDepositAction] = useState<'refunded' | 'applied' | 'hold_for_inspection'>('hold_for_inspection');
  const [settlePaymentMethod, setSettlePaymentMethod] = useState<'transfer' | 'cash' | 'qris'>('transfer');
  const [settleReference, setSettleReference] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settling, setSettling] = useState(false);

  // Activate scheduled booking modal state
  const [activateTarget, setActivateTarget] = useState<Rental | null>(null);

  // Detail modal & partial invoice payment state
  const [detailRental, setDetailRental] = useState<Rental | null>(null);
  const [payingInvoiceId, setPayingInvoiceId] = useState<number | null>(null);
  const [invoicePayAmount, setInvoicePayAmount] = useState<number>(0);
  const [invoicePayMethod, setInvoicePayMethod] = useState<'transfer' | 'cash' | 'qris'>('transfer');
  const [invoicePayRef, setInvoicePayRef] = useState('');
  const [payingSubmitting, setPayingSubmitting] = useState(false);
  const [issuingNextInvoice, setIssuingNextInvoice] = useState(false);
  const [detailActionError, setDetailActionError] = useState('');

  // Swap vehicle modal state
  const [swapRental, setSwapRental] = useState<Rental | null>(null);
  const [replacementId, setReplacementId] = useState<number>(0);
  const [swapReason, setSwapReason] = useState('');

  // Grace period modal state
  const [graceRental, setGraceRental] = useState<Rental | null>(null);
  const [graceHours, setGraceHours] = useState(6);
  const [delayReason, setDelayReason] = useState('');

  // Edit rental modal state
  const [editRental, setEditRental] = useState<Rental | null>(null);
  const [edStartDate, setEdStartDate] = useState('');
  const [edEndDate, setEdEndDate] = useState('');
  const [edReturnGarageId, setEdReturnGarageId] = useState<number>(0);
  const [edDriverId, setEdDriverId] = useState<number>(0);
  const [edCorpRef, setEdCorpRef] = useState('');
  const [edRouteNotes, setEdRouteNotes] = useState('');
  const [edRentalError, setEdRentalError] = useState('');
  const [savingRental, setSavingRental] = useState(false);

  // Cancel rental confirmation modal state
  const [cancelTarget, setCancelTarget] = useState<Rental | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelDepositAction, setCancelDepositAction] = useState<'refunded' | 'held' | 'forfeited'>('refunded');
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const openSettleModal = (r: Rental) => {
    const baseDue =
      r.billing_cycle === 'postpaid' ? Math.max(0, Number(r.total_amount ?? 0)) : 0;
    setSettleRental(r);
    setLateFee(0);
    setDamageFee(0);
    setExtraMileageFee(0);
    setSettlementMode(r.billing_cycle === 'postpaid' ? 'pay_now' : 'keep_receivable');
    setSettlePayAmount(baseDue);
    setDepositAction((r.deposit_amount ?? 0) > 0 ? 'hold_for_inspection' : 'refunded');
    setSettlePaymentMethod('transfer');
    setSettleReference('');
    setSettleNotes('');
  };

  useEffect(() => {
    if (!editRental) return;
    if (drivers.length === 0) {
      api
        .get('/drivers?status=available')
        .then((dRes) => setDrivers(dRes.data.data ?? []))
        .catch(() => {});
    }
    if (garages.length === 0) {
      api
        .get('/settings')
        .then((sRes) => setGarages(sRes.data.garages ?? []))
        .catch(() => {});
    }
  }, [editRental, drivers.length, garages.length]);

  const openEditRentalModal = (r: Rental) => {
    setEditRental(r);
    setEdStartDate(r.start_date ? new Date(r.start_date).toISOString().slice(0, 16) : '');
    setEdEndDate(r.end_date ? new Date(r.end_date).toISOString().slice(0, 16) : '');
    setEdReturnGarageId(r.return_garage_id ?? 0);
    setEdDriverId(r.driver_id ?? 0);
    setEdCorpRef(r.corporate_reference ?? '');
    setEdRouteNotes(r.route_notes ?? '');
    setEdRentalError('');
  };

  const handleSaveEditRental = async (e: FormEvent) => {
    e.preventDefault();
    if (!editRental || savingRental) return;
    setEdRentalError('');
    setSavingRental(true);
    try {
      await api.patch(`/rentals/${editRental.id}`, {
        start_date: editRental.status === 'reserved' && edStartDate ? edStartDate : undefined,
        end_date: edEndDate || undefined,
        return_garage_id: edReturnGarageId || null,
        driver_id: edDriverId || null,
        corporate_reference: edCorpRef || null,
        route_notes: edRouteNotes || null,
      });
      setEditRental(null);
      onRefresh();
    } catch (err: unknown) {
      setEdRentalError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui kontrak sewa.'
      );
    } finally {
      setSavingRental(false);
    }
  };

  const handleCancelRentalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || cancelling) return;
    setCancelError('');
    setCancelling(true);
    try {
      await api.post(`/rentals/${cancelTarget.id}/cancel`, {
        reason: cancelReason,
        deposit_action: cancelDepositAction,
      });
      setCancelTarget(null);
      setCancelReason('');
      onRefresh();
    } catch (err: unknown) {
      setCancelError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal membatalkan kontrak.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const authUser = { role: userRole, permissions: userPermissions };
  const canCreate = hasAnyPermission(authUser, ['rentals.create', 'rentals.complete']);
  const canPayInvoice = hasPermission(authUser, 'rentals.create');
  const availableVehicles = vehicles.filter((v) => v.status === 'available');

  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'reserved' | 'active' | 'overdue' | 'completed' | 'cancelled'>('all');
  const [billingFilter, setBillingFilter] = useState<'all' | 'postpaid' | 'recurring' | 'unpaid_invoice'>('all');
  const [driverModeFilter, setDriverModeFilter] = useState<'all' | 'self_drive' | 'with_driver'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filtered = rentals.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (billingFilter === 'postpaid' && r.billing_cycle !== 'postpaid') return false;
    if (billingFilter === 'recurring' && !r.auto_monthly_billing) return false;
    if (
      billingFilter === 'unpaid_invoice' &&
      !(r.invoices ?? []).some((inv) => inv.status === 'issued' || inv.status === 'partial' || inv.status === 'overdue' || inv.status === 'draft')
    ) {
      return false;
    }
    if (driverModeFilter === 'with_driver' && !r.with_driver) return false;
    if (driverModeFilter === 'self_drive' && r.with_driver) return false;
    if (dateFrom || dateTo) {
      const refDate = String(r.start_date ?? r.created_at ?? '').slice(0, 10);
      if (dateFrom && refDate < dateFrom) return false;
      if (dateTo && refDate > dateTo) return false;
    }
    return (
      matchesSearchQuery(
        searchQuery,
        r.rental_code,
        r.customer_name,
        r.vehicle?.plate_number,
        r.service_package,
        r.driver?.name
      ) &&
      matchesSearchQuery(
        localSearch,
        r.rental_code,
        r.customer_name,
        r.vehicle?.plate_number,
        r.service_package,
        r.driver?.name
      )
    );
  });
  const rentalPager = useClientPagination(filtered, 10);

  const openInvoicePayForm = (inv: RentalInvoice) => {
    const due = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount || 0));
    setPayingInvoiceId(inv.id);
    setInvoicePayAmount(due);
    setInvoicePayMethod('transfer');
    setInvoicePayRef('');
    setDetailActionError('');
  };

  const handlePayInvoiceSubmit = async (inv: RentalInvoice, rentalId: number) => {
    if (payingSubmitting) return;
    setPayingSubmitting(true);
    setDetailActionError('');
    try {
      await payRentalInvoice(inv.id, {
        amount: invoicePayAmount > 0 ? invoicePayAmount : undefined,
        payment_method: invoicePayMethod,
        reference_number: invoicePayRef || undefined,
        notes: `Pembayaran ${inv.invoice_number} via dashboard`,
      });
      setPayingInvoiceId(null);
      const res = await api.get(`/rentals/${rentalId}`);
      setDetailRental(res.data.data);
      onRefresh();
    } catch (err: unknown) {
      setDetailActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mencatat pembayaran invoice.'
      );
    } finally {
      setPayingSubmitting(false);
    }
  };

  const handleGenerateNextInvoice = async (rentalId: number) => {
    if (issuingNextInvoice) return;
    setIssuingNextInvoice(true);
    setDetailActionError('');
    try {
      const res = await generateNextRentalInvoice(rentalId);
      setDetailRental(res.data.rental);
      onRefresh();
    } catch (err: unknown) {
      setDetailActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menerbitkan invoice termin berikutnya.'
      );
    } finally {
      setIssuingNextInvoice(false);
    }
  };

  const handleCompleteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!settleRental || settling) return;
    setSettling(true);
    try {
      await api.post(`/rentals/${settleRental.id}/complete`, {
        late_fee: lateFee,
        damage_fee: damageFee,
        extra_mileage_fee: extraMileageFee,
        settlement_mode: settlementMode,
        payment_amount: settlementMode === 'pay_now' ? Math.max(0, settlePayAmount) : undefined,
        payment_method: settlementMode === 'pay_now' ? settlePaymentMethod : undefined,
        payment_reference: settlementMode === 'pay_now' && settleReference ? settleReference : undefined,
        deposit_action: depositAction,
        deposit_payment_method: depositAction !== 'hold_for_inspection' ? settlePaymentMethod : undefined,
        deposit_reference: depositAction !== 'hold_for_inspection' && settleReference ? settleReference : undefined,
        notes: settleNotes || `Returned rental ${settleRental.rental_code}`,
      });
      setSettleRental(null);
      setLateFee(0);
      setDamageFee(0);
      setExtraMileageFee(0);
      setSettleReference('');
      setSettleNotes('');
      onRefresh();
    } finally {
      setSettling(false);
    }
  };

  const openDetail = async (id: number) => {
    const res = await api.get(`/rentals/${id}`);
    setDetailRental(res.data.data);
  };

  const handleSwapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!swapRental) return;
    await api.post(`/rentals/${swapRental.id}/swap-vehicle`, {
      replacement_vehicle_id: replacementId || availableVehicles[0]?.id,
      reason: swapReason,
    });
    setSwapRental(null);
    setSwapReason('');
    onRefresh();
  };

  const handleGraceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!graceRental) return;
    const graceUntil = new Date(Date.now() + graceHours * 3600000).toISOString();
    await api.post(`/rentals/${graceRental.id}/grace-period`, {
      grace_until: graceUntil,
      delay_reason: delayReason,
    });
    setGraceRental(null);
    setDelayReason('');
    onRefresh();
  };

  const handleIssueAdvanceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!advRental) return;
    setAdvModalError('');
    try {
      await api.post('/trip-advances', {
        rental_id: advRental.id,
        driver_id: advRental.driver_id,
        cash_wallet_id: advCashWalletId || null,
        etoll_wallet_id: advEtollWalletId || null,
        fuel_wallet_id: advFuelWalletId || null,
        estimated_distance_km: advDistanceKm,
        route_summary: advRental.route_notes ?? null,
        cash_advance_amount: advCashAmount,
        etoll_allocated_amount: advEtollAlloc,
        fuel_allocated_amount: advFuelAlloc,
        idempotency_key: crypto.randomUUID(),
      });
      setAdvRental(null);
      onRefresh();
    } catch (err: unknown) {
      setAdvModalError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menyerahkan uang jalan.'
      );
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            AES-256 PII Encryption &amp; Role Masking
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Kontrak Sewa &amp; Manajemen Booking
          </h1>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => navigate('/front-office')}
            className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
          >
            <Plus className="h-4 w-4" /> Buat Kontrak / Booking Baru (Front Office)
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                rentalPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
            >
              <option value="all">Semua Status</option>
              <option value="reserved">Booking Terjadwal (Reserved)</option>
              <option value="active">Aktif</option>
              <option value="overdue">Overdue</option>
              <option value="completed">Selesai</option>
              <option value="cancelled">Dibatalkan</option>
            </select>
            <select
              value={billingFilter}
              onChange={(e) => {
                setBillingFilter(e.target.value as typeof billingFilter);
                rentalPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
            >
              <option value="all">Semua Skema Tagihan</option>
              <option value="postpaid">Postpaid (Bayar Akhir)</option>
              <option value="recurring">Tahunan / Termin Bulanan</option>
              <option value="unpaid_invoice">Ada Tagihan Belum Lunas</option>
            </select>
            <select
              value={driverModeFilter}
              onChange={(e) => {
                setDriverModeFilter(e.target.value as typeof driverModeFilter);
                rentalPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
            >
              <option value="all">Semua Mode</option>
              <option value="self_drive">Lepas Kunci</option>
              <option value="with_driver">Dengan Sopir</option>
            </select>
            <IdDateInput
              value={dateFrom}
              onChange={(val) => {
                setDateFrom(val);
                rentalPager.setPage(1);
              }}
              title="Mulai Tanggal"
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
            />
            <span className="text-xs text-on-surface-variant">s/d</span>
            <IdDateInput
              value={dateTo}
              onChange={(val) => {
                setDateTo(val);
                rentalPager.setPage(1);
              }}
              title="Sampai Tanggal"
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
            />
            {(statusFilter !== 'all' ||
              billingFilter !== 'all' ||
              driverModeFilter !== 'all' ||
              localSearch !== '' ||
              dateFrom !== '' ||
              dateTo !== '') && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setBillingFilter('all');
                  setDriverModeFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setLocalSearch('');
                  rentalPager.setPage(1);
                }}
                className="text-xs font-semibold text-secondary hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
          <TableSearchInput
            value={localSearch}
            onChange={(val) => {
              setLocalSearch(val);
              rentalPager.setPage(1);
            }}
            placeholder="Cari kode sewa, penyewa, plat, supir..."
            className="w-full sm:w-64"
          />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode Sewa</th>
              <th className="label-caps px-3 py-2.5 text-on-surface-variant">Unit, Penyewa &amp; PII</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">
                Jadwal &amp; Audit Waktu
              </th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status &amp; DP</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                Nilai Kontrak
              </th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {rentalPager.paginatedItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  Tidak ada kontrak sewa yang cocok dengan filter atau pencarian.
                </td>
              </tr>
            ) : (
              rentalPager.paginatedItems.map((r) => (
              <tr key={r.id} className="align-middle hover:bg-surface-bright">
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                  <div>{r.rental_code}</div>
                  <div className="text-[10px] font-normal uppercase text-on-surface-variant">
                    {r.service_package ?? 'standard'} • {r.duration_value ?? 1}{' '}
                    {r.duration_unit ?? 'daily'}
                  </div>
                  {r.billing_cycle && r.billing_cycle !== 'prepaid' && (
                    <div className="mt-0.5 inline-flex rounded bg-secondary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-secondary">
                      {r.auto_monthly_billing
                        ? `TERMIN ${r.billing_issued_periods ?? 0}/${r.billing_total_periods ?? 12}`
                        : r.billing_cycle === 'postpaid'
                          ? 'POSTPAID'
                          : 'CORPORATE PO'}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs text-on-surface">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="whitespace-nowrap font-telemetry font-bold text-secondary">
                      {r.vehicle?.plate_number ?? `#${r.vehicle_id}`}
                    </span>
                    <span className="font-semibold text-on-surface">• {r.customer_name}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 font-telemetry text-[10px] text-on-surface-variant">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Lock className="h-2.5 w-2.5 text-secondary" />
                      {r.customer_phone} • {r.identity_card_number}
                    </span>
                    {r.driver && (
                      <span className="whitespace-nowrap text-secondary">
                        • Sopir: {r.driver.name} ({r.driver.employment_type === 'permanent' ? 'Tetap' : 'Non-Tetap'})
                      </span>
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-[11px] text-on-surface">
                  <div>{formatAuditDateTime(r.start_date)}</div>
                  <div className="text-[10px] text-on-surface-variant">
                    s/d {formatAuditDateTime(r.end_date)}
                  </div>
                  {r.actual_return_date ? (
                    <div
                      className={`text-[10px] font-semibold ${
                        new Date(r.actual_return_date).getTime() > new Date(r.end_date).getTime()
                          ? 'text-error'
                          : 'text-[#009668]'
                      }`}
                    >
                      Kembali: {formatAuditDateTime(r.actual_return_date)}
                    </div>
                  ) : r.cancelled_at ? (
                    <div className="text-[10px] text-error">
                      Batal: {formatAuditDateTime(r.cancelled_at)}
                    </div>
                  ) : (
                    <div className="text-[10px] text-on-surface-variant">
                      Dibuat: {formatAuditDateTime(r.created_at)}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {(() => {
                    const overdueInfo = getRentalOverdueInfo(r);
                    if (r.status === 'overdue' || overdueInfo.isOverdue) {
                      return (
                        <StatusChip
                          variant="alert"
                          label={overdueInfo.label || 'OVERDUE'}
                          pulse
                        />
                      );
                    }
                    if (r.status === 'active') {
                      return <StatusChip variant="active" label="ACTIVE" pulse />;
                    }
                    if (r.status === 'reserved') {
                      return <StatusChip variant="warning" label="RESERVED" />;
                    }
                    return <StatusChip variant="idle" label={r.status.toUpperCase()} />;
                  })()}
                  {(r.deposit_amount ?? 0) > 0 && (
                    <div className="mt-1 font-telemetry text-[10px] text-on-surface-variant">
                      DP Rp {Number(r.deposit_amount).toLocaleString('id-ID')} •{' '}
                      <span className="font-semibold uppercase">
                        {r.deposit_status ?? 'held'}
                      </span>
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs font-semibold text-on-surface">
                  {r.total_amount != null
                    ? `Rp ${r.total_amount.toLocaleString('id-ID')}`
                    : 'Masked'}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="inline-flex max-w-full flex-wrap items-center justify-end gap-1 lg:max-w-[235px]">
                    <button
                      type="button"
                      onClick={() => openDetail(r.id)}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container"
                    >
                      <Eye className="h-3 w-3 text-secondary" /> Detail
                    </button>
                    {r.status === 'reserved' && canCreate && (
                      <>
                        <button
                          type="button"
                          onClick={() => setActivateTarget(r)}
                          title="Aktivasi & Serah Terima Unit Hari-H"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded bg-secondary px-2 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky"
                        >
                          <CalendarClock className="h-3 w-3" /> Check-In
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditRentalModal(r)}
                          title="Ubah Jadwal / Supir / Catatan Booking"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                        >
                          <Edit3 className="h-3 w-3 text-secondary" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelTarget(r);
                            setCancelReason('');
                            setCancelDepositAction((r.deposit_amount ?? 0) > 0 ? 'forfeited' : 'refunded');
                            setCancelError('');
                          }}
                          title="Batalkan Booking Terjadwal"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-error hover:bg-error-container/40"
                        >
                          <Ban className="h-3 w-3" /> Batalkan
                        </button>
                      </>
                    )}
                    {(r.status === 'active' || r.status === 'overdue') && r.driver_id && canPayInvoice && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdvRental(r);
                          setAdvModalError('');
                        }}
                        title="Serahkan Uang Jalan / e-Toll / MyPertamina"
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                      >
                        <Wallet className="h-3 w-3 text-secondary" /> Uang Jalan
                      </button>
                    )}
                    {(r.status === 'active' || r.status === 'overdue') && canCreate && (
                      <>
                        {availableVehicles.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSwapRental(r);
                              setReplacementId(availableVehicles[0]?.id ?? 0);
                            }}
                            title="Tukar Unit Pengganti"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                          >
                            <ArrowLeftRight className="h-3 w-3 text-secondary" /> Tukar Unit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditRentalModal(r)}
                          title="Edit Durasi / Sopir / Catatan Kontrak"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                        >
                          <Edit3 className="h-3 w-3 text-secondary" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setGraceRental(r)}
                          title="Berikan Grace Period / Incident Hold"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container"
                        >
                          <Clock className="h-3 w-3 text-secondary" /> Grace
                        </button>
                        <button
                          type="button"
                          onClick={() => openSettleModal(r)}
                          className="whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                        >
                          Selesaikan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelTarget(r);
                            setCancelReason('');
                            setCancelDepositAction('refunded');
                            setCancelError('');
                          }}
                          title="Batalkan Kontrak Sewa"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-error hover:bg-error-container/40"
                        >
                          <Ban className="h-3 w-3" /> Batalkan
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
        </div>
        <PaginationBar
          page={rentalPager.page}
          lastPage={rentalPager.lastPage}
          perPage={rentalPager.perPage}
          total={rentalPager.total}
          from={rentalPager.from}
          to={rentalPager.to}
          onPageChange={rentalPager.setPage}
          onPerPageChange={rentalPager.setPerPage}
          unitLabel="kontrak"
        />
      </div>

      {/* Settlement Modal */}
      {settleRental && (
        <div
          onClick={() => setSettleRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCompleteSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Rental Settlement</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {settleRental.rental_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettleRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Denda Lambat
                </label>
                <input
                  type="number"
                  min={0}
                  value={lateFee}
                  onChange={(e) => setLateFee(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Biaya Kerusakan
                </label>
                <input
                  type="number"
                  min={0}
                  value={damageFee}
                  onChange={(e) => setDamageFee(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Extra KM / Lain
                </label>
                <input
                  type="number"
                  min={0}
                  value={extraMileageFee}
                  onChange={(e) => setExtraMileageFee(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2 font-telemetry text-xs"
                />
              </div>
            </div>

            {(() => {
              const extraTotal = Math.max(0, lateFee) + Math.max(0, damageFee) + Math.max(0, extraMileageFee);
              const openInvoiceBalance = (settleRental.invoices ?? [])
                .filter((i) => i.status !== 'void')
                .reduce(
                  (sum, i) => sum + Math.max(0, Number(i.total_amount) - Number(i.paid_amount || 0)),
                  0
                );
              const estimatedTotalDue = openInvoiceBalance + extraTotal;
              return (
                <div className="space-y-2 rounded border border-secondary/30 bg-secondary/5 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="label-caps text-on-surface-variant">
                      {settleRental.billing_cycle === 'postpaid'
                        ? 'Finalisasi Tagihan Postpaid'
                        : 'Penyelesaian Biaya Check-Out'}
                    </span>
                    <span className="font-telemetry font-bold text-on-surface">
                      Total Tagihan: Rp {estimatedTotalDue.toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">
                        Mode Pembayaran Tagihan
                      </label>
                      <select
                        value={settlementMode}
                        onChange={(e) => {
                          const mode = e.target.value as typeof settlementMode;
                          setSettlementMode(mode);
                          if (mode === 'pay_now') {
                            setSettlePayAmount(estimatedTotalDue);
                          }
                          if (mode === 'deduct_deposit' && (settleRental.deposit_amount ?? 0) > 0) {
                            setDepositAction('applied');
                          }
                        }}
                        className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
                      >
                        <option value="pay_now">Bayar Sekarang (Tunai / Transfer / QRIS)</option>
                        {(settleRental.deposit_amount ?? 0) > 0 && (
                          <option value="deduct_deposit">Potong dari Deposit Escrow</option>
                        )}
                        <option value="keep_receivable">Catat sebagai Piutang Jatuh Tempo</option>
                      </select>
                    </div>
                    {settlementMode === 'pay_now' && (
                      <div>
                        <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">
                          Nominal Dibayar Sekarang (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={settlePayAmount}
                          onChange={(e) => setSettlePayAmount(Number(e.target.value))}
                          placeholder={String(estimatedTotalDue)}
                          className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Disposisi Deposit Jaminan
                {(settleRental.deposit_amount ?? 0) > 0 && (
                  <span className="ml-1 font-telemetry text-secondary">
                    (Escrow: Rp {Number(settleRental.deposit_amount).toLocaleString('id-ID')})
                  </span>
                )}
              </label>
              <select
                value={depositAction}
                onChange={(e) =>
                  setDepositAction(
                    e.target.value as 'refunded' | 'applied' | 'hold_for_inspection'
                  )
                }
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              >
                {(settleRental.deposit_amount ?? 0) > 0 && (
                  <option value="hold_for_inspection">
                    Tahan Sementara — Tunggu Inspeksi Garasi &amp; Rekonsiliasi Finance
                  </option>
                )}
                <option value="refunded">Refunded (Kembalikan Penuh Sekarang)</option>
                <option value="applied">
                  Applied (Potong Langsung Denda/Kerusakan, Kembalikan Sisa)
                </option>
              </select>
            </div>

            {(settleRental.deposit_amount ?? 0) > 0 &&
              (depositAction !== 'hold_for_inspection' || settlementMode === 'pay_now') && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    Metode Pembayaran / Refund
                  </label>
                  <select
                    value={settlePaymentMethod}
                    onChange={(e) =>
                      setSettlePaymentMethod(e.target.value as 'transfer' | 'cash' | 'qris')
                    }
                    className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
                  >
                    <option value="transfer">Transfer Bank</option>
                    <option value="cash">Tunai / Cash</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    Ref. Bukti Transfer
                  </label>
                  <input
                    type="text"
                    value={settleReference}
                    onChange={(e) => setSettleReference(e.target.value)}
                    placeholder="Opsional..."
                    className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Catatan Pengembalian
              </label>
              <input
                type="text"
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                placeholder="Kondisi unit saat kembali ke garasi..."
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleRental(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={settling}
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
              >
                {settling ? 'Memproses...' : 'Konfirmasi Selesai'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rental Detail Modal */}
      {detailRental && (
        <div
          onClick={() => setDetailRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">
                  Multi-Service Contract Details • {detailRental.service_package ?? 'standard'}
                </p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {detailRental.rental_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded bg-surface-container-low p-3 text-xs sm:grid-cols-2">
              <p>
                <span className="text-on-surface-variant">Penyewa:</span>{' '}
                <strong>{detailRental.customer_name}</strong>
              </p>
              <p className="font-telemetry">
                <span className="text-on-surface-variant">HP:</span> {detailRental.customer_phone}
              </p>
              <p className="font-telemetry">
                <span className="text-on-surface-variant">KTP:</span>{' '}
                {detailRental.identity_card_number}
              </p>
              <p className="font-telemetry">
                <span className="text-on-surface-variant">Durasi:</span>{' '}
                {detailRental.duration_value ?? 1} {detailRental.duration_unit ?? 'daily'} (
                {detailRental.with_driver ? 'Dengan Sopir' : 'Lepas Kunci'})
              </p>
              <p className="font-telemetry">
                <span className="text-on-surface-variant">Periode:</span>{' '}
                {new Date(detailRental.start_date).toLocaleDateString('id-ID')} –{' '}
                {new Date(detailRental.end_date).toLocaleDateString('id-ID')}
              </p>
              <p className="font-telemetry">
                <span className="text-on-surface-variant">Deposit:</span>{' '}
                {detailRental.deposit_amount != null
                  ? `Rp ${detailRental.deposit_amount.toLocaleString('id-ID')} (${detailRental.deposit_status})`
                  : 'Masked'}
              </p>
              {(detailRental.deposit_amount ?? 0) > 0 && (
                <p className="font-telemetry text-[11px] sm:col-span-2">
                  <span className="text-on-surface-variant">Rekonsiliasi Escrow:</span> Dipotong Rp{' '}
                  {Number(detailRental.deposit_applied_amount ?? 0).toLocaleString('id-ID')} •
                  Refund Rp{' '}
                  {Number(detailRental.deposit_refunded_amount ?? 0).toLocaleString('id-ID')} •
                  Hangus Rp{' '}
                  {Number(detailRental.deposit_forfeited_amount ?? 0).toLocaleString('id-ID')}
                  {detailRental.deposit_reconciled_at && (
                    <span className="ml-1 text-[#009668]">
                      (Lunas{' '}
                      {new Date(detailRental.deposit_reconciled_at).toLocaleDateString('id-ID')})
                    </span>
                  )}
                </p>
              )}
              {detailRental.driver && (
                <p>
                  <span className="text-on-surface-variant">Pengemudi:</span>{' '}
                  <strong>
                    {detailRental.driver.driver_code} — {detailRental.driver.name}
                  </strong>{' '}
                  ({detailRental.driver.employment_type === 'permanent' ? 'Tetap' : 'Non-Tetap'})
                </p>
              )}
              {detailRental.corporate_reference && (
                <p className="font-telemetry">
                  <span className="text-on-surface-variant">Ref. PO:</span>{' '}
                  {detailRental.corporate_reference}
                </p>
              )}
              {detailRental.route_notes && (
                <p className="sm:col-span-2">
                  <span className="text-on-surface-variant">Rute / Catatan:</span>{' '}
                  {detailRental.route_notes}
                </p>
              )}
              {detailRental.grace_until && (
                <p className="font-telemetry text-secondary sm:col-span-2">
                  <span>Grace Until:</span>{' '}
                  {new Date(detailRental.grace_until).toLocaleString('id-ID')} (
                  {detailRental.delay_reason})
                </p>
              )}
              {detailRental.status === 'cancelled' && detailRental.cancellation_reason && (
                <p className="font-telemetry text-error sm:col-span-2">
                  <span>Alasan Pembatalan:</span> {detailRental.cancellation_reason}
                </p>
              )}
            </div>

            {detailRental.line_items && detailRental.line_items.length > 0 && (
              <div className="overflow-hidden rounded border border-surface-container">
                <div className="border-b border-surface-container bg-surface-container-low px-3 py-1.5 text-[11px] font-bold uppercase text-on-surface-variant">
                  Rincian Item Layanan
                </div>
                <table className="card-table w-full text-left text-xs">
                  <thead className="border-b border-surface-container bg-surface-container-low/50">
                    <tr>
                      <th className="px-3 py-1.5 text-on-surface-variant">Deskripsi</th>
                      <th className="px-3 py-1.5 text-right text-on-surface-variant">Qty</th>
                      <th className="px-3 py-1.5 text-right text-on-surface-variant">Harga</th>
                      <th className="px-3 py-1.5 text-right text-on-surface-variant">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container">
                    {detailRental.line_items.map((item, idx) => (
                      <tr key={`${item.item_type}-${idx}`}>
                        <td className="px-3 py-1.5 text-on-surface">{item.description}</td>
                        <td className="px-3 py-1.5 text-right font-telemetry">
                          {Number(item.qty)} {item.unit}
                        </td>
                        <td className="px-3 py-1.5 text-right font-telemetry">
                          Rp {Number(item.unit_price).toLocaleString('id-ID')}
                        </td>
                        <td className="px-3 py-1.5 text-right font-telemetry font-semibold">
                          Rp {Number(item.subtotal).toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {detailRental.auto_monthly_billing && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-secondary/30 bg-secondary/5 px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold text-on-surface">
                    Penagihan Bulanan Otomatis ({detailRental.monthly_billing_timing === 'arrears' ? 'Arrears' : 'Advance'})
                  </div>
                  <div className="font-telemetry text-[11px] text-on-surface-variant">
                    Termin terbit: {detailRental.billing_issued_periods ?? 0} /{' '}
                    {detailRental.billing_total_periods ?? 12} • Estimasi: Rp{' '}
                    {Number(detailRental.monthly_recurring_amount ?? 0).toLocaleString('id-ID')}/bln
                    {detailRental.next_billing_at &&
                      ` • Jadwal berikut: ${formatAuditDate(detailRental.next_billing_at)}`}
                  </div>
                </div>
                {(detailRental.status === 'active' || detailRental.status === 'overdue') &&
                  (detailRental.billing_issued_periods ?? 0) <
                    (detailRental.billing_total_periods ?? 12) &&
                  canCreate && (
                    <button
                      type="button"
                      disabled={issuingNextInvoice}
                      onClick={() => handleGenerateNextInvoice(detailRental.id)}
                      className="rounded bg-secondary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky disabled:opacity-50"
                    >
                      {issuingNextInvoice ? 'Menerbitkan...' : '+ Terbitkan Termin Berikutnya'}
                    </button>
                  )}
              </div>
            )}

            {detailActionError && (
              <p className="rounded bg-error-container px-3 py-1.5 text-xs text-error">
                {detailActionError}
              </p>
            )}

            {detailRental.invoices && detailRental.invoices.length > 0 && (
              <div className="space-y-2 rounded border border-surface-container p-3">
                <div className="text-[11px] font-bold uppercase text-on-surface-variant">
                  Daftar Tagihan / Invoice ({detailRental.invoices.length})
                </div>
                {detailRental.invoices.map((inv) => {
                  const invDue = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount || 0));
                  const isPayingThis = payingInvoiceId === inv.id;
                  return (
                    <div
                      key={inv.id}
                      className="space-y-2 rounded bg-surface-container-low px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 font-telemetry font-bold text-on-surface">
                            <span>{inv.invoice_number}</span>
                            {inv.period_sequence && (
                              <span className="rounded bg-secondary/15 px-1.5 py-0.5 text-[10px] text-secondary">
                                Termin #{inv.period_sequence}
                              </span>
                            )}
                            {inv.is_auto_generated && (
                              <span className="rounded bg-primary-slate/10 px-1.5 py-0.5 text-[10px] font-semibold text-on-surface-variant">
                                AUTO
                              </span>
                            )}
                          </div>
                          <div className="font-telemetry text-[11px] text-on-surface-variant">
                            Total: Rp {Number(inv.total_amount).toLocaleString('id-ID')} • Dibayar: Rp{' '}
                            {Number(inv.paid_amount || 0).toLocaleString('id-ID')} • Jatuh Tempo:{' '}
                            {inv.due_date ? formatAuditDate(inv.due_date) : '-'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusChip
                            variant={
                              inv.status === 'paid'
                                ? 'active'
                                : inv.status === 'partial' || inv.status === 'draft'
                                  ? 'warning'
                                  : inv.status === 'void'
                                    ? 'idle'
                                    : 'alert'
                            }
                            label={inv.status.toUpperCase()}
                          />
                          {inv.status !== 'paid' && inv.status !== 'void' && inv.status !== 'draft' && canPayInvoice && (
                            <button
                              type="button"
                              onClick={() =>
                                isPayingThis ? setPayingInvoiceId(null) : openInvoicePayForm(inv)
                              }
                              className="inline-flex items-center gap-1 rounded bg-secondary px-2.5 py-1 text-xs font-semibold text-white hover:bg-secondary-sky"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isPayingThis ? 'Tutup' : 'Bayar / Cicil'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isPayingThis && (
                        <div className="grid grid-cols-1 gap-2 border-t border-surface-container pt-2 sm:grid-cols-4">
                          <input
                            type="number"
                            min={1}
                            max={invDue}
                            value={invoicePayAmount}
                            onChange={(e) => setInvoicePayAmount(Number(e.target.value))}
                            placeholder="Nominal"
                            className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs"
                          />
                          <select
                            value={invoicePayMethod}
                            onChange={(e) =>
                              setInvoicePayMethod(e.target.value as 'transfer' | 'cash' | 'qris')
                            }
                            className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs"
                          >
                            <option value="transfer">Transfer Bank</option>
                            <option value="cash">Tunai</option>
                            <option value="qris">QRIS</option>
                          </select>
                          <input
                            type="text"
                            value={invoicePayRef}
                            onChange={(e) => setInvoicePayRef(e.target.value)}
                            placeholder="No. Referensi"
                            className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs"
                          />
                          <button
                            type="button"
                            disabled={payingSubmitting || invoicePayAmount <= 0}
                            onClick={() => handlePayInvoiceSubmit(inv, detailRental.id)}
                            className="h-8 rounded bg-primary-slate px-3 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-50"
                          >
                            {payingSubmitting ? 'Menyimpan...' : 'Simpan Bayar'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Vehicle Swap Modal */}
      {swapRental && (
        <div
          onClick={() => setSwapRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSwapSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Atomic Vehicle Swap</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {swapRental.rental_code} ({swapRental.vehicle?.plate_number})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSwapRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Pilih Unit Pengganti (Available)
              </label>
              <select
                value={replacementId || availableVehicles[0]?.id}
                onChange={(e) => setReplacementId(Number(e.target.value))}
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              >
                {availableVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Penggantian Unit
              </label>
              <input
                type="text"
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
                required
                minLength={5}
                placeholder="Contoh: Unit sebelumnya mogok di Tol Jagorawi"
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSwapRental(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white"
              >
                Konfirmasi Tukar Unit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Grace Period Modal */}
      {graceRental && (
        <div
          onClick={() => setGraceRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleGraceSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Incident Hold / Grace Period</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {graceRental.rental_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGraceRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Tambahan Toleransi (Jam dari Sekarang)
              </label>
              <input
                type="number"
                min={1}
                max={72}
                value={graceHours}
                onChange={(e) => setGraceHours(Number(e.target.value))}
                required
                className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
              />
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Keterlambatan (Audit Log)
              </label>
              <input
                type="text"
                value={delayReason}
                onChange={(e) => setDelayReason(e.target.value)}
                required
                minLength={5}
                placeholder="Contoh: Evakuasi ban pecah di tol, bebas denda keterlambatan"
                className="h-9 w-full rounded border border-outline-variant px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGraceRental(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white"
              >
                Terapkan Grace Period
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Issue Trip Advance Modal */}
      {advRental && (
        <div
          onClick={() => setAdvRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleIssueAdvanceSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Serah Uang Jalan &amp; Kartu</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {advRental.rental_code} ({advRental.driver?.name})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAdvRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Kas Tunai (Rp)
                </label>
                <select
                  value={advCashWalletId}
                  onChange={(e) => setAdvCashWalletId(Number(e.target.value))}
                  className="mb-1 h-8 w-full rounded border border-outline-variant px-2 text-xs"
                >
                  {wallets
                    .filter((w) => w.type === 'cash_box')
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.wallet_code}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={advCashAmount}
                  onChange={(e) => setAdvCashAmount(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Estimasi Jarak (KM)
                </label>
                <input
                  type="number"
                  min={0}
                  value={advDistanceKm}
                  onChange={(e) => setAdvDistanceKm(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Kartu e-Toll &amp; Plafon
                </label>
                <select
                  value={advEtollWalletId}
                  onChange={(e) => setAdvEtollWalletId(Number(e.target.value))}
                  className="mb-1 h-8 w-full rounded border border-outline-variant px-2 text-xs"
                >
                  <option value={0}>-- Tanpa e-Toll --</option>
                  {wallets
                    .filter((w) => w.type === 'e_toll_card')
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.wallet_code}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={advEtollAlloc}
                  onChange={(e) => setAdvEtollAlloc(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  MyPertamina &amp; Plafon
                </label>
                <select
                  value={advFuelWalletId}
                  onChange={(e) => setAdvFuelWalletId(Number(e.target.value))}
                  className="mb-1 h-8 w-full rounded border border-outline-variant px-2 text-xs"
                >
                  <option value={0}>-- Tanpa BBM --</option>
                  {wallets
                    .filter((w) => w.type === 'mypertamina')
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.wallet_code}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={advFuelAlloc}
                  onChange={(e) => setAdvFuelAlloc(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant px-2.5 font-telemetry text-xs"
                />
              </div>
            </div>

            {advModalError && <p className="text-xs text-error">{advModalError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdvRental(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white"
              >
                Cairkan Uang Jalan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Rental Contract Modal */}
      {editRental && (
        <div
          onClick={() => setEditRental(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditRental}
            className="w-full max-w-lg space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Edit Kontrak Aktif</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editRental.rental_code} — {editRental.customer_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditRental(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {editRental.status === 'reserved' && (
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    Tanggal Mulai Sewa (Booking)
                  </label>
                  <IdDateTimeInput
                    value={edStartDate}
                    onChange={setEdStartDate}
                    wrapperClassName="w-full"
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                  />
                </div>
              )}
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Tanggal Selesai Sewa
                </label>
                <IdDateTimeInput
                  value={edEndDate}
                  onChange={setEdEndDate}
                  wrapperClassName="w-full"
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Garasi Pengembalian
                </label>
                <select
                  value={edReturnGarageId}
                  onChange={(e) => setEdReturnGarageId(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value={0}>-- Pilih Garasi --</option>
                  {garages.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Pengemudi (Driver)
                </label>
                <select
                  value={edDriverId}
                  onChange={(e) => setEdDriverId(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value={0}>Lepas Kunci (Tanpa Sopir)</option>
                  {editRental.driver && (
                    <option value={editRental.driver.id}>
                      {editRental.driver.driver_code} — {editRental.driver.name} (Saat Ini)
                    </option>
                  )}
                  {drivers
                    .filter((d) => d.id !== editRental.driver_id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.driver_code} — {d.name} ({d.employment_type === 'permanent' ? 'Tetap' : 'Freelance'})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Ref. PO / Korporat
                </label>
                <input
                  type="text"
                  value={edCorpRef}
                  onChange={(e) => setEdCorpRef(e.target.value)}
                  placeholder="Opsional..."
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Catatan Rute / Layanan
                </label>
                <input
                  type="text"
                  value={edRouteNotes}
                  onChange={(e) => setEdRouteNotes(e.target.value)}
                  placeholder="Catatan rute atau instruksi khusus..."
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
            </div>

            {edRentalError && <p className="text-xs font-medium text-error">{edRentalError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditRental(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingRental}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingRental ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Rental Confirmation Modal */}
      {cancelTarget && (
        <div
          onClick={() => setCancelTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCancelRentalSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-error">Batalkan Kontrak Sewa (Void)</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {cancelTarget.rental_code} — {cancelTarget.customer_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-on-surface-variant">
              Pembatalan akan mengembalikan unit <strong>{cancelTarget.vehicle?.plate_number}</strong>{' '}
              (dan supir jika bertugas) ke status <strong>Available</strong>, serta membatalkan
              invoice yang belum lunas.
            </p>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Pembatalan (Wajib)
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                required
                minLength={3}
                placeholder="Contoh: Penyewa membatalkan sebelum unit keluar..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Status Deposit Jaminan
              </label>
              <select
                value={cancelDepositAction}
                onChange={(e) =>
                  setCancelDepositAction(e.target.value as 'refunded' | 'held' | 'forfeited')
                }
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="forfeited">Forfeited (Deposit Hangus — Akui Pendapatan Batal)</option>
                <option value="refunded">Refunded (Dikembalikan ke Penyewa)</option>
                <option value="held">Held (Ditahan Sementara)</option>
              </select>
            </div>

            {cancelError && <p className="text-xs font-medium text-error">{cancelError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cancelling ? 'Membatalkan...' : 'Konfirmasi Batalkan Kontrak'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ActivateBookingModal
        rental={activateTarget}
        onClose={() => setActivateTarget(null)}
        onActivated={() => {
          setActivateTarget(null);
          onRefresh();
        }}
      />
    </div>
  );
}
