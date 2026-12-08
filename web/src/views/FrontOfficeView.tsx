import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarClock, Car, CheckCircle2, Printer, ReceiptText, UserCheck } from 'lucide-react';
import {
  api,
  fetchRentalAvailability,
  type AvailabilityDriver,
  type AvailabilityVehicle,
  type BillingCycle,
  type CompanySetting,
  type Driver,
  type DriverMode,
  type DurationUnit,
  type Garage,
  type MonthlyBillingTiming,
  type OperationalWallet,
  type PrinterFormat,
  type ReceiptPayload,
  type Rental,
  type RentalAvailabilityResponse,
  type RentalLineItem,
  type RentalQuote,
  type ServicePackage,
  type Vehicle,
} from '../lib/api';
import { ActivateBookingModal } from '../components/ActivateBookingModal';
import { PrintableReceiptModal } from '../components/PrintableReceipt';
import { IdDateTimeInput } from '../components/DateInput';
import { StatusChip } from '../components/StatusChip';
import { formatAuditDateTime } from '../lib/formatDate';

interface FrontOfficeViewProps {
  vehicles: Vehicle[];
  rentals: Rental[];
  onRefresh: () => void;
}

const PACKAGE_OPTIONS: Array<{ value: ServicePackage; label: string; hint: string }> = [
  { value: 'standard', label: 'Reguler', hint: 'Lepas kunci / dengan sopir standar' },
  { value: 'all_in', label: 'All-In Full Service', hint: 'Unit + Sopir + BBM, Tol, Parkir & Akomodasi' },
  { value: 'tour', label: 'Wisata / City Tour', hint: 'Perjalanan liburan keluarga / rombongan' },
  { value: 'shuttle_project', label: 'Shuttle & Proyek', hint: 'Antar-jemput bandara, karyawan, atau proyek' },
  { value: 'carsharing', label: 'Carsharing Hub', hint: 'Ambil & kembalikan mandiri di titik hub/garasi' },
];

const DURATION_OPTIONS: Array<{ value: DurationUnit; label: string }> = [
  { value: 'hourly', label: 'Per Jam' },
  { value: 'half_day', label: 'Half-Day (12 Jam)' },
  { value: 'daily', label: 'Harian (24 Jam)' },
  { value: 'weekly', label: 'Mingguan (7 Hari)' },
  { value: 'monthly', label: 'Bulanan (30 Hari)' },
  { value: 'yearly', label: 'Tahunan (Kontrak)' },
];

export function FrontOfficeView({ vehicles, rentals, onRefresh }: FrontOfficeViewProps) {
  const availableVehicles = vehicles.filter((v) => v.status === 'available');

  const [garages, setGarages] = useState<Garage[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [wallets, setWallets] = useState<OperationalWallet[]>([]);
  const [company, setCompany] = useState<CompanySetting | null>(null);

  const [issueAdvanceNow, setIssueAdvanceNow] = useState(false);
  const [advCashWalletId, setAdvCashWalletId] = useState<number>(0);
  const [advEtollWalletId, setAdvEtollWalletId] = useState<number>(0);
  const [advFuelWalletId, setAdvFuelWalletId] = useState<number>(0);
  const [advDistanceKm, setAdvDistanceKm] = useState<number>(150);
  const [advCashAmount, setAdvCashAmount] = useState<number>(400000);
  const [advEtollAlloc, setAdvEtollAlloc] = useState<number>(150000);
  const [advFuelAlloc, setAdvFuelAlloc] = useState<number>(300000);
  const [checkoutBanner, setCheckoutBanner] = useState('');

  const [vehicleId, setVehicleId] = useState<number>(availableVehicles[0]?.id ?? 0);
  const [pickupGarageId, setPickupGarageId] = useState<number>(0);
  const [returnGarageId, setReturnGarageId] = useState<number>(0);
  const [servicePackage, setServicePackage] = useState<ServicePackage>('standard');
  const [driverMode, setDriverMode] = useState<DriverMode>('self_drive');
  const [driverId, setDriverId] = useState<number>(0);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('daily');
  const [durationValue, setDurationValue] = useState<number>(2);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('prepaid');
  const [autoMonthlyBilling, setAutoMonthlyBilling] = useState<boolean>(true);
  const [monthlyBillingTiming, setMonthlyBillingTiming] =
    useState<MonthlyBillingTiming>('advance');
  const [corporateReference, setCorporateReference] = useState('');
  const [routeNotes, setRouteNotes] = useState('');
  const [extraFee, setExtraFee] = useState<number>(0);
  const [discountAmount, setDiscountAmount] = useState<number>(0);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [ktpNumber, setKtpNumber] = useState('');
  const [simNumber, setSimNumber] = useState('');
  const [depositAmount, setDepositAmount] = useState(500000);
  const [bookingMode, setBookingMode] = useState<'immediate' | 'reserved'>('immediate');
  const [scheduledStart, setScheduledStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    d.setHours(9, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
  });
  const [depositPaymentMethod, setDepositPaymentMethod] = useState<'transfer' | 'qris' | 'cash' | 'edc'>('transfer');
  const [depositReference, setDepositReference] = useState('');
  const [availability, setAvailability] = useState<RentalAvailabilityResponse | null>(null);
  const [checkingSlot, setCheckingSlot] = useState(false);
  const [activateTarget, setActivateTarget] = useState<Rental | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [printerFormat, setPrinterFormat] = useState<PrinterFormat>(
    () => (localStorage.getItem('fleet_printer_format') as PrinterFormat) || 'thermal_80'
  );
  const [activeReceipt, setActiveReceipt] = useState<ReceiptPayload | null>(null);

  const loadMasterOptions = useCallback(async () => {
    const [settingsRes, driversRes, walletsRes] = await Promise.all([
      api.get('/settings'),
      api.get('/drivers?status=available'),
      api.get('/wallets'),
    ]);

    const gList: Garage[] = settingsRes.data.garages ?? [];
    setGarages(gList);
    if (gList.length > 0) {
      const primary = gList.find((g) => g.is_primary) ?? gList[0];
      setPickupGarageId((prev) => (prev === 0 ? primary.id : prev));
      setReturnGarageId((prev) => (prev === 0 ? primary.id : prev));
    }
    if (settingsRes.data.company) {
      setCompany(settingsRes.data.company);
      setDepositAmount(Number(settingsRes.data.company.default_deposit_amount ?? 500000));
    }

    const availDrivers: Driver[] = driversRes.data.data ?? [];
    setDrivers(availDrivers);
    if (availDrivers.length > 0) {
      setDriverId((prev) => (availDrivers.some((d) => d.id === prev) ? prev : availDrivers[0].id));
    }

    const wList: OperationalWallet[] = walletsRes.data.data ?? [];
    setWallets(wList);
    const cashW = wList.find((w) => w.type === 'cash_box');
    const etollW = wList.find((w) => w.type === 'e_toll_card');
    const fuelW = wList.find((w) => w.type === 'mypertamina');
    if (cashW) setAdvCashWalletId((prev) => (prev === 0 ? cashW.id : prev));
    if (etollW) setAdvEtollWalletId((prev) => (prev === 0 ? etollW.id : prev));
    if (fuelW) setAdvFuelWalletId((prev) => (prev === 0 ? fuelW.id : prev));
  }, []);

  useEffect(() => {
    void loadMasterOptions();
  }, [loadMasterOptions]);

  useEffect(() => {
    localStorage.setItem('fleet_printer_format', printerFormat);
  }, [printerFormat]);

  useEffect(() => {
    if (bookingMode !== 'reserved' || !scheduledStart) {
      setAvailability(null);
      return;
    }
    const parsed = new Date(scheduledStart);
    if (Number.isNaN(parsed.getTime())) return;

    let cancelled = false;
    setCheckingSlot(true);
    fetchRentalAvailability({
      start_date: parsed.toISOString(),
      duration_unit: durationUnit,
      duration_value: Math.max(1, durationValue),
    })
      .then((res) => {
        if (!cancelled) {
          setAvailability(res.data);
          const availUnits = res.data.vehicles.filter((v) => v.available_for_slot);
          if (availUnits.length > 0 && !availUnits.some((v) => v.id === vehicleId)) {
            setVehicleId(availUnits[0].id);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setAvailability(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingSlot(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingMode, scheduledStart, durationUnit, durationValue]);

  const slotVehicleOptions: Array<Vehicle | AvailabilityVehicle> =
    bookingMode === 'reserved' && availability ? availability.vehicles : availableVehicles;

  const selectedVehicle =
    slotVehicleOptions.find((v) => v.id === vehicleId) ??
    slotVehicleOptions.find((v) => ('available_for_slot' in v ? v.available_for_slot : true)) ??
    slotVehicleOptions[0] ??
    null;

  const slotDriverOptions: Array<Driver | AvailabilityDriver> =
    bookingMode === 'reserved' && availability ? availability.drivers : drivers;

  const handleSelectPackage = (pkg: ServicePackage) => {
    setServicePackage(pkg);
    if (pkg === 'all_in') {
      setDriverMode('with_driver');
    } else if (pkg === 'carsharing') {
      setDriverMode('self_drive');
      setDurationUnit('hourly');
      setDurationValue(4);
    } else if (pkg === 'shuttle_project') {
      setDriverMode('with_driver');
    }
  };

  const quote: RentalQuote | null = useMemo(() => {
    if (!selectedVehicle) return null;

    const plan = selectedVehicle.rate_plan;
    const qty = Math.max(1, Number.isFinite(durationValue) ? durationValue : 1);
    const effectiveDriverMode: DriverMode =
      servicePackage === 'all_in'
        ? 'with_driver'
        : servicePackage === 'carsharing'
          ? 'self_drive'
          : driverMode;

    const roundThousand = (val: number) => Math.round(val / 1000) * 1000;
    const dailyRate = Number(plan?.daily_rate || selectedVehicle.daily_rate || 500000);
    const hourlyRate = Number(
      plan && Number(plan.hourly_rate) > 0 ? plan.hourly_rate : roundThousand(dailyRate / 10)
    );
    const halfDayRate = Number(
      plan && Number(plan.half_day_rate) > 0 ? plan.half_day_rate : roundThousand(dailyRate * 0.65)
    );
    const weeklyRate = Number(
      plan && Number(plan.weekly_rate) > 0 ? plan.weekly_rate : roundThousand(dailyRate * 6)
    );
    const monthlyRate = Number(
      plan && Number(plan.monthly_rate) > 0 ? plan.monthly_rate : roundThousand(dailyRate * 22)
    );
    const yearlyRate = Number(
      plan && Number(plan.yearly_rate) > 0 ? plan.yearly_rate : roundThousand(dailyRate * 220)
    );
    const driverDailySurcharge = Number(plan?.driver_daily_surcharge ?? 150000);
    const allInDailySurcharge = Number(plan?.all_in_daily_surcharge ?? 250000);

    let unitPrice = dailyRate;
    let unitLabel = 'hari';
    let equivalentDays = qty;
    switch (durationUnit) {
      case 'hourly':
        unitPrice = hourlyRate;
        unitLabel = 'jam';
        equivalentDays = Math.max(0.5, Math.ceil(qty / 12) * 0.5);
        break;
      case 'half_day':
        unitPrice = halfDayRate;
        unitLabel = 'half-day (12j)';
        equivalentDays = qty * 0.5;
        break;
      case 'weekly':
        unitPrice = weeklyRate;
        unitLabel = 'minggu';
        equivalentDays = qty * 7;
        break;
      case 'monthly':
        unitPrice = monthlyRate;
        unitLabel = 'bulan';
        equivalentDays = qty * 30;
        break;
      case 'yearly':
        unitPrice = yearlyRate;
        unitLabel = 'tahun';
        equivalentDays = qty * 365;
        break;
    }

    const packageLabelMap: Record<ServicePackage, string> = {
      all_in: 'All-In Full Service',
      tour: 'Wisata / City Tour',
      shuttle_project: 'Shuttle & Proyek Khusus',
      carsharing: 'Carsharing Hub Mandiri',
      standard: 'Sewa Unit Reguler',
    };
    const packageLabel = packageLabelMap[servicePackage];

    const baseSubtotal = Math.round(unitPrice * qty * 100) / 100;
    const lineItems: RentalLineItem[] = [
      {
        item_type: 'base_rental',
        description: `${packageLabel} — ${selectedVehicle.plate_number} (${qty} ${unitLabel})`,
        qty,
        unit: unitLabel,
        unit_price: unitPrice,
        subtotal: baseSubtotal,
      },
    ];

    if (effectiveDriverMode === 'with_driver' && driverDailySurcharge > 0) {
      const driverSubtotal = Math.round(driverDailySurcharge * equivalentDays * 100) / 100;
      lineItems.push({
        item_type: 'driver_fee',
        description: `Jasa Pengemudi (${equivalentDays} hari ekv.)`,
        qty: equivalentDays,
        unit: 'hari',
        unit_price: driverDailySurcharge,
        subtotal: driverSubtotal,
      });
    }

    if (servicePackage === 'all_in' && allInDailySurcharge > 0) {
      const allInSubtotal = Math.round(allInDailySurcharge * equivalentDays * 100) / 100;
      lineItems.push({
        item_type: 'all_in_package',
        description: `Paket All-In (BBM, Tol, Parkir & Akomodasi Sopir - ${equivalentDays} hari)`,
        qty: equivalentDays,
        unit: 'hari',
        unit_price: allInDailySurcharge,
        subtotal: allInSubtotal,
      });
    }

    const cleanExtra = Math.max(0, Number.isFinite(extraFee) ? extraFee : 0);
    if (cleanExtra > 0) {
      const addonType =
        servicePackage === 'tour'
          ? 'tour_addon'
          : servicePackage === 'shuttle_project'
            ? 'shuttle_project_addon'
            : 'addon';
      const addonDesc =
        servicePackage === 'tour'
          ? 'Biaya Tambahan Rute / Paket Wisata'
          : servicePackage === 'shuttle_project'
            ? 'Biaya Mobilisasi Shuttle / Proyek'
            : 'Biaya Tambahan Layanan';
      lineItems.push({
        item_type: addonType,
        description: addonDesc,
        qty: 1,
        unit: 'paket',
        unit_price: Math.round(cleanExtra * 100) / 100,
        subtotal: Math.round(cleanExtra * 100) / 100,
      });
    }

    const grossSubtotal = lineItems.reduce((sum, item) => sum + Number(item.subtotal), 0);
    const cleanDiscount = Math.max(0, Number.isFinite(discountAmount) ? discountAmount : 0);
    const appliedDiscount = Math.max(0, Math.min(grossSubtotal, cleanDiscount));
    if (appliedDiscount > 0) {
      lineItems.push({
        item_type: 'discount',
        description: 'Diskon Kontrak / Korporat',
        qty: 1,
        unit: 'paket',
        unit_price: -appliedDiscount,
        subtotal: -appliedDiscount,
      });
    }

    const totalAmount = Math.max(0, Math.round((grossSubtotal - appliedDiscount) * 100) / 100);
    const baseStart =
      bookingMode === 'reserved' && scheduledStart && !Number.isNaN(new Date(scheduledStart).getTime())
        ? new Date(scheduledStart)
        : new Date();
    const end = new Date(baseStart.getTime());
    switch (durationUnit) {
      case 'hourly':
        end.setHours(end.getHours() + qty);
        break;
      case 'half_day':
        end.setHours(end.getHours() + qty * 12);
        break;
      case 'weekly':
        end.setDate(end.getDate() + qty * 7);
        break;
      case 'monthly':
        end.setMonth(end.getMonth() + qty);
        break;
      case 'yearly':
        end.setFullYear(end.getFullYear() + qty);
        break;
      default:
        end.setDate(end.getDate() + qty);
        break;
    }

    return {
      driver_mode: effectiveDriverMode,
      service_package: servicePackage,
      duration_unit: durationUnit,
      duration_value: qty,
      equivalent_days: equivalentDays,
      computed_end_date: end.toISOString(),
      subtotal: Math.round(grossSubtotal * 100) / 100,
      total_amount: totalAmount,
      line_items: lineItems,
    };
  }, [
    selectedVehicle,
    durationUnit,
    durationValue,
    driverMode,
    servicePackage,
    extraFee,
    discountAmount,
    bookingMode,
    scheduledStart,
  ]);

  const triggerPrintReceipt = async (rentalId: number, fmt: PrinterFormat = printerFormat) => {
    setError('');
    try {
      const res = await api.post(`/rentals/${rentalId}/print-receipt`, {
        printer_format: fmt,
      });
      setActiveReceipt(res.data.receipt);
      onRefresh();
      void loadMasterOptions();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mencetak struk kontrak.'
      );
    }
  };

  const handleCheckoutAndPrint = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    setSubmitting(true);
    setError('');
    const start =
      bookingMode === 'reserved' && scheduledStart ? new Date(scheduledStart) : new Date();

    try {
      const effectiveDeposit =
        bookingMode === 'reserved' || billingCycle === 'prepaid' || billingCycle === 'postpaid'
          ? Math.max(0, depositAmount)
          : 0;
      const supportsRecurring =
        billingCycle === 'monthly_invoice' &&
        (durationUnit === 'yearly' || (durationUnit === 'monthly' && durationValue > 1));

      const createRes = await api.post('/rentals', {
        vehicle_id: selectedVehicle.id,
        pickup_garage_id: pickupGarageId || null,
        return_garage_id: returnGarageId || pickupGarageId || null,
        driver_id: driverMode === 'with_driver' && driverId ? driverId : null,
        customer_name: customerName,
        customer_phone: customerPhone,
        identity_card_number: ktpNumber,
        driver_license_number: simNumber || null,
        start_date: start.toISOString(),
        duration_unit: durationUnit,
        duration_value: Math.max(1, durationValue),
        driver_mode: driverMode,
        service_package: servicePackage,
        billing_cycle: billingCycle,
        auto_monthly_billing: supportsRecurring ? autoMonthlyBilling : false,
        monthly_billing_timing: supportsRecurring ? monthlyBillingTiming : undefined,
        booking_mode: bookingMode,
        corporate_reference: corporateReference || null,
        route_notes: routeNotes || null,
        extra_fee: Math.max(0, extraFee),
        discount_amount: Math.max(0, discountAmount),
        deposit_amount: effectiveDeposit,
        deposit_payment_method: effectiveDeposit > 0 ? depositPaymentMethod : undefined,
        deposit_reference: effectiveDeposit > 0 && depositReference ? depositReference : undefined,
        use_rate_plan: true,
        idempotency_key: crypto.randomUUID(),
      });

      const createdRental: Rental = createRes.data.data;
      const newRentalId = createdRental.id;
      let issuedCode = '';
      if (bookingMode === 'immediate' && issueAdvanceNow && driverMode === 'with_driver' && driverId > 0) {
        const advRes = await api.post('/trip-advances', {
          rental_id: newRentalId,
          driver_id: driverId,
          cash_wallet_id: advCashWalletId || null,
          etoll_wallet_id: advEtollWalletId || null,
          fuel_wallet_id: advFuelWalletId || null,
          estimated_distance_km: advDistanceKm,
          route_summary: routeNotes || null,
          cash_advance_amount: advCashAmount,
          etoll_allocated_amount: advEtollAlloc,
          fuel_allocated_amount: advFuelAlloc,
          idempotency_key: crypto.randomUUID(),
        });
        issuedCode = advRes.data.data.advance_code ?? '';
      }

      setCustomerName('');
      setCustomerPhone('');
      setKtpNumber('');
      setSimNumber('');
      setCorporateReference('');
      setRouteNotes('');
      setDepositReference('');
      setExtraFee(0);
      setDiscountAmount(0);
      setIssueAdvanceNow(false);
      setCheckoutBanner(
        createdRental.status === 'reserved'
          ? `Booking terjadwal ${createdRental.rental_code} tersimpan (Escrow Deposit Rp ${Number(createdRental.deposit_amount ?? 0).toLocaleString('id-ID')}). Invoice menunggu Check-In hari-H.`
          : issuedCode
            ? `Kontrak & Uang Jalan ${issuedCode} berhasil dibuat.`
            : 'Kontrak sewa berhasil disimpan.'
      );
      await triggerPrintReceipt(newRentalId);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memproses transaksi front office.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const calculatedRentalTotal = quote?.total_amount ?? 0;

  return (
    <div className="p-3 sm:p-5 lg:p-6">
      <div className="no-print space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="label-caps text-on-surface-variant">
              Multi-Service POS Checkout &amp; Receipt ({company?.company_name ?? 'AutoFleet.IQ'})
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              Front Office — Transaksi Multi-Layanan &amp; Cetak Struk
            </h1>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-surface-container bg-surface-container-lowest px-3 py-1.5">
            <Printer className="h-4 w-4 text-secondary" />
            <span className="label-caps text-on-surface-variant">Profil Printer:</span>
            <select
              value={printerFormat}
              onChange={(e) => setPrinterFormat(e.target.value as PrinterFormat)}
              className="rounded bg-surface-container-low px-2 py-1 text-xs font-semibold text-on-surface focus:outline-none"
            >
              <option value="thermal_58">Thermal 58mm</option>
              <option value="thermal_80">Thermal 80mm</option>
              <option value="dot_matrix">Dot Matrix (Continuous)</option>
              <option value="inkjet_a4">Inkjet / Laser (A4/A5)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Multi-Service POS Checkout Form */}
          <form
            onSubmit={handleCheckoutAndPrint}
            className="space-y-4 rounded-lg border border-surface-container bg-surface-container-lowest p-5 lg:col-span-5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-surface-container pb-2.5">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-secondary" />
                <h2 className="text-sm font-bold text-on-surface">
                  Input Kontrak Multi-Layanan
                </h2>
              </div>
              <div className="inline-flex rounded border border-outline-variant bg-surface-container-low p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setBookingMode('immediate')}
                  className={`rounded px-2.5 py-1 transition-colors ${
                    bookingMode === 'immediate'
                      ? 'bg-primary-slate text-white'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Walk-In Sekarang
                </button>
                <button
                  type="button"
                  onClick={() => setBookingMode('reserved')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 transition-colors ${
                    bookingMode === 'reserved'
                      ? 'bg-secondary text-white'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <CalendarClock className="h-3 w-3" /> Booking Terjadwal
                </button>
              </div>
            </div>

            {bookingMode === 'reserved' && (
              <div className="space-y-2 rounded border border-secondary/30 bg-secondary/5 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="label-caps mb-1 block text-secondary">
                      Jadwal Mulai Sewa (H+1 / H+3)
                    </label>
                    <IdDateTimeInput
                      value={scheduledStart}
                      onChange={setScheduledStart}
                      required
                      wrapperClassName="w-full"
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-lowest px-2.5 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                  <div className="flex flex-col justify-end text-[11px] text-on-surface-variant">
                    {checkingSlot ? (
                      <span className="font-medium text-secondary">Mengecek slot armada &amp; supir...</span>
                    ) : availability ? (
                      <div className="rounded border border-surface-container bg-surface-container-lowest px-2.5 py-1.5">
                        <div className="font-semibold text-on-surface">
                          Slot Tersedia:{' '}
                          <span className="text-[#009668]">
                            {availability.vehicles.filter((v) => v.available_for_slot).length} unit
                          </span>{' '}
                          •{' '}
                          <span className="text-[#009668]">
                            {availability.drivers.filter((d) => d.available_for_slot).length} supir
                          </span>
                        </div>
                        <div className="text-[10px]">
                          Buffer garasi: {availability.slot.min_turnaround_hours} jam antar kontrak
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {slotVehicleOptions.length === 0 ? (
              <p className="rounded bg-error-container p-3 text-xs font-medium text-on-error-container">
                Tidak ada unit armada yang tersedia untuk slot ini. Coba mode Booking Terjadwal atau ubah tanggal.
              </p>
            ) : (
              <>
                <div>
                  <label className="label-caps mb-1 block text-on-surface-variant">
                    {bookingMode === 'reserved'
                      ? '1. Pilih Unit Armada (Slot Terjadwal)'
                      : '1. Pilih Unit Armada (Available)'}
                  </label>
                  <select
                    value={selectedVehicle?.id ?? ''}
                    onChange={(e) => setVehicleId(Number(e.target.value))}
                    className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                  >
                    {slotVehicleOptions.map((v) => {
                      const slotOk = 'available_for_slot' in v ? v.available_for_slot : true;
                      const conflict = 'conflict' in v ? v.conflict : null;
                      return (
                        <option key={v.id} value={v.id} disabled={!slotOk}>
                          {v.plate_number} — {v.brand} {v.model} (Rp{' '}
                          {Number(v.daily_rate ?? 0).toLocaleString('id-ID')}/hari)
                          {!slotOk && conflict ? ` [BENTROK ${conflict.rental_code}]` : ''}
                          {slotOk && v.status === 'rented' && bookingMode === 'reserved'
                            ? ' [Sedang Keluar Hari Ini • Bebas di Slot Ini]'
                            : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Paket Layanan Selector */}
                <div>
                  <label className="label-caps mb-1.5 block text-on-surface-variant">
                    2. Paket Layanan &amp; Mode Pengemudi
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {PACKAGE_OPTIONS.map((pkg) => (
                      <button
                        key={pkg.value}
                        type="button"
                        title={pkg.hint}
                        onClick={() => handleSelectPackage(pkg.value)}
                        className={`rounded border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                          servicePackage === pkg.value
                            ? 'border-secondary bg-secondary/10 text-secondary'
                            : 'border-outline-variant/60 bg-surface-container-low text-on-surface hover:bg-surface-container'
                        }`}
                      >
                        {pkg.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={servicePackage === 'all_in'}
                      onClick={() => setDriverMode('self_drive')}
                      className={`flex items-center justify-center gap-1.5 rounded border py-1.5 text-xs font-semibold ${
                        driverMode === 'self_drive'
                          ? 'border-primary-slate bg-primary-slate text-white'
                          : 'border-outline-variant bg-surface-container-low text-on-surface disabled:opacity-40'
                      }`}
                    >
                      <Car className="h-3.5 w-3.5" /> Lepas Kunci
                    </button>
                    <button
                      type="button"
                      disabled={servicePackage === 'carsharing'}
                      onClick={() => setDriverMode('with_driver')}
                      className={`flex items-center justify-center gap-1.5 rounded border py-1.5 text-xs font-semibold ${
                        driverMode === 'with_driver'
                          ? 'border-primary-slate bg-primary-slate text-white'
                          : 'border-outline-variant bg-surface-container-low text-on-surface disabled:opacity-40'
                      }`}
                    >
                      <UserCheck className="h-3.5 w-3.5" /> Dengan Sopir
                    </button>
                  </div>
                </div>

                {driverMode === 'with_driver' && (
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Pilih Sopir (Prioritas Supir Tetap)
                    </label>
                    <select
                      value={driverId}
                      onChange={(e) => setDriverId(Number(e.target.value))}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                    >
                      <option value={0}>-- Tugaskan Nanti (TBA Saat Check-In) --</option>
                      {slotDriverOptions.map((d) => {
                        const driverOk = 'available_for_slot' in d ? d.available_for_slot : true;
                        const conflict = 'conflict' in d ? d.conflict : null;
                        return (
                          <option key={d.id} value={d.id} disabled={!driverOk}>
                            [{d.employment_type === 'permanent' ? 'TETAP' : 'FREELANCE'}] {d.driver_code} —{' '}
                            {d.name} ({d.license_type})
                            {!driverOk && conflict ? ` [BENTROK ${conflict.rental_code}]` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {/* Durasi & Garasi */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Satuan Durasi
                    </label>
                    <select
                      value={durationUnit}
                      onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                    >
                      {DURATION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Jumlah Durasi
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={durationValue}
                      onChange={(e) => setDurationValue(Number(e.target.value))}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                </div>

                {garages.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label-caps mb-1 block text-on-surface-variant">
                        Garasi Ambil
                      </label>
                      <select
                        value={pickupGarageId}
                        onChange={(e) => setPickupGarageId(Number(e.target.value))}
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                      >
                        {garages.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.code} — {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label-caps mb-1 block text-on-surface-variant">
                        Garasi Kembali
                      </label>
                      <select
                        value={returnGarageId}
                        onChange={(e) => setReturnGarageId(Number(e.target.value))}
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                      >
                        {garages.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.code} — {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* Penyewa */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Nama Penyewa / Perusahaan
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                    />
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">No. HP</label>
                    <input
                      type="text"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      required
                      placeholder="0812..."
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      No. KTP / NPWP
                    </label>
                    <input
                      type="text"
                      value={ktpNumber}
                      onChange={(e) => setKtpNumber(e.target.value)}
                      required
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      No. SIM (Opsional)
                    </label>
                    <input
                      type="text"
                      value={simNumber}
                      onChange={(e) => setSimNumber(e.target.value)}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                </div>

                {/* Skema Tagihan & Addons */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Skema Tagihan
                    </label>
                    <select
                      value={billingCycle}
                      onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                    >
                      <option value="prepaid">Prepaid Lunas</option>
                      {(company?.allow_retail_postpaid ?? true) && (
                        <option value="postpaid">Postpaid (Bayar Saat Kembali)</option>
                      )}
                      <option value="monthly_invoice">Invoice Bulanan</option>
                      <option value="corporate_po">Corporate PO</option>
                    </select>
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Add-on (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={extraFee}
                      onChange={(e) => setExtraFee(Number(e.target.value))}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                  <div>
                    <label className="label-caps mb-1 block text-on-surface-variant">
                      Diskon (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(Number(e.target.value))}
                      className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                    />
                  </div>
                </div>

                {billingCycle === 'postpaid' && (
                  <div className="rounded border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    <strong>Skema Postpaid:</strong> Estimasi biaya dicatat sebagai tagihan sementara dan difinalisasi saat kendaraan kembali ke garasi (termasuk penyesuaian overtime/kerusakan).
                  </div>
                )}

                {billingCycle === 'monthly_invoice' &&
                  (durationUnit === 'yearly' ||
                    (durationUnit === 'monthly' && durationValue > 1)) && (
                    <div className="space-y-2 rounded border border-secondary/40 bg-secondary/5 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 font-semibold text-on-surface">
                          <input
                            type="checkbox"
                            checked={autoMonthlyBilling}
                            onChange={(e) => setAutoMonthlyBilling(e.target.checked)}
                          />
                          Terbitkan Invoice Otomatis Setiap Bulan
                        </label>
                        {quote && (
                          <span className="font-telemetry text-[11px] font-bold text-secondary">
                            {(() => {
                              const periods =
                                durationUnit === 'yearly'
                                  ? Math.max(1, durationValue) * 12
                                  : Math.max(1, durationValue);
                              const perMonth = Math.round(quote.total_amount / periods);
                              return `${periods} termin × Rp ${perMonth.toLocaleString('id-ID')}/bln`;
                            })()}
                          </span>
                        )}
                      </div>
                      {autoMonthlyBilling && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="label-caps mb-1 block text-[10px] text-on-surface-variant">
                              Jadwal Terbit Termin Bulanan
                            </label>
                            <select
                              value={monthlyBillingTiming}
                              onChange={(e) =>
                                setMonthlyBillingTiming(e.target.value as MonthlyBillingTiming)
                              }
                              className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
                            >
                              <option value="advance">Awal Bulan Berjalan (Advance)</option>
                              <option value="arrears">Akhir Pemakaian Bulanan (Arrears)</option>
                            </select>
                          </div>
                          <div className="flex items-center text-[11px] text-on-surface-variant">
                            {monthlyBillingTiming === 'advance'
                              ? 'Termin #1 terbit saat kontrak aktif; termin berikutnya terbit otomatis tiap bulan.'
                              : 'Termin terbit otomatis di akhir setiap periode 1 bulan pemakaian (termasuk pro-rata jika selesai dini).'}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                {(billingCycle !== 'prepaid' ||
                  servicePackage === 'tour' ||
                  servicePackage === 'shuttle_project') && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label-caps mb-1 block text-on-surface-variant">
                        Ref. PO / Proyek
                      </label>
                      <input
                        type="text"
                        value={corporateReference}
                        onChange={(e) => setCorporateReference(e.target.value)}
                        placeholder="PO-2026-..."
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                      />
                    </div>
                    <div>
                      <label className="label-caps mb-1 block text-on-surface-variant">
                        Rute / Catatan Layanan
                      </label>
                      <input
                        type="text"
                        value={routeNotes}
                        onChange={(e) => setRouteNotes(e.target.value)}
                        placeholder="Tujuan wisata / titik shuttle"
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
                      />
                    </div>
                  </div>
                )}

                {(billingCycle === 'prepaid' ||
                  billingCycle === 'postpaid' ||
                  bookingMode === 'reserved') && (
                  <div className="space-y-2 rounded border border-surface-container bg-surface-container-low/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="label-caps text-on-surface-variant">
                        {bookingMode === 'reserved'
                          ? 'Deposit Tanda Jadi / Escrow (Rp)'
                          : 'Deposit Jaminan (Rp)'}
                      </label>
                      {((bookingMode === 'reserved' && company?.require_booking_deposit) ||
                        (billingCycle === 'postpaid' && company?.postpaid_requires_deposit)) && (
                        <span className="font-telemetry text-[10px] font-semibold text-secondary">
                          Wajib Min. Rp{' '}
                          {Number(company?.default_deposit_amount ?? 500000).toLocaleString('id-ID')}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="number"
                        min={0}
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(Number(e.target.value))}
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-lowest px-2.5 font-telemetry text-xs text-on-surface"
                      />
                      <select
                        value={depositPaymentMethod}
                        onChange={(e) =>
                          setDepositPaymentMethod(e.target.value as typeof depositPaymentMethod)
                        }
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 text-xs text-on-surface"
                      >
                        <option value="transfer">Transfer Bank</option>
                        <option value="qris">QRIS</option>
                        <option value="cash">Tunai / Cash</option>
                        <option value="edc">EDC / Kartu</option>
                      </select>
                      <input
                        type="text"
                        value={depositReference}
                        onChange={(e) => setDepositReference(e.target.value)}
                        placeholder="Ref bukti bayar (opsional)"
                        className="h-9 w-full rounded border border-outline-variant bg-surface-container-lowest px-2.5 font-telemetry text-xs text-on-surface"
                      />
                    </div>
                  </div>
                )}

                {bookingMode === 'immediate' && driverMode === 'with_driver' && driverId > 0 && (
                  <div className="space-y-2 rounded border border-outline-variant/60 bg-surface-container-low p-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-on-surface">
                      <input
                        type="checkbox"
                        checked={issueAdvanceNow}
                        onChange={(e) => setIssueAdvanceNow(e.target.checked)}
                      />
                      Sekaligus Serahkan Uang Jalan / e-Toll / MyPertamina
                    </label>
                    {issueAdvanceNow && (
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        <div>
                          <span className="label-caps text-[10px] text-on-surface-variant">
                            Kas Tunai (Rp)
                          </span>
                          <select
                            value={advCashWalletId}
                            onChange={(e) => setAdvCashWalletId(Number(e.target.value))}
                            className="mt-0.5 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-1.5 text-[11px] text-on-surface"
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
                            className="mt-1 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                          />
                        </div>
                        <div>
                          <span className="label-caps text-[10px] text-on-surface-variant">
                            Estimasi Jarak (KM)
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={advDistanceKm}
                            onChange={(e) => setAdvDistanceKm(Number(e.target.value))}
                            className="mt-0.5 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                          />
                        </div>
                        <div>
                          <span className="label-caps text-[10px] text-on-surface-variant">
                            Kartu e-Toll &amp; Plafon
                          </span>
                          <select
                            value={advEtollWalletId}
                            onChange={(e) => setAdvEtollWalletId(Number(e.target.value))}
                            className="mt-0.5 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-1.5 text-[11px] text-on-surface"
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
                            className="mt-1 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                          />
                        </div>
                        <div>
                          <span className="label-caps text-[10px] text-on-surface-variant">
                            MyPertamina &amp; Plafon
                          </span>
                          <select
                            value={advFuelWalletId}
                            onChange={(e) => setAdvFuelWalletId(Number(e.target.value))}
                            className="mt-0.5 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-1.5 text-[11px] text-on-surface"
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
                            className="mt-1 h-8 w-full rounded border border-outline-variant bg-surface-container-lowest px-2 font-telemetry text-xs text-on-surface"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live Line Items Quote */}
                <div className="space-y-1.5 rounded border border-surface-container bg-surface-container-low p-3 text-xs">
                  <div className="label-caps text-on-surface-variant">Rincian Kalkulasi Tarif</div>
                  {quote?.line_items.map((item, idx) => (
                    <div
                      key={`${item.item_type}-${idx}`}
                      className="flex justify-between gap-2 text-[11px] text-on-surface"
                    >
                      <span>{item.description}</span>
                      <span className="shrink-0 font-telemetry font-semibold">
                        Rp {Number(item.subtotal).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                  {quote && (
                    <div className="text-[10px] text-on-surface-variant">
                      Estimasi kembali:{' '}
                      <span className="font-telemetry font-semibold text-on-surface">
                        {formatAuditDateTime(quote.computed_end_date)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-surface-container pt-1.5 text-xs">
                    <span className="font-semibold text-on-surface">
                      {bookingMode === 'reserved'
                        ? 'Total Kontrak (Tagihan Saat Check-In) / Deposit Escrow:'
                        : billingCycle === 'prepaid'
                          ? 'Total Sewa (+ Deposit):'
                          : 'Nilai Tagihan Invoice:'}
                    </span>
                    <span className="font-telemetry text-sm font-bold text-secondary">
                      {bookingMode === 'reserved'
                        ? `Rp ${calculatedRentalTotal.toLocaleString('id-ID')} / DP Rp ${depositAmount.toLocaleString('id-ID')}`
                        : `Rp ${(calculatedRentalTotal + (billingCycle === 'prepaid' ? depositAmount : 0)).toLocaleString('id-ID')}`}
                    </span>
                  </div>
                </div>

                {checkoutBanner && (
                  <p className="rounded bg-secondary/10 p-2 text-xs font-medium text-secondary">
                    {checkoutBanner}
                  </p>
                )}

                {error && (
                  <p className="rounded bg-error-container p-2 text-xs font-medium text-on-error-container">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded bg-primary-slate text-xs font-bold text-white hover:bg-primary-container disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  {submitting
                    ? 'Memproses...'
                    : bookingMode === 'reserved'
                      ? 'Simpan Booking Terjadwal & Cetak Bukti'
                      : 'Simpan Kontrak & Cetak Struk'}
                </button>
              </>
            )}
          </form>

          {/* Right: Recent Rentals & Reprint */}
          <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest lg:col-span-7">
            <div className="border-b border-surface-container bg-surface-container-low px-4 py-3">
              <h2 className="label-caps text-on-surface-variant">
                Riwayat Transaksi Multi-Layanan &amp; Cetak Struk ({rentals.length})
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full card-table text-left text-sm">
                <thead className="border-b border-surface-container bg-surface-container-low/50">
                  <tr>
                    <th className="label-caps whitespace-nowrap px-2.5 py-2 text-on-surface-variant">
                      Kontrak &amp; Unit
                    </th>
                    <th className="label-caps whitespace-nowrap px-2.5 py-2 text-on-surface-variant">
                      Penyewa &amp; Jadwal
                    </th>
                    <th className="label-caps whitespace-nowrap px-2.5 py-2 text-on-surface-variant">
                      Status &amp; Deposit
                    </th>
                    <th className="label-caps whitespace-nowrap px-2.5 py-2 text-right text-on-surface-variant">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {rentals.map((r) => (
                    <tr key={r.id} className="align-middle hover:bg-surface-bright">
                      <td className="px-2.5 py-2 text-xs">
                        <div className="whitespace-nowrap font-telemetry font-bold text-on-surface">
                          {r.rental_code}
                        </div>
                        <div className="whitespace-nowrap font-telemetry text-[11px] font-semibold text-secondary">
                          {r.vehicle?.plate_number ?? `#${r.vehicle_id}`}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
                          <span className="rounded bg-secondary/10 px-1.5 py-0.5 font-semibold uppercase text-secondary">
                            {r.service_package ?? 'standard'}
                          </span>
                          <span className="whitespace-nowrap text-on-surface-variant">
                            {r.duration_value ?? 1} {r.duration_unit ?? 'daily'}
                          </span>
                          {r.billing_cycle && r.billing_cycle !== 'prepaid' && (
                            <span
                              className={`rounded px-1.5 py-0.5 font-telemetry font-bold uppercase ${
                                r.billing_cycle === 'postpaid'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-primary-slate/10 text-on-surface'
                              }`}
                            >
                              {r.auto_monthly_billing
                                ? `AUTO ${r.billing_issued_periods ?? 0}/${r.billing_total_periods ?? 12}`
                                : r.billing_cycle === 'postpaid'
                                  ? 'POSTPAID'
                                  : 'TERMIN/PO'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-xs text-on-surface">
                        <div className="font-semibold">{r.customer_name}</div>
                        <div className="whitespace-nowrap font-telemetry text-[10px] text-on-surface-variant">
                          Input: {formatAuditDateTime(r.created_at ?? r.start_date)}
                        </div>
                        <div className="whitespace-nowrap font-telemetry text-[10px] text-on-surface-variant">
                          Mulai: {formatAuditDateTime(r.start_date)}
                        </div>
                        <div className="whitespace-nowrap font-telemetry text-[10px] text-on-surface-variant">
                          Akhir: {formatAuditDateTime(r.end_date)}
                        </div>
                        {r.driver && (
                          <div className="whitespace-nowrap text-[10px] text-secondary">
                            Sopir: {r.driver.name}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <StatusChip
                          variant={
                            r.status === 'active'
                              ? 'active'
                              : r.status === 'reserved'
                                ? 'warning'
                                : 'idle'
                          }
                          label={r.status.toUpperCase()}
                        />
                        {(r.deposit_amount ?? 0) > 0 && (
                          <div className="mt-1 font-telemetry text-[10px] text-on-surface-variant">
                            DP: Rp {Number(r.deposit_amount).toLocaleString('id-ID')} ({r.deposit_status ?? 'held'})
                          </div>
                        )}
                        {r.invoices && r.invoices[0] && (
                          <div className="font-telemetry text-[10px] text-on-surface-variant">
                            {r.invoices[0].invoice_number} ({r.invoices[0].status.toUpperCase()})
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          {r.status === 'reserved' && (
                            <button
                              type="button"
                              onClick={() => setActivateTarget(r)}
                              className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-1 text-[11px] font-semibold text-white hover:bg-secondary-sky"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Check-In
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => triggerPrintReceipt(r.id)}
                            className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 text-[11px] font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                          >
                            <Printer className="h-3 w-3 text-secondary" />
                            {(r.receipt_print_count ?? 0) > 0
                              ? `Reprint (#${r.receipt_print_count})`
                              : 'Cetak Struk'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <PrintableReceiptModal
        receipt={activeReceipt}
        format={printerFormat}
        onChangeFormat={setPrinterFormat}
        onClose={() => setActiveReceipt(null)}
      />

      <ActivateBookingModal
        rental={activateTarget}
        onClose={() => setActivateTarget(null)}
        onActivated={(updated) => {
          setActivateTarget(null);
          setCheckoutBanner(`Booking ${updated.rental_code} resmi diaktifkan (unit keluar).`);
          onRefresh();
          void loadMasterOptions();
        }}
      />
    </div>
  );
}
