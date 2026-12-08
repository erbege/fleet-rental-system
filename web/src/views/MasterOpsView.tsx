import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  BadgeDollarSign,
  CheckCircle2,
  CreditCard,
  Edit3,
  Fuel,
  IdCard,
  Loader2,
  Plus,
  Receipt,
  Wallet,
  X,
} from 'lucide-react';
import {
  api,
  hasAnyPermission,
  hasPermission,
  type Driver,
  type DriverPayout,
  type DriverTripAdvance,
  type DriverTripExpense,
  type OperationalWallet,
  type Rental,
  type UserRole,
  type Vehicle,
  type VehicleRatePlan,
  type VehicleWithRatePlan,
} from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { ImageUploadField } from '../components/ImageUploadField';
import { ArchivedRestoreModal, useArchivedRestore } from '../components/ArchivedRestoreModal';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';
import { IdDateInput } from '../components/DateInput';
import { formatAuditDate, formatAuditDateTime } from '../lib/formatDate';

interface MasterOpsViewProps {
  vehicles: Vehicle[];
  userRole: UserRole;
  userPermissions?: string[];
  searchQuery?: string;
  onRefresh: () => void;
}

export function MasterOpsView({
  vehicles,
  userRole,
  userPermissions,
  searchQuery = '',
  onRefresh,
}: MasterOpsViewProps) {
  const [tab, setTab] = useState<'drivers' | 'rates' | 'wallets' | 'advances' | 'payouts'>(
    'drivers'
  );
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [rateVehicles, setRateVehicles] = useState<VehicleWithRatePlan[]>([]);
  const [wallets, setWallets] = useState<OperationalWallet[]>([]);
  const [advances, setAdvances] = useState<DriverTripAdvance[]>([]);
  const [payouts, setPayouts] = useState<DriverPayout[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');

  // Driver form
  const [showDriverForm, setShowDriverForm] = useState(false);
  const [drvCode, setDrvCode] = useState('');
  const [drvName, setDrvName] = useState('');
  const [drvPhotoUrl, setDrvPhotoUrl] = useState('');
  const [photoDriverTarget, setPhotoDriverTarget] = useState<Driver | null>(null);
  const [editDriverPhotoUrl, setEditDriverPhotoUrl] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [editDriverTarget, setEditDriverTarget] = useState<Driver | null>(null);
  const [edDrvCode, setEdDrvCode] = useState('');
  const [edDrvName, setEdDrvName] = useState('');
  const [edDrvPhone, setEdDrvPhone] = useState('');
  const [edDrvLicense, setEdDrvLicense] = useState('');
  const [edDrvLicenseType, setEdDrvLicenseType] = useState<'SIM A' | 'SIM B1' | 'SIM B2'>('SIM A');
  const [edDrvType, setEdDrvType] = useState<'permanent' | 'freelance'>('permanent');
  const [edDrvCycle, setEdDrvCycle] = useState<'monthly' | 'weekly' | 'per_trip'>('monthly');
  const [edDrvStatus, setEdDrvStatus] = useState<Driver['status']>('available');
  const [edDrvSalary, setEdDrvSalary] = useState(0);
  const [edDrvTripDaily, setEdDrvTripDaily] = useState(0);
  const [edDrvOvertime, setEdDrvOvertime] = useState(35000);
  const [edDrvBank, setEdDrvBank] = useState('');
  const [edDrvPhoto, setEdDrvPhoto] = useState('');
  const [edDrvError, setEdDrvError] = useState('');
  const [savingDriver, setSavingDriver] = useState(false);

  const [archiveDriverTarget, setArchiveDriverTarget] = useState<Driver | null>(null);
  const [archiveDriverReason, setArchiveDriverReason] = useState('');
  const [archiveDriverError, setArchiveDriverError] = useState('');
  const [archivingDriver, setArchivingDriver] = useState(false);
  const [drvPhone, setDrvPhone] = useState('');
  const [drvLicense, setDrvLicense] = useState('');
  const [drvLicenseType, setDrvLicenseType] = useState<'SIM A' | 'SIM B1' | 'SIM B2'>('SIM A');
  const [drvType, setDrvType] = useState<'permanent' | 'freelance'>('permanent');
  const [drvCycle, setDrvCycle] = useState<'monthly' | 'weekly' | 'per_trip'>('monthly');
  const [drvSalary, setDrvSalary] = useState(5000000);
  const [drvTripDaily, setDrvTripDaily] = useState(200000);

  // Rate Plan modal
  const [editRateVehicle, setEditRateVehicle] = useState<VehicleWithRatePlan | null>(null);
  const [rateForm, setRateForm] = useState<VehicleRatePlan>({
    vehicle_id: 0,
    hourly_rate: 75000,
    half_day_rate: 350000,
    daily_rate: 500000,
    weekly_rate: 3000000,
    monthly_rate: 11000000,
    yearly_rate: 110000000,
    overtime_rate_per_hour: 50000,
    driver_daily_surcharge: 200000,
    all_in_daily_surcharge: 350000,
    min_duration_hours: 6,
  });

  // Wallet create & top-up
  const [showWalletForm, setShowWalletForm] = useState(false);
  const [wCode, setWCode] = useState('');
  const [wType, setWType] = useState<'cash_box' | 'e_toll_card' | 'mypertamina'>('e_toll_card');
  const [wName, setWName] = useState('');
  const [wCard, setWCard] = useState('');
  const [wVehicleId, setWVehicleId] = useState('');
  const [wBalance, setWBalance] = useState(0);

  const [topUpTarget, setTopUpTarget] = useState<OperationalWallet | null>(null);
  const [topUpAmount, setTopUpAmount] = useState(500000);
  const [topUpNotes, setTopUpNotes] = useState('');

  const [editWalletTarget, setEditWalletTarget] = useState<OperationalWallet | null>(null);
  const [edWCode, setEdWCode] = useState('');
  const [edWType, setEdWType] = useState<'cash_box' | 'e_toll_card' | 'mypertamina'>('e_toll_card');
  const [edWName, setEdWName] = useState('');
  const [edWCard, setEdWCard] = useState('');
  const [edWVehicleId, setEdWVehicleId] = useState('');
  const [edWActive, setEdWActive] = useState(true);
  const [edWError, setEdWError] = useState('');
  const [savingWallet, setSavingWallet] = useState(false);

  // Tahap 3: Trip Advances & Expenses
  const [showAdvanceForm, setShowAdvanceForm] = useState(false);
  const [advRentalId, setAdvRentalId] = useState<number>(0);
  const [advCashWalletId, setAdvCashWalletId] = useState<number>(0);
  const [advEtollWalletId, setAdvEtollWalletId] = useState<number>(0);
  const [advFuelWalletId, setAdvFuelWalletId] = useState<number>(0);
  const [advDistanceKm, setAdvDistanceKm] = useState<number>(150);
  const [advRouteSummary, setAdvRouteSummary] = useState('');
  const [advCashAmount, setAdvCashAmount] = useState<number>(500000);
  const [advEtollAlloc, setAdvEtollAlloc] = useState<number>(200000);
  const [advFuelAlloc, setAdvFuelAlloc] = useState<number>(350000);

  const [expenseModalAdv, setExpenseModalAdv] = useState<DriverTripAdvance | null>(null);
  const [expCategory, setExpCategory] = useState<DriverTripExpense['category']>('toll');
  const [expInstrument, setExpInstrument] =
    useState<DriverTripExpense['payment_instrument']>('e_toll');
  const [expAmount, setExpAmount] = useState<number>(50000);
  const [expRef, setExpRef] = useState('');
  const [expNotes, setExpNotes] = useState('');

  // Tahap 3: Driver Payouts (Per-Trip & Periodic)
  const [showTripPayoutForm, setShowTripPayoutForm] = useState(false);
  const [payRentalId, setPayRentalId] = useState<number>(0);
  const [payOvertimeHrs, setPayOvertimeHrs] = useState<number>(0);
  const [payBonus, setPayBonus] = useState<number>(0);
  const [payDeductions, setPayDeductions] = useState<number>(0);

  const [showPeriodicForm, setShowPeriodicForm] = useState(false);
  const [perDriverId, setPerDriverId] = useState<number>(0);
  const [perStart, setPerStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [perEnd, setPerEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [perOvertimeHrs, setPerOvertimeHrs] = useState<number>(0);
  const [perBonus, setPerBonus] = useState<number>(0);

  const authUser = { role: userRole, permissions: userPermissions };
  const canManageDrivers = hasPermission(authUser, 'drivers.manage');
  const canManageFinance = hasAnyPermission(authUser, [
    'wallets.manage',
    'payouts.manage',
    'finance.create',
  ]);

  const loadAll = useCallback(async () => {
    try {
      const res = await api.get('/master-ops/bootstrap');
      const data = res.data;
      setDrivers(data.drivers ?? []);
      setRateVehicles(data.rate_plans ?? []);
      setWallets(data.wallets ?? []);
      setAdvances(data.advances ?? []);
      setPayouts(data.payouts ?? []);
      setRentals(data.rentals ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshDriversAndParent = useCallback(async () => {
    await loadAll();
    onRefresh();
  }, [loadAll, onRefresh]);

  const archivedDrivers = useArchivedRestore<Driver>(
    '/drivers/archived',
    (id) => `/drivers/${id}/restore`,
    (d) => ({
      id: d.id,
      title: `${d.driver_code} — ${d.name}`,
      subtitle: `${d.phone} • ${d.license_type} (${d.license_number})`,
      badge: d.employment_type === 'permanent' ? 'TETAP' : 'FREELANCE',
      deleted_at: d.deleted_at,
    }),
    refreshDriversAndParent
  );

  const [driverSearch, setDriverSearch] = useState('');
  const [driverStatusFilter, setDriverStatusFilter] = useState<'all' | Driver['status']>('all');
  const [driverTypeFilter, setDriverTypeFilter] = useState<'all' | 'permanent' | 'freelance'>('all');
  const [rateSearch, setRateSearch] = useState('');
  const [payoutSearch, setPayoutSearch] = useState('');
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');

  const filteredDrivers = drivers.filter((d) => {
    if (driverStatusFilter !== 'all' && d.status !== driverStatusFilter) return false;
    if (driverTypeFilter !== 'all' && d.employment_type !== driverTypeFilter) return false;
    return (
      matchesSearchQuery(searchQuery, d.driver_code, d.name, d.phone, d.license_number) &&
      matchesSearchQuery(driverSearch, d.driver_code, d.name, d.phone, d.license_number)
    );
  });
  const driversPager = useClientPagination(filteredDrivers, 10);

  const filteredRateVehicles = rateVehicles.filter(
    (v) =>
      matchesSearchQuery(searchQuery, v.plate_number, v.brand, v.model) &&
      matchesSearchQuery(rateSearch, v.plate_number, v.brand, v.model)
  );
  const ratesPager = useClientPagination(filteredRateVehicles, 10);

  const filteredPayouts = payouts.filter((p) => {
    if (payoutStatusFilter !== 'all' && p.status !== payoutStatusFilter) return false;
    return (
      matchesSearchQuery(searchQuery, p.payout_code, p.driver?.name, p.rental?.rental_code, p.rental?.vehicle?.plate_number) &&
      matchesSearchQuery(payoutSearch, p.payout_code, p.driver?.name, p.rental?.rental_code, p.rental?.vehicle?.plate_number)
    );
  });
  const payoutsPager = useClientPagination(filteredPayouts, 10);

  const handleIssueAdvance = async (e: FormEvent) => {
    e.preventDefault();
    setActionError('');
    try {
      await api.post('/trip-advances', {
        rental_id: advRentalId,
        cash_wallet_id: advCashWalletId || null,
        etoll_wallet_id: advEtollWalletId || null,
        fuel_wallet_id: advFuelWalletId || null,
        estimated_distance_km: advDistanceKm,
        route_summary: advRouteSummary || null,
        cash_advance_amount: advCashAmount,
        etoll_allocated_amount: advEtollAlloc,
        fuel_allocated_amount: advFuelAlloc,
        idempotency_key: crypto.randomUUID(),
      });
      setShowAdvanceForm(false);
      setAdvRouteSummary('');
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menyerahkan uang jalan.'
      );
    }
  };

  const handleRecordExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!expenseModalAdv) return;
    setActionError('');
    try {
      await api.post(`/trip-advances/${expenseModalAdv.id}/expenses`, {
        category: expCategory,
        payment_instrument: expInstrument,
        amount: expAmount,
        receipt_reference: expRef || null,
        notes: expNotes || null,
      });
      setExpenseModalAdv(null);
      setExpRef('');
      setExpNotes('');
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mencatat biaya trip.'
      );
    }
  };

  const handleSettleAdvance = async (advanceId: number) => {
    setActionError('');
    try {
      await api.post(`/trip-advances/${advanceId}/settle`, {
        notes: 'Pertanggungjawaban uang jalan & instrumen diverifikasi',
      });
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menyelesaikan settlement uang jalan.'
      );
    }
  };

  const handleGenerateTripPayout = async (e: FormEvent) => {
    e.preventDefault();
    setActionError('');
    try {
      await api.post('/drivers/payouts/per-trip', {
        rental_id: payRentalId,
        overtime_hours: payOvertimeHrs,
        bonus_amount: payBonus,
        deductions_amount: payDeductions,
      });
      setShowTripPayoutForm(false);
      setPayOvertimeHrs(0);
      setPayBonus(0);
      setPayDeductions(0);
      loadAll();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal membuat fee trip supir.'
      );
    }
  };

  const handleGeneratePeriodicPayout = async (e: FormEvent) => {
    e.preventDefault();
    setActionError('');
    try {
      await api.post('/drivers/payouts/periodic', {
        driver_id: perDriverId,
        period_start: perStart,
        period_end: perEnd,
        overtime_hours: perOvertimeHrs,
        bonus_amount: perBonus,
      });
      setShowPeriodicForm(false);
      setPerOvertimeHrs(0);
      setPerBonus(0);
      loadAll();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal membuat payroll periodik supir tetap.'
      );
    }
  };

  const handlePayDriver = async (payoutId: number) => {
    setActionError('');
    try {
      await api.post(`/drivers/payouts/${payoutId}/pay`, {});
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setActionError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal membayar payout supir.'
      );
    }
  };

  const handleCreateDriver = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/drivers', {
      driver_code: drvCode,
      name: drvName,
      photo_url: drvPhotoUrl || null,
      phone: drvPhone,
      license_number: drvLicense,
      license_type: drvLicenseType,
      employment_type: drvType,
      pay_cycle: drvCycle,
      base_salary: drvType === 'permanent' ? drvSalary : 0,
      trip_rate_daily: drvType === 'freelance' ? drvTripDaily : 0,
      overtime_rate_per_hour: 35000,
    });
    setDrvCode('');
    setDrvName('');
    setDrvPhotoUrl('');
    setDrvPhone('');
    setDrvLicense('');
    setShowDriverForm(false);
    loadAll();
  };

  const handleSaveDriverPhoto = async (e: FormEvent) => {
    e.preventDefault();
    if (!photoDriverTarget || savingPhoto) return;
    setSavingPhoto(true);
    setPhotoError('');
    try {
      await api.patch(`/drivers/${photoDriverTarget.id}`, {
        photo_url: editDriverPhotoUrl || null,
      });
      setPhotoDriverTarget(null);
      await loadAll();
      onRefresh();
    } catch (err: unknown) {
      setPhotoError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menyimpan foto pengemudi.'
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const openEditDriverModal = (d: Driver) => {
    setEditDriverTarget(d);
    setEdDrvCode(d.driver_code);
    setEdDrvName(d.name);
    setEdDrvPhone(d.phone.includes('*') ? '' : d.phone);
    setEdDrvLicense(d.license_number.includes('*') ? '' : d.license_number);
    setEdDrvLicenseType(d.license_type);
    setEdDrvType(d.employment_type);
    setEdDrvCycle(d.pay_cycle);
    setEdDrvStatus(d.status);
    setEdDrvSalary(Number(d.base_salary ?? 0));
    setEdDrvTripDaily(Number(d.trip_rate_daily ?? 0));
    setEdDrvOvertime(Number(d.overtime_rate_per_hour ?? 0));
    setEdDrvBank(d.bank_account_info ?? '');
    setEdDrvPhoto(d.photo_url ?? '');
    setEdDrvError('');
  };

  const handleSaveEditDriver = async (e: FormEvent) => {
    e.preventDefault();
    if (!editDriverTarget || savingDriver) return;
    setEdDrvError('');
    setSavingDriver(true);
    try {
      const payload: Record<string, unknown> = {
        driver_code: edDrvCode,
        name: edDrvName,
        license_type: edDrvLicenseType,
        employment_type: edDrvType,
        pay_cycle: edDrvCycle,
        status: edDrvStatus,
        base_salary: edDrvSalary,
        trip_rate_daily: edDrvTripDaily,
        overtime_rate_per_hour: edDrvOvertime,
        photo_url: edDrvPhoto || null,
      };
      if (edDrvPhone.trim()) payload.phone = edDrvPhone.trim();
      if (edDrvLicense.trim()) payload.license_number = edDrvLicense.trim();
      if (edDrvBank.trim() || editDriverTarget.bank_account_info !== null) {
        payload.bank_account_info = edDrvBank.trim() || null;
      }

      await api.patch(`/drivers/${editDriverTarget.id}`, payload);
      setEditDriverTarget(null);
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setEdDrvError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui data supir.'
      );
    } finally {
      setSavingDriver(false);
    }
  };

  const handleArchiveDriver = async (e: FormEvent) => {
    e.preventDefault();
    if (!archiveDriverTarget || archivingDriver) return;
    setArchiveDriverError('');
    setArchivingDriver(true);
    try {
      await api.delete(`/drivers/${archiveDriverTarget.id}`, {
        data: { reason: archiveDriverReason || undefined },
      });
      setArchiveDriverTarget(null);
      setArchiveDriverReason('');
      loadAll();
      onRefresh();
    } catch (err: unknown) {
      setArchiveDriverError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menonaktifkan supir.'
      );
    } finally {
      setArchivingDriver(false);
    }
  };

  const openRateModal = (v: VehicleWithRatePlan) => {
    const p = v.rate_plan;
    const baseDaily = Number(p?.daily_rate ?? v.daily_rate ?? 500000);
    setEditRateVehicle(v);
    setRateForm({
      vehicle_id: v.id,
      hourly_rate: Number(p?.hourly_rate ?? Math.round(baseDaily * 0.12)),
      half_day_rate: Number(p?.half_day_rate ?? Math.round(baseDaily * 0.65)),
      daily_rate: baseDaily,
      weekly_rate: Number(p?.weekly_rate ?? baseDaily * 6),
      monthly_rate: Number(p?.monthly_rate ?? baseDaily * 22),
      yearly_rate: Number(p?.yearly_rate ?? baseDaily * 220),
      overtime_rate_per_hour: Number(p?.overtime_rate_per_hour ?? Math.round(baseDaily * 0.1)),
      driver_daily_surcharge: Number(p?.driver_daily_surcharge ?? 200000),
      all_in_daily_surcharge: Number(p?.all_in_daily_surcharge ?? 350000),
      min_duration_hours: p?.min_duration_hours ?? 6,
    });
  };

  const handleSaveRatePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!editRateVehicle) return;
    await api.put(`/vehicles/${editRateVehicle.id}/rate-plan`, rateForm);
    setEditRateVehicle(null);
    loadAll();
    onRefresh();
  };

  const handleCreateWallet = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/wallets', {
      wallet_code: wCode,
      type: wType,
      name: wName,
      card_or_account_number: wCard || null,
      vehicle_id: wVehicleId ? Number(wVehicleId) : null,
      current_balance: wBalance,
    });
    setWCode('');
    setWName('');
    setWCard('');
    setWBalance(0);
    setShowWalletForm(false);
    loadAll();
  };

  const handleTopUp = async (e: FormEvent) => {
    e.preventDefault();
    if (!topUpTarget) return;
    await api.post(`/wallets/${topUpTarget.id}/topup`, {
      amount: topUpAmount,
      notes: topUpNotes || `Top-up ${topUpTarget.name}`,
      idempotency_key: crypto.randomUUID(),
    });
    setTopUpTarget(null);
    setTopUpNotes('');
    loadAll();
  };

  const openEditWalletModal = (w: OperationalWallet) => {
    setEditWalletTarget(w);
    setEdWCode(w.wallet_code);
    setEdWType(w.type);
    setEdWName(w.name);
    setEdWCard(w.card_or_account_number ?? '');
    setEdWVehicleId(w.vehicle_id ? String(w.vehicle_id) : '');
    setEdWActive(Boolean(w.is_active));
    setEdWError('');
  };

  const handleSaveEditWallet = async (e: FormEvent) => {
    e.preventDefault();
    if (!editWalletTarget || savingWallet) return;
    setEdWError('');
    setSavingWallet(true);
    try {
      await api.patch(`/wallets/${editWalletTarget.id}`, {
        wallet_code: edWCode,
        type: edWType,
        name: edWName,
        card_or_account_number: edWCard || null,
        vehicle_id: edWVehicleId ? Number(edWVehicleId) : null,
        is_active: edWActive,
      });
      setEditWalletTarget(null);
      loadAll();
    } catch (err: unknown) {
      setEdWError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui dompet/kartu.'
      );
    } finally {
      setSavingWallet(false);
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="label-caps text-on-surface-variant">
            Multi-Service Core • Drivers, Tiered Pricing &amp; Prepaid Instruments
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            Supir, Paket Tarif &amp; Dompet Operasional
          </h1>
        </div>

        <div className="flex w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded bg-surface-container-low p-1 lg:w-auto lg:flex-wrap">
          {(
            [
              ['drivers', `Master Supir (${drivers.length})`],
              ['rates', `Paket Tarif (${rateVehicles.length})`],
              ['wallets', `e-Toll & MyPertamina (${wallets.length})`],
              ['advances', `Uang Jalan & Trip (${advances.length})`],
              ['payouts', `Payroll & Fee Supir (${payouts.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === id
                  ? 'bg-primary-container text-white shadow-sm'
                  : 'text-on-surface-variant hover:bg-surface-container'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="rounded border border-error/40 bg-error-container px-4 py-2 text-xs font-medium text-on-error-container">
          {actionError}
        </div>
      )}

      {tab === 'drivers' && (
        <div className="space-y-4">
          {canManageDrivers && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => archivedDrivers.openModal()}
                className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-primary-slate hover:bg-surface-container-low"
              >
                <Archive className="h-4 w-4 text-on-surface-variant" /> Lihat Arsip
              </button>
              <button
                type="button"
                onClick={() => setShowDriverForm((s) => !s)}
                className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
              >
                <Plus className="h-4 w-4" /> Tambah Supir
              </button>
            </div>
          )}

          {showDriverForm && (
            <form
              onSubmit={handleCreateDriver}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-4"
            >
              <input
                type="text"
                placeholder="Kode (DRV-004)"
                value={drvCode}
                onChange={(e) => setDrvCode(e.target.value)}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
              />
              <input
                type="text"
                placeholder="Nama Lengkap"
                value={drvName}
                onChange={(e) => setDrvName(e.target.value)}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
              <input
                type="text"
                placeholder="No. HP (0812...)"
                value={drvPhone}
                onChange={(e) => setDrvPhone(e.target.value)}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
              />
              <div className="flex gap-2">
                <select
                  value={drvLicenseType}
                  onChange={(e) => setDrvLicenseType(e.target.value as 'SIM A' | 'SIM B1' | 'SIM B2')}
                  className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="SIM A">SIM A</option>
                  <option value="SIM B1">SIM B1</option>
                  <option value="SIM B2">SIM B2</option>
                </select>
                <input
                  type="text"
                  placeholder="No. SIM"
                  value={drvLicense}
                  onChange={(e) => setDrvLicense(e.target.value)}
                  required
                  className="h-9 flex-1 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>

              <select
                value={drvType}
                onChange={(e) => {
                  const val = e.target.value as 'permanent' | 'freelance';
                  setDrvType(val);
                  setDrvCycle(val === 'permanent' ? 'monthly' : 'per_trip');
                }}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="permanent">Supir Tetap (Permanent)</option>
                <option value="freelance">Supir Non-Tetap (Freelance)</option>
              </select>

              <select
                value={drvCycle}
                onChange={(e) => setDrvCycle(e.target.value as 'monthly' | 'weekly' | 'per_trip')}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="monthly">Gaji Bulanan</option>
                <option value="weekly">Gaji Mingguan</option>
                <option value="per_trip">Bayar Per Trip</option>
              </select>

              {drvType === 'permanent' ? (
                <input
                  type="number"
                  placeholder="Gaji Pokok (Rp)"
                  value={drvSalary}
                  onChange={(e) => setDrvSalary(Number(e.target.value))}
                  className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              ) : (
                <input
                  type="number"
                  placeholder="Tarif Per Hari/Trip (Rp)"
                  value={drvTripDaily}
                  onChange={(e) => setDrvTripDaily(Number(e.target.value))}
                  className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              )}

              <div className="md:col-span-3">
                <ImageUploadField
                  label="Foto Profil Supir (Opsional)"
                  folder="drivers"
                  value={drvPhotoUrl}
                  onChange={setDrvPhotoUrl}
                  hint="Drag & drop di web atau ambil foto kamera/galeri dari HP"
                />
              </div>

              <div className="flex items-end justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDriverForm(false)}
                  className="h-9 rounded border border-outline-variant px-3 text-xs font-semibold text-on-surface"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white"
                >
                  Simpan Supir
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={driverTypeFilter}
                  onChange={(e) => {
                    setDriverTypeFilter(e.target.value as typeof driverTypeFilter);
                    driversPager.setPage(1);
                  }}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
                >
                  <option value="all">Semua Tipe Supir</option>
                  <option value="permanent">Supir Tetap</option>
                  <option value="freelance">Freelance (Per Trip)</option>
                </select>
                <select
                  value={driverStatusFilter}
                  onChange={(e) => {
                    setDriverStatusFilter(e.target.value as typeof driverStatusFilter);
                    driversPager.setPage(1);
                  }}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
                >
                  <option value="all">Semua Status</option>
                  <option value="available">Available</option>
                  <option value="on_duty">On Duty</option>
                  <option value="on_leave">On Leave</option>
                  <option value="inactive">Inactive</option>
                </select>
                {(driverTypeFilter !== 'all' || driverStatusFilter !== 'all' || driverSearch !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setDriverTypeFilter('all');
                      setDriverStatusFilter('all');
                      setDriverSearch('');
                      driversPager.setPage(1);
                    }}
                    className="text-xs font-semibold text-secondary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <TableSearchInput
                value={driverSearch}
                onChange={(val) => {
                  setDriverSearch(val);
                  driversPager.setPage(1);
                }}
                placeholder="Cari kode, nama, no. HP supir..."
                className="w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
            <table className="w-full card-table text-left text-sm">
              <thead className="border-b border-surface-container bg-surface-container-low">
                <tr>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode</th>
                  <th className="label-caps px-3 py-2.5 text-on-surface-variant">Foto &amp; Nama Supir</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Jenis Supir</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                    Skema Upah
                  </th>
                  {canManageDrivers && (
                    <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                      Aksi
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {loading && drivers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManageDrivers ? 6 : 5}
                      className="px-4 py-8 text-center text-xs text-on-surface-variant"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                        Memuat data supir...
                      </span>
                    </td>
                  </tr>
                ) : driversPager.paginatedItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManageDrivers ? 6 : 5}
                      className="px-4 py-8 text-center text-xs text-on-surface-variant"
                    >
                      Tidak ada data supir yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  driversPager.paginatedItems.map((d) => (
                  <tr key={d.id} className="align-middle hover:bg-surface-bright">
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                      <span className="inline-flex items-center gap-1.5">
                        <IdCard className="h-3.5 w-3.5 text-secondary" />
                        {d.driver_code}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <div className="flex items-center gap-2.5">
                        {d.photo_url ? (
                          <img
                            src={d.photo_url}
                            alt={d.name}
                            loading="lazy"
                            decoding="async"
                            className="h-9 w-9 shrink-0 rounded-full border border-outline-variant object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container font-telemetry text-[11px] font-bold text-on-surface">
                            {d.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((w) => w[0])
                              .join('')
                              .toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-on-surface">{d.name}</div>
                          <div className="font-telemetry text-[11px] text-on-surface-variant">
                            {d.license_type}: {d.license_number} • {d.phone}
                          </div>
                        </div>
                        {canManageDrivers && (
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoDriverTarget(d);
                              setEditDriverPhotoUrl(d.photo_url ?? '');
                              setPhotoError('');
                            }}
                            className="ml-1 whitespace-nowrap rounded border border-outline-variant px-2 py-0.5 text-[10px] font-semibold text-on-surface hover:border-secondary hover:bg-secondary/5"
                          >
                            {d.photo_url ? 'Ganti Foto' : '+ Foto'}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={d.employment_type === 'permanent' ? 'encrypted' : 'warning'}
                        label={
                          d.employment_type === 'permanent'
                            ? `TETAP (${d.pay_cycle.toUpperCase()})`
                            : 'FREELANCE (PER TRIP)'
                        }
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={d.status === 'available' ? 'active' : 'idle'}
                        label={d.status.replace('_', ' ').toUpperCase()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                      {d.employment_type === 'permanent'
                        ? d.base_salary != null
                          ? `Gaji: Rp ${d.base_salary.toLocaleString('id-ID')}`
                          : 'Masked'
                        : `Trip: Rp ${d.trip_rate_daily.toLocaleString('id-ID')}/hari`}
                    </td>
                    {canManageDrivers && (
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditDriverModal(d)}
                            title="Edit Biodata & Tarif Supir"
                            className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                          >
                            <Edit3 className="h-3 w-3 text-secondary" /> Edit
                          </button>
                          {d.status !== 'on_duty' && (
                            <button
                              type="button"
                              onClick={() => {
                                setArchiveDriverTarget(d);
                                setArchiveDriverReason('');
                                setArchiveDriverError('');
                              }}
                              title="Nonaktifkan & Arsipkan Supir"
                              className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-error hover:bg-error-container/40"
                            >
                              <Archive className="h-3 w-3" /> Nonaktifkan
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )))}
              </tbody>
            </table>
            </div>
            <PaginationBar
              page={driversPager.page}
              lastPage={driversPager.lastPage}
              perPage={driversPager.perPage}
              total={driversPager.total}
              from={driversPager.from}
              to={driversPager.to}
              onPageChange={driversPager.setPage}
              onPerPageChange={driversPager.setPerPage}
              unitLabel="supir"
            />
          </div>
        </div>
      )}

      {tab === 'rates' && (
        <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
            <span className="label-caps text-on-surface-variant">Matriks Tarif Per Unit</span>
            <TableSearchInput
              value={rateSearch}
              onChange={(val) => {
                setRateSearch(val);
                ratesPager.setPage(1);
              }}
              placeholder="Cari plat atau nama kendaraan..."
              className="w-full sm:w-64"
            />
          </div>
          <div className="overflow-x-auto">
          <table className="w-full card-table text-left text-sm">
            <thead className="border-b border-surface-container bg-surface-container-low">
              <tr>
                <th className="label-caps px-3 py-2.5 text-on-surface-variant">Unit</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Per Jam</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Harian</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Mingguan</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Bulanan</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Tahunan</th>
                <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {ratesPager.paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                    Tidak ada unit kendaraan yang cocok.
                  </td>
                </tr>
              ) : (
                ratesPager.paginatedItems.map((v) => {
                  const p = v.rate_plan;
                  return (
                    <tr key={v.id} className="align-middle hover:bg-surface-bright">
                      <td className="px-3 py-2.5 text-xs">
                        <div className="whitespace-nowrap font-telemetry font-bold text-on-surface">
                          {v.plate_number}
                        </div>
                        <div className="text-[11px] text-on-surface-variant">
                          {v.brand} {v.model}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                        Rp {Number(p?.hourly_rate ?? 0).toLocaleString('id-ID')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs font-bold text-on-surface">
                        Rp {Number(p?.daily_rate ?? v.daily_rate ?? 0).toLocaleString('id-ID')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                        Rp {Number(p?.weekly_rate ?? 0).toLocaleString('id-ID')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                        Rp {Number(p?.monthly_rate ?? 0).toLocaleString('id-ID')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface">
                        Rp {Number(p?.yearly_rate ?? 0).toLocaleString('id-ID')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => openRateModal(v)}
                          className="inline-flex items-center gap-1 rounded border border-outline-variant px-2.5 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                        >
                          <BadgeDollarSign className="h-3.5 w-3.5 text-secondary" /> Atur Tarif
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
          <PaginationBar
            page={ratesPager.page}
            lastPage={ratesPager.lastPage}
            perPage={ratesPager.perPage}
            total={ratesPager.total}
            from={ratesPager.from}
            to={ratesPager.to}
            onPageChange={ratesPager.setPage}
            onPerPageChange={ratesPager.setPerPage}
            unitLabel="unit"
          />
        </div>
      )}

      {tab === 'wallets' && (
        <div className="space-y-4">
          {canManageFinance && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowWalletForm((s) => !s)}
                className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
              >
                <Plus className="h-4 w-4" /> Tambah Dompet / Kartu e-Toll
              </button>
            </div>
          )}

          {showWalletForm && canManageFinance && (
            <form
              onSubmit={handleCreateWallet}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-6"
            >
              <input
                type="text"
                placeholder="Kode (ETOLL-003)"
                value={wCode}
                onChange={(e) => setWCode(e.target.value)}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
              />
              <select
                value={wType}
                onChange={(e) => setWType(e.target.value as 'cash_box' | 'e_toll_card' | 'mypertamina')}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="e_toll_card">Kartu e-Toll</option>
                <option value="mypertamina">Saldo MyPertamina</option>
                <option value="cash_box">Kas Operasional Tunai</option>
              </select>
              <input
                type="text"
                placeholder="Nama Kartu / Akun"
                value={wName}
                onChange={(e) => setWName(e.target.value)}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
              <input
                type="text"
                placeholder="No. Kartu / ID Akun"
                value={wCard}
                onChange={(e) => setWCard(e.target.value)}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
              />
              <select
                value={wVehicleId}
                onChange={(e) => setWVehicleId(e.target.value)}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
              >
                <option value="">Umum (Korporat)</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  value={wBalance}
                  onChange={(e) => setWBalance(Number(e.target.value))}
                  placeholder="Saldo Awal"
                  className="h-9 w-24 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                />
                <button
                  type="submit"
                  className="h-9 flex-1 rounded bg-secondary px-2 text-xs font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {wallets.map((w) => (
              <div
                key={w.id}
                className={`flex flex-col justify-between rounded-lg border border-surface-container bg-surface-container-lowest p-4 shadow-sm ${
                  !w.is_active ? 'opacity-65' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-telemetry text-xs font-bold text-secondary">
                        {w.wallet_code}
                      </span>
                      {!w.is_active && <StatusChip variant="alert" label="NONAKTIF" />}
                    </div>
                    {w.type === 'e_toll_card' ? (
                      <CreditCard className="h-4 w-4 text-secondary" />
                    ) : (
                      <Wallet className="h-4 w-4 text-on-tertiary-container" />
                    )}
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-on-surface">{w.name}</h3>
                  {w.card_or_account_number && (
                    <p className="font-telemetry text-[11px] text-on-surface-variant">
                      {w.card_or_account_number}
                    </p>
                  )}
                  {w.vehicle && (
                    <p className="mt-1 font-telemetry text-[11px] text-on-surface-variant">
                      Unit: {w.vehicle.plate_number}
                    </p>
                  )}
                </div>

                <div className="mt-4 border-t border-surface-container pt-3">
                  <span className="label-caps text-on-surface-variant">Saldo Saat Ini</span>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="font-telemetry text-lg font-bold text-on-surface">
                      Rp {Number(w.current_balance).toLocaleString('id-ID')}
                    </span>
                    {canManageFinance && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditWalletModal(w)}
                          title="Edit / Nonaktifkan Dompet"
                          className="rounded border border-outline-variant p-1.5 text-on-surface hover:border-secondary"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-secondary" />
                        </button>
                        <button
                          type="button"
                          disabled={!w.is_active}
                          onClick={() => {
                            setTopUpTarget(w);
                            setTopUpAmount(500000);
                          }}
                          className="rounded bg-primary-slate px-2.5 py-1 text-xs font-semibold text-white hover:bg-primary-container disabled:opacity-40"
                        >
                          + Top-Up
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Rate Plan Modal */}
      {editRateVehicle && (
        <div
          onClick={() => setEditRateVehicle(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveRatePlan}
            className="w-full max-w-lg space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Tiered Pricing Configuration</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editRateVehicle.plate_number} — {editRateVehicle.brand} {editRateVehicle.model}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditRateVehicle(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  ['hourly_rate', 'Tarif Per Jam (Rp)'],
                  ['half_day_rate', 'Tarif Half-Day 12 Jam (Rp)'],
                  ['daily_rate', 'Tarif Harian 24 Jam (Rp)'],
                  ['weekly_rate', 'Tarif Mingguan (Rp)'],
                  ['monthly_rate', 'Tarif Bulanan (Rp)'],
                  ['yearly_rate', 'Tarif Tahunan (Rp)'],
                  ['overtime_rate_per_hour', 'Overtime / Jam (Rp)'],
                  ['driver_daily_surcharge', 'Tambahan Jasa Sopir / Hari'],
                  ['all_in_daily_surcharge', 'Tambahan Paket All-In / Hari'],
                  ['min_duration_hours', 'Minimum Sewa (Jam)'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="label-caps mb-1 block text-on-surface-variant">{label}</label>
                  <input
                    type="number"
                    min={0}
                    value={rateForm[field]}
                    onChange={(e) => setRateForm({ ...rateForm, [field]: Number(e.target.value) })}
                    required
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditRateVehicle(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-primary-slate px-4 py-1.5 text-xs font-semibold text-white"
              >
                Simpan Paket Tarif
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Top-Up Wallet Modal */}
      {topUpTarget && (
        <div
          onClick={() => setTopUpTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleTopUp}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Balance Transfer (Non-Expense)</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  Top-Up {topUpTarget.wallet_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTopUpTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Nominal Top-Up (Rp)
              </label>
              <input
                type="number"
                min={1000}
                value={topUpAmount}
                onChange={(e) => setTopUpAmount(Number(e.target.value))}
                required
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
              />
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Catatan</label>
              <input
                type="text"
                value={topUpNotes}
                onChange={(e) => setTopUpNotes(e.target.value)}
                placeholder="Transfer dari Kas/Bank BCA"
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTopUpTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white"
              >
                Konfirmasi Top-Up
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'advances' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-on-surface-variant">
              Kelola Uang Jalan Tunai, Kartu e-Toll, dan Saldo MyPertamina berdasarkan jarak &amp; rute
              kontrak dengan sopir.
            </p>
            <button
              type="button"
              onClick={() => {
                setShowAdvanceForm((s) => !s);
                const driverRentals = rentals.filter((r) => Boolean(r.driver_id));
                if (driverRentals.length > 0 && advRentalId === 0) {
                  setAdvRentalId(driverRentals[0].id);
                }
                const cashW = wallets.find((w) => w.type === 'cash_box');
                const etollW = wallets.find((w) => w.type === 'e_toll_card');
                const fuelW = wallets.find((w) => w.type === 'mypertamina');
                if (cashW && advCashWalletId === 0) setAdvCashWalletId(cashW.id);
                if (etollW && advEtollWalletId === 0) setAdvEtollWalletId(etollW.id);
                if (fuelW && advFuelWalletId === 0) setAdvFuelWalletId(fuelW.id);
              }}
              className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
            >
              <Plus className="h-4 w-4" /> Serahkan Uang Jalan
            </button>
          </div>

          {showAdvanceForm && (
            <form
              onSubmit={handleIssueAdvance}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-3"
            >
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Kontrak Sewa (Dengan Supir)
                </label>
                <select
                  value={advRentalId}
                  onChange={(e) => setAdvRentalId(Number(e.target.value))}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                >
                  <option value={0}>-- Pilih Kontrak --</option>
                  {rentals
                    .filter((r) => Boolean(r.driver_id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.rental_code} — {r.vehicle?.plate_number} ({r.driver?.name})
                      </option>
                    ))}
                </select>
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
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Ringkasan Rute
                </label>
                <input
                  type="text"
                  placeholder="Jakarta — Tol Cipularang — Bandung"
                  value={advRouteSummary}
                  onChange={(e) => setAdvRouteSummary(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Sumber Kas Tunai &amp; Nominal (Rp)
                </label>
                <div className="flex gap-2">
                  <select
                    value={advCashWalletId}
                    onChange={(e) => setAdvCashWalletId(Number(e.target.value))}
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                  >
                    <option value={0}>-- Kas --</option>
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
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Kartu e-Toll &amp; Plafon (Rp)
                </label>
                <div className="flex gap-2">
                  <select
                    value={advEtollWalletId}
                    onChange={(e) => setAdvEtollWalletId(Number(e.target.value))}
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                  >
                    <option value={0}>-- e-Toll --</option>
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
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  MyPertamina &amp; Plafon BBM (Rp)
                </label>
                <div className="flex gap-2">
                  <select
                    value={advFuelWalletId}
                    onChange={(e) => setAdvFuelWalletId(Number(e.target.value))}
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                  >
                    <option value={0}>-- MyPertamina --</option>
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
                    className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 md:col-span-3">
                <button
                  type="button"
                  onClick={() => setShowAdvanceForm(false)}
                  className="h-9 rounded border border-outline-variant px-4 text-xs font-semibold text-on-surface"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white"
                >
                  Cairkan Uang Jalan
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            {advances.map((adv) => (
              <div
                key={adv.id}
                className="rounded-lg border border-surface-container bg-surface-container-lowest p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-surface-container pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-telemetry text-xs font-bold text-secondary">
                        {adv.advance_code}
                      </span>
                      <StatusChip
                        variant={adv.status === 'settled' ? 'active' : 'alert'}
                        label={adv.status.toUpperCase()}
                      />
                      <span className="font-telemetry text-xs text-on-surface-variant">
                        {adv.rental?.rental_code} • {adv.rental?.vehicle?.plate_number}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-on-surface">
                      Supir: {adv.driver?.name} ({adv.driver?.driver_code}) —{' '}
                      {adv.route_summary ?? 'Rute operasional'} ({adv.estimated_distance_km} km)
                    </p>
                  </div>

                  {adv.status !== 'settled' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setExpenseModalAdv(adv)}
                        className="inline-flex items-center gap-1 rounded border border-outline-variant px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container"
                      >
                        <Receipt className="h-3.5 w-3.5 text-secondary" /> + Catat Biaya
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSettleAdvance(adv.id)}
                        className="inline-flex items-center gap-1 rounded bg-primary-slate px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-container"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Settlement Uang Jalan
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded bg-surface-container-low p-2.5 text-xs">
                    <div className="label-caps text-on-surface-variant">Kas Tunai</div>
                    <div className="mt-1 font-telemetry font-bold text-on-surface">
                      Diserahkan: Rp {Number(adv.cash_advance_amount).toLocaleString('id-ID')}
                    </div>
                    <div className="font-telemetry text-[11px] text-on-surface-variant">
                      Terpakai: Rp {Number(adv.total_cash_spent).toLocaleString('id-ID')}
                      {adv.status === 'settled' && (
                        <>
                          {' '}
                          •{' '}
                          {Number(adv.cash_reimbursed_amount) > 0
                            ? `Reimburse: Rp ${Number(adv.cash_reimbursed_amount).toLocaleString('id-ID')}`
                            : `Kembali: Rp ${Number(adv.cash_returned_amount).toLocaleString('id-ID')}`}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="rounded bg-surface-container-low p-2.5 text-xs">
                    <div className="label-caps flex items-center gap-1 text-on-surface-variant">
                      <CreditCard className="h-3 w-3 text-secondary" /> e-Toll (
                      {adv.etoll_wallet?.wallet_code ?? '-'})
                    </div>
                    <div className="mt-1 font-telemetry font-bold text-on-surface">
                      Terpakai: Rp {Number(adv.total_etoll_spent).toLocaleString('id-ID')}
                    </div>
                    <div className="font-telemetry text-[11px] text-on-surface-variant">
                      Plafon: Rp {Number(adv.etoll_allocated_amount).toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="rounded bg-surface-container-low p-2.5 text-xs">
                    <div className="label-caps flex items-center gap-1 text-on-surface-variant">
                      <Fuel className="h-3 w-3 text-secondary" /> MyPertamina (
                      {adv.fuel_wallet?.wallet_code ?? '-'})
                    </div>
                    <div className="mt-1 font-telemetry font-bold text-on-surface">
                      Terpakai: Rp {Number(adv.total_fuel_spent).toLocaleString('id-ID')}
                    </div>
                    <div className="font-telemetry text-[11px] text-on-surface-variant">
                      Plafon: Rp {Number(adv.fuel_allocated_amount).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>

                {adv.expenses && adv.expenses.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded border border-surface-container">
                    <table className="card-table w-full text-left text-xs">
                      <thead className="border-b border-surface-container bg-surface-container-low/60">
                        <tr>
                          <th className="px-3 py-1.5 text-on-surface-variant">Kategori</th>
                          <th className="px-3 py-1.5 text-on-surface-variant">Instrumen</th>
                          <th className="px-3 py-1.5 text-on-surface-variant">Referensi / Catatan</th>
                          <th className="px-3 py-1.5 text-right text-on-surface-variant">Nominal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-container">
                        {adv.expenses.map((ex) => (
                          <tr key={ex.id}>
                            <td className="px-3 py-1.5 font-semibold uppercase text-on-surface">
                              {ex.category}
                            </td>
                            <td className="px-3 py-1.5 font-telemetry text-secondary">
                              {ex.payment_instrument}
                              {ex.wallet ? ` (${ex.wallet.wallet_code})` : ''}
                            </td>
                            <td className="px-3 py-1.5 text-on-surface-variant">
                              {ex.receipt_reference ? `[${ex.receipt_reference}] ` : ''}
                              {ex.notes ?? '-'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-telemetry font-bold text-on-surface">
                              Rp {Number(ex.amount).toLocaleString('id-ID')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'payouts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-on-surface-variant">
              Penggajian periodik Supir Tetap (bulanan/mingguan) &amp; settlement fee per-trip Supir
              Non-Tetap / Freelance.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowTripPayoutForm((s) => !s);
                  const dRentals = rentals.filter((r) => Boolean(r.driver_id));
                  if (dRentals.length > 0 && payRentalId === 0) setPayRentalId(dRentals[0].id);
                }}
                className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container"
              >
                <Plus className="h-3.5 w-3.5 text-secondary" /> Hitung Fee Trip (Freelance)
              </button>
              {canManageFinance && (
                <button
                  type="button"
                  onClick={() => {
                    setShowPeriodicForm((s) => !s);
                    const perm = drivers.find((d) => d.employment_type === 'permanent');
                    if (perm && perDriverId === 0) setPerDriverId(perm.id);
                  }}
                  className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
                >
                  <Plus className="h-4 w-4" /> Generate Gaji Tetap
                </button>
              )}
            </div>
          </div>

          {showTripPayoutForm && (
            <form
              onSubmit={handleGenerateTripPayout}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-4"
            >
              <select
                value={payRentalId}
                onChange={(e) => setPayRentalId(Number(e.target.value))}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface md:col-span-2"
              >
                <option value={0}>-- Pilih Kontrak Dengan Supir --</option>
                {rentals
                  .filter((r) => Boolean(r.driver_id))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.rental_code} — {r.driver?.name} ({r.status.toUpperCase()})
                    </option>
                  ))}
              </select>
              <input
                type="number"
                min={0}
                placeholder="Jam Lembur"
                value={payOvertimeHrs}
                onChange={(e) => setPayOvertimeHrs(Number(e.target.value))}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                title="Jam Lembur"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder="Bonus"
                  value={payBonus}
                  onChange={(e) => setPayBonus(Number(e.target.value))}
                  className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                  title="Bonus"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Potongan"
                  value={payDeductions}
                  onChange={(e) => setPayDeductions(Number(e.target.value))}
                  className="h-9 w-1/2 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                  title="Potongan"
                />
              </div>
              <div className="flex justify-end gap-2 md:col-span-4">
                <button
                  type="button"
                  onClick={() => setShowTripPayoutForm(false)}
                  className="h-9 rounded border border-outline-variant px-4 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white"
                >
                  Hitung &amp; Buat Payout Trip
                </button>
              </div>
            </form>
          )}

          {showPeriodicForm && canManageFinance && (
            <form
              onSubmit={handleGeneratePeriodicPayout}
              className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-5"
            >
              <select
                value={perDriverId}
                onChange={(e) => setPerDriverId(Number(e.target.value))}
                required
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              >
                <option value={0}>-- Pilih Supir Tetap --</option>
                {drivers
                  .filter((d) => d.employment_type === 'permanent')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.driver_code} — {d.name} ({d.pay_cycle})
                    </option>
                  ))}
              </select>
              <IdDateInput
                value={perStart}
                onChange={setPerStart}
                required
                wrapperClassName="w-full"
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
              />
              <IdDateInput
                value={perEnd}
                onChange={setPerEnd}
                required
                wrapperClassName="w-full"
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
              />
              <input
                type="number"
                min={0}
                placeholder="Lembur (Jam)"
                value={perOvertimeHrs}
                onChange={(e) => setPerOvertimeHrs(Number(e.target.value))}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                title="Lembur (Jam)"
              />
              <input
                type="number"
                min={0}
                placeholder="Bonus (Rp)"
                value={perBonus}
                onChange={(e) => setPerBonus(Number(e.target.value))}
                className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                title="Bonus (Rp)"
              />
              <div className="flex justify-end gap-2 md:col-span-5">
                <button
                  type="button"
                  onClick={() => setShowPeriodicForm(false)}
                  className="h-9 rounded border border-outline-variant px-4 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded bg-primary-slate px-4 text-xs font-semibold text-white"
                >
                  Generate Gaji Supir Tetap
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={payoutStatusFilter}
                  onChange={(e) => {
                    setPayoutStatusFilter(e.target.value as typeof payoutStatusFilter);
                    payoutsPager.setPage(1);
                  }}
                  className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
                >
                  <option value="all">Semua Status Payout</option>
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                </select>
                {(payoutStatusFilter !== 'all' || payoutSearch !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutStatusFilter('all');
                      setPayoutSearch('');
                      payoutsPager.setPage(1);
                    }}
                    className="text-xs font-semibold text-secondary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <TableSearchInput
                value={payoutSearch}
                onChange={(val) => {
                  setPayoutSearch(val);
                  payoutsPager.setPage(1);
                }}
                placeholder="Cari kode payout, supir, kode sewa..."
                className="w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
            <table className="w-full card-table text-left text-sm">
              <thead className="border-b border-surface-container bg-surface-container-low">
                <tr>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Kode Payout</th>
                  <th className="label-caps px-3 py-2.5 text-on-surface-variant">Supir &amp; Tipe</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Periode / Trip</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                    Pokok + Lembur
                  </th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                    Net Payout
                  </th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
                  <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {payoutsPager.paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                      Tidak ada payout yang sesuai filter atau pencarian.
                    </td>
                  </tr>
                ) : (
                  payoutsPager.paginatedItems.map((p) => (
                  <tr key={p.id} className="align-middle hover:bg-surface-bright">
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs font-bold text-on-surface">
                      {p.payout_code}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <div className="font-semibold text-on-surface">{p.driver?.name}</div>
                      <div className="text-[11px] uppercase text-secondary">
                        {p.payout_type.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface-variant">
                      {p.rental
                        ? `${p.rental.rental_code} (${p.rental.vehicle?.plate_number ?? '-'})`
                        : `${formatAuditDate(p.period_start)} – ${formatAuditDate(p.period_end)}`}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs text-on-surface-variant">
                      Rp {Number(p.base_amount).toLocaleString('id-ID')} +{' '}
                      {Number(p.overtime_amount).toLocaleString('id-ID')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-telemetry text-xs font-bold text-on-surface">
                      Rp {Number(p.net_payout).toLocaleString('id-ID')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusChip
                        variant={p.status === 'paid' ? 'active' : 'alert'}
                        label={p.status.toUpperCase()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      {p.status !== 'paid' && canManageFinance ? (
                        <button
                          type="button"
                          onClick={() => handlePayDriver(p.id)}
                          className="rounded bg-secondary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky"
                        >
                          Bayar Sekarang
                        </button>
                      ) : (
                        <span className="font-telemetry text-[11px] text-on-surface-variant">
                          {p.paid_at ? formatAuditDateTime(p.paid_at) : '-'}
                        </span>
                      )}
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
            </div>
            <PaginationBar
              page={payoutsPager.page}
              lastPage={payoutsPager.lastPage}
              perPage={payoutsPager.perPage}
              total={payoutsPager.total}
              from={payoutsPager.from}
              to={payoutsPager.to}
              onPageChange={payoutsPager.setPage}
              onPerPageChange={payoutsPager.setPerPage}
              unitLabel="payout"
            />
          </div>
        </div>
      )}

      {/* Record Trip Expense Modal */}
      {expenseModalAdv && (
        <div
          onClick={() => setExpenseModalAdv(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleRecordExpense}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Catat Biaya Operasional Trip</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {expenseModalAdv.advance_code} ({expenseModalAdv.driver?.name})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setExpenseModalAdv(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Kategori</label>
                <select
                  value={expCategory}
                  onChange={(e) =>
                    setExpCategory(e.target.value as DriverTripExpense['category'])
                  }
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="toll">Tol</option>
                  <option value="fuel">BBM</option>
                  <option value="parking">Parkir</option>
                  <option value="driver_meal">Makan Supir</option>
                  <option value="lodging">Akomodasi / Penginapan</option>
                  <option value="other">Lainnya</option>
                </select>
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Sumber / Instrumen
                </label>
                <select
                  value={expInstrument}
                  onChange={(e) =>
                    setExpInstrument(e.target.value as DriverTripExpense['payment_instrument'])
                  }
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="e_toll">Kartu e-Toll</option>
                  <option value="mypertamina">Saldo MyPertamina</option>
                  <option value="cash_advance">Uang Jalan Tunai</option>
                  <option value="driver_personal">Talangan Pribadi Supir</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Nominal (Rp)</label>
                <input
                  type="number"
                  min={1}
                  value={expAmount}
                  onChange={(e) => setExpAmount(Number(e.target.value))}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  No. Struk / Gerbang Tol
                </label>
                <input
                  type="text"
                  value={expRef}
                  onChange={(e) => setExpRef(e.target.value)}
                  placeholder="GT-CIKAMPEK / SPBU..."
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Catatan</label>
              <input
                type="text"
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
                placeholder="Detail penggunaan biaya..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExpenseModalAdv(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white"
              >
                Simpan Biaya
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Update Driver Photo Modal */}
      {photoDriverTarget && (
        <div
          onClick={() => setPhotoDriverTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveDriverPhoto}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Update Foto Pengemudi</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {photoDriverTarget.driver_code} — {photoDriverTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPhotoDriverTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ImageUploadField
              label="Foto Pengemudi"
              folder="drivers"
              value={editDriverPhotoUrl}
              onChange={setEditDriverPhotoUrl}
              hint="Ditampilkan pada Telemetry Inspector saat supir bertugas"
            />

            {photoError && (
              <p className="rounded bg-error-container px-3 py-1.5 text-xs text-error">
                {photoError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPhotoDriverTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPhoto}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingPhoto ? 'Menyimpan...' : 'Simpan Foto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Edit Driver Modal */}
      {editDriverTarget && (
        <div
          onClick={() => setEditDriverTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditDriver}
            className="max-h-[92dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Edit Master Data Supir</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editDriverTarget.driver_code} — {editDriverTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditDriverTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Kode Supir</label>
                <input
                  type="text"
                  value={edDrvCode}
                  onChange={(e) => setEdDrvCode(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Nama Lengkap</label>
                <input
                  type="text"
                  value={edDrvName}
                  onChange={(e) => setEdDrvName(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  No. HP {editDriverTarget.phone.includes('*') ? '(Kosongkan jika tidak ubah)' : ''}
                </label>
                <input
                  type="text"
                  value={edDrvPhone}
                  onChange={(e) => setEdDrvPhone(e.target.value)}
                  required={!editDriverTarget.phone.includes('*')}
                  placeholder={editDriverTarget.phone.includes('*') ? 'Kosongkan untuk mempertahankan HP saat ini' : ''}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    No. SIM {editDriverTarget.license_number.includes('*') ? '(Opsional)' : ''}
                  </label>
                  <input
                    type="text"
                    value={edDrvLicense}
                    onChange={(e) => setEdDrvLicense(e.target.value)}
                    required={!editDriverTarget.license_number.includes('*')}
                    placeholder={editDriverTarget.license_number.includes('*') ? 'Kosongkan jika tidak ubah' : ''}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                  />
                </div>
                <div className="w-28">
                  <label className="label-caps mb-1 block text-on-surface-variant">Jenis SIM</label>
                  <select
                    value={edDrvLicenseType}
                    onChange={(e) => setEdDrvLicenseType(e.target.value as 'SIM A' | 'SIM B1' | 'SIM B2')}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                  >
                    <option value="SIM A">SIM A</option>
                    <option value="SIM B1">SIM B1</option>
                    <option value="SIM B2">SIM B2</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Jenis Supir</label>
                <select
                  value={edDrvType}
                  onChange={(e) => setEdDrvType(e.target.value as 'permanent' | 'freelance')}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="permanent">Supir Tetap (Permanent)</option>
                  <option value="freelance">Freelance (Per Trip)</option>
                </select>
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Siklus Upah</label>
                <select
                  value={edDrvCycle}
                  onChange={(e) => setEdDrvCycle(e.target.value as 'monthly' | 'weekly' | 'per_trip')}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="monthly">Gaji Bulanan</option>
                  <option value="weekly">Gaji Mingguan</option>
                  <option value="per_trip">Bayar Per Trip</option>
                </select>
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Status Tugas</label>
                <select
                  value={edDrvStatus}
                  onChange={(e) => setEdDrvStatus(e.target.value as Driver['status'])}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="available">Available</option>
                  <option value="on_duty">On Duty</option>
                  <option value="on_leave">On Leave (Cuti/Izin)</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  {edDrvType === 'permanent' ? 'Gaji Pokok (Rp)' : 'Tarif Harian/Trip (Rp)'}
                </label>
                {edDrvType === 'permanent' ? (
                  <input
                    type="number"
                    min={0}
                    value={edDrvSalary}
                    onChange={(e) => setEdDrvSalary(Number(e.target.value))}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                  />
                ) : (
                  <input
                    type="number"
                    min={0}
                    value={edDrvTripDaily}
                    onChange={(e) => setEdDrvTripDaily(Number(e.target.value))}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                  />
                )}
              </div>

              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Rate Lembur / Jam (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={edDrvOvertime}
                  onChange={(e) => setEdDrvOvertime(Number(e.target.value))}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Rekening Bank (Opsional)
                </label>
                <input
                  type="text"
                  value={edDrvBank}
                  onChange={(e) => setEdDrvBank(e.target.value)}
                  placeholder="Contoh: BCA 1234567890"
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>

              <div className="sm:col-span-2">
                <ImageUploadField
                  label="Foto Profil Pengemudi"
                  folder="drivers"
                  value={edDrvPhoto}
                  onChange={setEdDrvPhoto}
                  hint="Opsional — drag & drop atau pilih dari kamera/galeri"
                />
              </div>
            </div>

            {edDrvError && <p className="text-xs font-medium text-error">{edDrvError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditDriverTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingDriver}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingDriver ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive / Deactivate Driver Confirmation Modal */}
      {archiveDriverTarget && (
        <div
          onClick={() => setArchiveDriverTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleArchiveDriver}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-error">Nonaktifkan &amp; Arsipkan Supir</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {archiveDriverTarget.driver_code} — {archiveDriverTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setArchiveDriverTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-on-surface-variant">
              Supir akan ditandai nonaktif dan disembunyikan dari penugasan kontrak baru, sementara
              seluruh riwayat trip dan payroll historis tetap tersimpan.
            </p>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Alasan Penonaktifan (Opsional)
              </label>
              <input
                type="text"
                value={archiveDriverReason}
                onChange={(e) => setArchiveDriverReason(e.target.value)}
                placeholder="Contoh: Kontrak berakhir / resign..."
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            {archiveDriverError && (
              <p className="text-xs font-medium text-error">{archiveDriverError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveDriverTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={archivingDriver}
                className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {archivingDriver ? 'Memproses...' : 'Nonaktifkan Supir'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Wallet / e-Toll / MyPertamina Modal */}
      {editWalletTarget && (
        <div
          onClick={() => setEditWalletTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditWallet}
            className="w-full max-w-lg space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">
                  Edit Dompet / Kartu Operasional
                </p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editWalletTarget.wallet_code} — {editWalletTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditWalletTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Kode Dompet</label>
                <input
                  type="text"
                  value={edWCode}
                  onChange={(e) => setEdWCode(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Jenis</label>
                <select
                  value={edWType}
                  onChange={(e) =>
                    setEdWType(e.target.value as 'cash_box' | 'e_toll_card' | 'mypertamina')
                  }
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="e_toll_card">Kartu e-Toll</option>
                  <option value="mypertamina">Saldo MyPertamina</option>
                  <option value="cash_box">Kas Operasional Tunai</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Nama Kartu / Akun
                </label>
                <input
                  type="text"
                  value={edWName}
                  onChange={(e) => setEdWName(e.target.value)}
                  required
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  No. Kartu / ID Akun
                </label>
                <input
                  type="text"
                  value={edWCard}
                  onChange={(e) => setEdWCard(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">
                  Unit Terikat (Opsional)
                </label>
                <select
                  value={edWVehicleId}
                  onChange={(e) => setEdWVehicleId(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="">Umum (Korporat)</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate_number} — {v.brand}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-on-surface sm:col-span-2">
                <input
                  type="checkbox"
                  checked={edWActive}
                  onChange={(e) => setEdWActive(e.target.checked)}
                />
                Dompet / Kartu Aktif (Nonaktifkan jika kartu hilang/rusak)
              </label>
            </div>

            {edWError && <p className="text-xs font-medium text-error">{edWError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditWalletTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingWallet}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingWallet ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ArchivedRestoreModal
        open={archivedDrivers.open}
        title="Data Supir Terarsip"
        emptyText="Belum ada supir yang diarsipkan."
        items={archivedDrivers.items}
        loading={archivedDrivers.loading}
        restoringId={archivedDrivers.restoringId}
        error={archivedDrivers.error}
        onClose={archivedDrivers.closeModal}
        onRestore={archivedDrivers.handleRestore}
      />
    </div>
  );
}
