import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';

export const api = axios.create({
  baseURL: '/api/v1',
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('fleet_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const inflightGets = new Map<string, Promise<unknown>>();
const rawGet = api.get.bind(api);

// Coalesce identical concurrent GET requests (e.g., React StrictMode double-mount in dev)
api.get = ((url: string, config?: AxiosRequestConfig) => {
  if (config?.signal || config?.responseType) {
    return rawGet(url, config);
  }
  const token = localStorage.getItem('fleet_token') ?? '';
  const key = `${token}|${url}|${JSON.stringify(config?.params ?? null)}`;
  const existing = inflightGets.get(key) as Promise<AxiosResponse> | undefined;
  if (existing) {
    return existing;
  }
  const pending = rawGet(url, config).finally(() => {
    inflightGets.delete(key);
  });
  inflightGets.set(key, pending);
  return pending;
}) as typeof api.get;

export async function uploadImageFile(
  file: File,
  folder: 'drivers' | 'inspections' | 'receipts' | 'incidents' | 'misc' = 'misc'
): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);

  const res = await api.post('/uploads/image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.url as string;
}

export type UserRole =
  | 'owner'
  | 'fleet_manager'
  | 'finance'
  | 'garage_staff'
  | 'field_officer'
  | 'front_office'
  | (string & {});

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  permissions?: string[];
}

export function hasPermission(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  permission: string
): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(permission);
  }
  return false;
}

export function hasAnyPermission(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  permissions: string[]
): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

export interface VehicleAlert {
  id: number;
  vehicle_id: number;
  type: 'tamper' | 'geofence_violation' | 'overdue';
  severity: 'warning' | 'critical';
  message: string;
  created_at: string;
  resolved_at: string | null;
  vehicle?: {
    id: number;
    plate_number: string;
    brand: string;
    model: string;
  };
}

export interface VehicleStatusLog {
  id: number;
  vehicle_id: number;
  previous_status: string | null;
  new_status: string;
  notes: string | null;
  inspection_photos?: string[] | null;
  offline_sync_id: string | null;
  created_at: string;
  creator?: { id: number; name: string } | null;
}

export interface Vehicle {
  id: number;
  plate_number: string;
  brand: string;
  model: string;
  year: number;
  transmission?: 'manual' | 'automatic';
  color?: string | null;
  chassis_number?: string | null;
  engine_number?: string | null;
  stnk_expiry_date?: string | null;
  daily_rate?: number;
  rate_plan?: VehicleRatePlan | null;
  device_imei?: string | null;
  backup_device_imei?: string | null;
  last_odometer?: number;
  status: 'available' | 'rented' | 'in_garage';
  last_latitude: number | null;
  last_longitude: number | null;
  last_speed_kmh: number;
  last_seen_at: string | null;
  engine_cut_off_active: boolean;
  engine_cut_off_mode: 'none' | 'arm_standby' | 'immediate';
  deleted_at?: string | null;
  alerts?: VehicleAlert[];
  status_logs?: VehicleStatusLog[];
  inspections?: VehicleInspection[];
  active_rental?: {
    id: number;
    rental_code: string;
    vehicle_id: number;
    driver_id: number | null;
    customer_name: string;
    with_driver: boolean;
    driver_mode?: DriverMode;
    service_package?: ServicePackage;
    status: string;
    driver?: {
      id: number;
      driver_code: string;
      name: string;
      photo_url?: string | null;
      employment_type: 'permanent' | 'freelance';
      license_type: string;
    } | null;
  } | null;
}

export interface RentalVehicleAssignment {
  id: number;
  rental_id: number;
  vehicle_id: number;
  incident_id: number | null;
  assigned_from: string;
  assigned_to: string | null;
  swap_reason: string | null;
}

export type DriverMode = 'self_drive' | 'with_driver';
export type ServicePackage = 'standard' | 'all_in' | 'tour' | 'shuttle_project' | 'carsharing';
export type DurationUnit = 'hourly' | 'half_day' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type BillingCycle = 'prepaid' | 'postpaid' | 'monthly_invoice' | 'corporate_po';
export type MonthlyBillingTiming = 'advance' | 'arrears';

export interface RentalLineItem {
  id?: number;
  rental_id?: number;
  item_type: string;
  description: string;
  qty: number;
  unit: string;
  unit_price: number;
  subtotal: number;
}

export interface RentalInvoice {
  id: number;
  invoice_number: string;
  rental_id: number;
  invoice_type?: 'standard' | 'postpaid_final' | 'recurring_monthly' | 'adjustment_charge' | string;
  period_sequence?: number | null;
  billing_period_start: string | null;
  billing_period_end: string | null;
  due_date: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  status: 'draft' | 'issued' | 'partial' | 'paid' | 'overdue' | 'void';
  paid_at: string | null;
  payment_method?: string | null;
  payment_reference?: string | null;
  is_auto_generated?: boolean;
  notes: string | null;
}

export interface RentalQuote {
  driver_mode: DriverMode;
  service_package: ServicePackage;
  duration_unit: DurationUnit;
  duration_value: number;
  equivalent_days: number;
  computed_end_date: string;
  subtotal: number;
  total_amount: number;
  billing_options?: {
    supports_auto_monthly: boolean;
    recommended_monthly_periods: number;
    monthly_installment_estimate: number;
  };
  line_items: RentalLineItem[];
}

export interface DepositMovement {
  id: number;
  rental_id: number;
  movement_type: 'received' | 'applied' | 'refunded' | 'forfeited';
  amount: number;
  payment_method: string | null;
  reference_number: string | null;
  proof_photo_url?: string | null;
  financial_transaction_id?: number | null;
  financial_transaction?: { id: number; transaction_code: string } | null;
  notes: string | null;
  created_at: string;
  creator?: { id: number; name: string } | null;
}

export interface Rental {
  id: number;
  rental_code: string;
  vehicle_id: number;
  pickup_garage_id?: number | null;
  return_garage_id?: number | null;
  driver_id?: number | null;
  pickup_garage?: Garage | null;
  return_garage?: Garage | null;
  driver?: {
    id: number;
    driver_code: string;
    name: string;
    employment_type: 'permanent' | 'freelance';
    license_type: string;
    status: string;
  } | null;
  vehicle?: Vehicle;
  customer_name: string;
  customer_phone: string;
  identity_card_number: string;
  start_date: string;
  end_date: string;
  actual_return_date: string | null;
  grace_until?: string | null;
  delay_reason?: string | null;
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  status: 'draft' | 'reserved' | 'active' | 'overdue' | 'completed' | 'cancelled';
  total_amount: number | null;
  deposit_amount: number | null;
  deposit_status: 'held' | 'partial_refund' | 'applied' | 'refunded' | 'forfeited' | null;
  deposit_applied_amount?: number | null;
  deposit_refunded_amount?: number | null;
  deposit_forfeited_amount?: number | null;
  deposit_reconciled_at?: string | null;
  deposit_reconciler?: { id: number; name: string } | null;
  deposit_movements?: DepositMovement[];
  with_driver: boolean;
  driver_mode?: DriverMode;
  service_package?: ServicePackage;
  duration_unit?: DurationUnit;
  duration_value?: number;
  billing_cycle?: BillingCycle;
  auto_monthly_billing?: boolean | null;
  monthly_billing_timing?: MonthlyBillingTiming | null;
  billing_anchor_day?: number | null;
  billing_total_periods?: number | null;
  billing_issued_periods?: number | null;
  monthly_recurring_amount?: number | null;
  next_billing_at?: string | null;
  corporate_reference?: string | null;
  route_notes?: string | null;
  line_items?: RentalLineItem[];
  invoices?: RentalInvoice[];
  receipt_print_count?: number;
  vehicle_assignments?: RentalVehicleAssignment[];
  created_at?: string;
}

export interface FinancialTransaction {
  id: number;
  transaction_code: string;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  bank_account_info: string | null;
  vehicle_id: number | null;
  rental_id: number | null;
  work_order_id?: number | null;
  payment_status: 'pending' | 'partial' | 'paid';
  approval_status: 'approved' | 'pending_approval' | 'rejected';
  is_escrow?: boolean;
  notes: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
  transaction_date: string;
  created_at?: string;
}

export interface ProfitLossReport {
  summary: {
    total_income: number;
    total_expense: number;
    net_profit: number;
    pending_receivables?: number;
    pending_payables?: number;
  };
  by_category?: Array<{
    type: 'income' | 'expense';
    category: string;
    total_amount: number;
    tx_count: number;
  }>;
  per_vehicle: Array<{
    vehicle_id: number;
    plate_number: string;
    brand: string;
    model: string;
    total_income: number;
    total_expense: number;
    net_profit: number;
  }>;
}

export interface Geofence {
  id: number;
  name: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  is_active: boolean;
}

export interface VehicleLocation {
  id: number;
  vehicle_id: number;
  device_imei: string;
  latitude: number;
  longitude: number;
  speed_kmh: number;
  heading: number | null;
  ignition: boolean;
  battery_voltage: number | null;
  power_cut: boolean;
  recorded_at: string;
}

export interface VehicleInspection {
  id: number;
  inspection_code: string;
  vehicle_id: number;
  type: 'pre_rental' | 'post_rental' | 'periodic';
  odometer: number;
  fuel_level_percent: number;
  exterior_ok: boolean;
  interior_ok: boolean;
  tires_ok: boolean;
  lights_ok: boolean;
  result: 'pass' | 'needs_repair';
  inspected_at?: string | null;
  notes: string | null;
  photos?: string[] | null;
  created_at: string;
  vehicle?: { id: number; plate_number: string; brand: string; model: string; status: string };
  inspector?: { id: number; name: string };
}

export interface MaintenanceWorkOrder {
  id: number;
  work_order_code: string;
  vehicle_id: number;
  inspection_id: number | null;
  incident_id: number | null;
  type: 'routine_service' | 'repair' | 'incident_repair' | 'towing';
  title: string;
  description: string | null;
  vendor_name: string | null;
  estimated_cost: number;
  actual_cost: number | null;
  receipt_photo: string | null;
  status: 'open' | 'in_progress' | 'completed' | 'cancelled';
  work_date?: string | null;
  started_at?: string | null;
  created_at: string;
  completed_at: string | null;
  vehicle?: { id: number; plate_number: string; brand: string; model: string };
  creator?: { id: number; name: string };
  completer?: { id: number; name: string };
}

export interface VehicleIncident {
  id: number;
  incident_code: string;
  vehicle_id: number;
  rental_id: number | null;
  type: 'breakdown' | 'accident' | 'flat_tire' | 'towing';
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'reported' | 'rescue_dispatched' | 'vehicle_swapped' | 'towed_to_garage' | 'resolved';
  latitude: number | null;
  longitude: number | null;
  description: string;
  evidence_photos?: string[] | null;
  insurance_claim_number: string | null;
  created_at: string;
  vehicle?: { id: number; plate_number: string; brand: string; model: string; status?: string };
  rental?: { id: number; rental_code: string; customer_name: string };
  assigned_officer?: { id: number; name: string; role: string } | null;
}

export interface ActivityLogEntry {
  id: number;
  log_name: string;
  description: string;
  event: string | null;
  subject_type: string | null;
  subject_id: number | null;
  properties: Record<string, unknown>;
  created_at: string;
  causer?: { id: number; name: string; email: string } | null;
}

export interface CompanySetting {
  id?: number;
  company_name: string;
  company_tagline: string | null;
  company_address: string | null;
  company_phone: string | null;
  company_email: string | null;
  company_npwp: string | null;
  receipt_footer_note: string | null;
  default_deposit_amount: number;
  min_turnaround_hours?: number;
  booking_grace_hours?: number;
  require_booking_deposit?: boolean;
  forfeit_deposit_on_cancel?: boolean;
  allow_retail_postpaid?: boolean;
  postpaid_requires_deposit?: boolean;
  default_invoice_due_days?: number;
}

export interface Garage {
  id: number;
  code: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  is_primary: boolean;
  is_active: boolean;
  deleted_at?: string | null;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: string;
  is_active?: boolean;
  created_at?: string;
  deleted_at?: string | null;
}

export interface AdminRole {
  id: number;
  name: string;
  permissions: string[];
}

export type PrinterFormat = 'thermal_58' | 'thermal_80' | 'dot_matrix' | 'inkjet_a4';

export interface ReceiptPayload {
  rental_code: string;
  status: string;
  customer_name: string;
  customer_phone_masked: string;
  identity_card_masked: string;
  start_date: string;
  end_date: string;
  total_amount: number;
  deposit_amount: number;
  deposit_status: string;
  with_driver: boolean;
  driver_mode?: DriverMode;
  service_package?: ServicePackage;
  duration_unit?: DurationUnit;
  duration_value?: number;
  billing_cycle?: BillingCycle;
  auto_monthly_billing?: boolean;
  billing_issued_periods?: number;
  billing_total_periods?: number;
  payment_summary?: {
    payment_badge: string;
    total_billed: number;
    total_paid: number;
    outstanding_balance: number;
  };
  corporate_reference?: string | null;
  route_notes?: string | null;
  driver?: {
    driver_code: string;
    name: string;
    employment_type: 'permanent' | 'freelance';
  } | null;
  line_items?: RentalLineItem[];
  invoice?: {
    invoice_number: string;
    status: string;
    due_date: string | null;
  } | null;
  vehicle: {
    plate_number: string;
    brand: string;
    model: string;
    year: number;
    transmission?: string;
  };
  pickup_garage?: {
    code: string;
    name: string;
    address: string | null;
  } | null;
  return_garage?: {
    code: string;
    name: string;
    address: string | null;
  } | null;
  company?: {
    company_name: string;
    company_tagline: string | null;
    company_address: string | null;
    company_phone: string | null;
    company_npwp: string | null;
    receipt_footer_note: string | null;
  } | null;
  printed_by: string;
  printed_at: string;
  print_count: number;
  is_reprint: boolean;
  printer_format: PrinterFormat;
}

export interface Driver {
  id: number;
  driver_code: string;
  name: string;
  photo_url?: string | null;
  phone: string;
  license_number: string;
  license_type: 'SIM A' | 'SIM B1' | 'SIM B2';
  employment_type: 'permanent' | 'freelance';
  pay_cycle: 'monthly' | 'weekly' | 'per_trip';
  base_salary: number | null;
  trip_rate_daily: number;
  trip_rate_hourly: number;
  overtime_rate_per_hour: number;
  bank_account_info: string | null;
  status: 'available' | 'on_duty' | 'on_leave' | 'inactive';
  deleted_at?: string | null;
}

export interface VehicleRatePlan {
  id?: number;
  vehicle_id: number;
  hourly_rate: number;
  half_day_rate: number;
  daily_rate: number;
  weekly_rate: number;
  monthly_rate: number;
  yearly_rate: number;
  overtime_rate_per_hour: number;
  driver_daily_surcharge: number;
  all_in_daily_surcharge: number;
  min_duration_hours: number;
}

export interface VehicleWithRatePlan extends Vehicle {
  rate_plan?: VehicleRatePlan | null;
}

export interface OperationalWallet {
  id: number;
  wallet_code: string;
  type: 'cash_box' | 'e_toll_card' | 'mypertamina';
  name: string;
  card_or_account_number: string | null;
  vehicle_id: number | null;
  current_balance: number;
  is_active: boolean;
  vehicle?: { id: number; plate_number: string; brand: string; model: string } | null;
}

export interface DriverTripExpense {
  id: number;
  trip_advance_id: number;
  rental_id: number;
  driver_id: number;
  category: 'toll' | 'parking' | 'fuel' | 'driver_meal' | 'lodging' | 'other';
  payment_instrument: 'cash_advance' | 'e_toll' | 'mypertamina' | 'driver_personal';
  wallet_id: number | null;
  amount: number;
  receipt_reference: string | null;
  notes: string | null;
  incurred_at: string;
  wallet?: { id: number; wallet_code: string; name: string; type: string } | null;
}

export interface DriverTripAdvance {
  id: number;
  advance_code: string;
  rental_id: number;
  driver_id: number;
  cash_wallet_id: number | null;
  etoll_wallet_id: number | null;
  fuel_wallet_id: number | null;
  estimated_distance_km: number;
  route_summary: string | null;
  cash_advance_amount: number;
  etoll_allocated_amount: number;
  fuel_allocated_amount: number;
  total_cash_spent: number;
  total_etoll_spent: number;
  total_fuel_spent: number;
  cash_returned_amount: number;
  cash_reimbursed_amount: number;
  status: 'issued' | 'in_progress' | 'settled';
  settled_at: string | null;
  notes: string | null;
  rental?: {
    id: number;
    rental_code: string;
    vehicle_id: number;
    customer_name: string;
    status: string;
    vehicle?: { id: number; plate_number: string; brand: string; model: string };
  };
  driver?: {
    id: number;
    driver_code: string;
    name: string;
    employment_type: 'permanent' | 'freelance';
    pay_cycle: string;
  };
  cash_wallet?: OperationalWallet | null;
  etoll_wallet?: OperationalWallet | null;
  fuel_wallet?: OperationalWallet | null;
  expenses?: DriverTripExpense[];
}

export interface DriverPayout {
  id: number;
  payout_code: string;
  driver_id: number;
  rental_id: number | null;
  payout_type: 'monthly_salary' | 'weekly_salary' | 'per_trip';
  period_start: string | null;
  period_end: string | null;
  base_amount: number;
  overtime_hours: number;
  overtime_amount: number;
  bonus_amount: number;
  reimbursement_amount: number;
  deductions_amount: number;
  net_payout: number;
  status: 'pending' | 'approved' | 'paid';
  paid_at: string | null;
  notes: string | null;
  driver?: {
    id: number;
    driver_code: string;
    name: string;
    employment_type: 'permanent' | 'freelance';
    pay_cycle: string;
  };
  rental?: {
    id: number;
    rental_code: string;
    vehicle?: { id: number; plate_number: string; brand: string; model: string };
  } | null;
}

export interface VehicleAuditReport {
  vehicle: {
    id: number;
    plate_number: string;
    brand: string;
    model: string;
    year: number;
    chassis_number: string | null;
    last_odometer: number | null;
    status: Vehicle['status'];
  };
  period: {
    start_date: string | null;
    end_date: string | null;
    label: string;
  };
  summary: {
    total_income: number;
    total_expense: number;
    net_profit: number;
    expense_ratio_pct: number;
    roi_margin_pct: number;
    trip_count: number;
    rental_days: number;
    distance_km: number;
    cost_per_km: number | null;
  };
  expense_breakdown: Array<{
    category: string;
    total_amount: number;
    tx_count: number;
  }>;
  recent_history: Array<{
    id: number;
    code: string;
    transaction_code: string;
    type: 'income' | 'expense';
    category: string;
    subtitle: string;
    amount: number;
    status_badge: string;
    transaction_date: string | null;
  }>;
  monthly_roi: Array<{
    month_key: string;
    label: string;
    income: number;
    expense: number;
    net_profit: number;
    roi_pct: number;
  }>;
  avg_roi_pct: number;
}

export interface AvailabilityConflict {
  rental_code: string;
  status: string;
  start_date: string;
  end_date: string;
}

export interface AvailabilityVehicle {
  id: number;
  plate_number: string;
  brand: string;
  model: string;
  year: number;
  status: Vehicle['status'];
  daily_rate: number;
  rate_plan?: VehicleRatePlan | null;
  available_for_slot: boolean;
  conflict: AvailabilityConflict | null;
}

export interface AvailabilityDriver {
  id: number;
  driver_code: string;
  name: string;
  employment_type: 'permanent' | 'freelance';
  license_type: string;
  status: Driver['status'];
  available_for_slot: boolean;
  conflict: AvailabilityConflict | null;
}

export interface RentalAvailabilityResponse {
  slot: {
    start_date: string;
    end_date: string;
    is_future_booking: boolean;
    min_turnaround_hours: number;
    default_deposit_amount: number;
    require_booking_deposit: boolean;
  };
  vehicles: AvailabilityVehicle[];
  drivers: AvailabilityDriver[];
}

export type DepositApplyCategory =
  | 'damage_compensation'
  | 'late_fee'
  | 'cleaning_fee'
  | 'rental_fee'
  | 'deposit_offset';

export interface DepositReconciliationItem {
  rental_id: number;
  rental_code: string;
  status: Rental['status'];
  customer_name: string;
  start_date: string;
  end_date: string;
  actual_return_date: string | null;
  created_at?: string | null;
  total_amount: number;
  deposit_amount: number;
  deposit_status: Rental['deposit_status'];
  deposit_applied_amount: number;
  deposit_refunded_amount: number;
  deposit_forfeited_amount: number;
  remaining_held_amount: number;
  open_invoice_balance: number;
  needs_attention: boolean;
  deposit_reconciled_at: string | null;
  deposit_reconciler: { id: number; name: string } | null;
  vehicle: {
    id: number;
    plate_number: string;
    brand: string;
    model: string;
    status: Vehicle['status'];
  } | null;
  driver: {
    id: number;
    name: string;
    driver_code: string;
  } | null;
  inspection: {
    id: number;
    inspection_code: string;
    type: string;
    result: 'pass' | 'needs_repair';
    notes: string | null;
    photos?: string[];
    inspected_at?: string | null;
    inspector?: { id: number; name: string } | null;
    work_order?: {
      id: number;
      work_order_code: string;
      title?: string;
      estimated_cost: number;
      actual_cost: number | null;
      status: string;
      completed_at?: string | null;
    } | null;
  } | null;
  invoices?: Array<{
    id: number;
    invoice_number: string;
    total_amount: number;
    paid_amount: number;
    status: string;
    due_date: string | null;
    paid_at: string | null;
  }>;
  movements: DepositMovement[];
}

export interface DepositReconciliationResponse {
  summary: {
    total_escrow_held: number;
    reserved_escrow_held: number;
    awaiting_reconciliation_count: number;
    total_applied: number;
    total_refunded: number;
    total_forfeited: number;
    reconciled_count: number;
  };
  items: DepositReconciliationItem[];
}

export function fetchRentalAvailability(params: {
  start_date: string;
  end_date?: string;
  duration_unit?: DurationUnit;
  duration_value?: number;
}) {
  return api.get<RentalAvailabilityResponse>('/rentals/availability', { params });
}

export function activateRental(
  rentalId: number,
  payload: {
    driver_id?: number | null;
    pickup_garage_id?: number | null;
    collect_payment?: boolean;
    notes?: string;
  }
) {
  return api.post<{ data: Rental }>(`/rentals/${rentalId}/activate`, payload);
}

export function reconcileRentalDeposit(
  rentalId: number,
  payload: {
    apply_amount?: number;
    refund_amount?: number;
    forfeit_amount?: number;
    apply_category?: DepositApplyCategory;
    payment_method?: string;
    reference_number?: string | null;
    proof_photo_url?: string | null;
    notes?: string;
    keep_remaining_held?: boolean;
  }
) {
  return api.post<{ data: Rental }>(`/rentals/${rentalId}/reconcile-deposit`, payload);
}

export function fetchDepositReconciliationQueue(
  filter: 'all' | 'awaiting' | 'held' | 'reconciled' | 'reserved' = 'all'
) {
  return api.get<DepositReconciliationResponse>('/finance/deposits/reconciliation', {
    params: { filter },
  });
}

export function payRentalInvoice(
  invoiceId: number,
  payload: {
    amount?: number;
    payment_method?: string;
    reference_number?: string;
    notes?: string;
  } = {}
) {
  return api.post<{ data: RentalInvoice }>(`/invoices/${invoiceId}/pay`, payload);
}

export function generateNextRentalInvoice(rentalId: number) {
  return api.post<{ data: RentalInvoice; rental: Rental }>(`/rentals/${rentalId}/generate-next-invoice`);
}

export interface ProcessRecurringBillingResponse {
  as_of: string;
  summary: {
    rentals_processed: number;
    invoices_issued: number;
    overdue_marked: number;
    issued_invoice_numbers: string[];
  };
}

export function runRecurringBillingCron(asOf?: string) {
  return api.post<ProcessRecurringBillingResponse>(
    '/rentals/process-billing',
    asOf ? { as_of: asOf } : {}
  );
}

export interface ReportFilterParams {
  start_date?: string;
  end_date?: string;
  as_of_date?: string;
  garage_id?: number | '';
  service_package?: string;
  billing_cycle?: string;
}

export interface ReportExecutiveResponse {
  period: { start_date: string; end_date: string };
  kpis: {
    realized_income: number;
    realized_expense: number;
    net_profit: number;
    profit_margin_pct: number;
    outstanding_receivables: number;
    postpaid_draft_pipeline: number;
    escrow_held_balance: number;
    active_annual_mrr: number;
    scoped_rental_count: number;
  };
  cashflow_trend: Array<{
    period: string;
    label: string;
    income: number;
    expense: number;
    net_profit: number;
  }>;
  revenue_by_package: Array<{
    service_package: string;
    contract_count: number;
    contract_value: number;
    collected_amount: number;
  }>;
  revenue_by_billing_cycle: Array<{
    billing_cycle: string;
    contract_count: number;
    contract_value: number;
    total_billed: number;
    total_paid: number;
    outstanding: number;
  }>;
  insights: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    action_path: string;
    action_label: string;
  }>;
}

export interface ReportFleetUtilizationResponse {
  period: { start_date: string; end_date: string; calendar_days: number };
  summary: {
    vehicle_count: number;
    avg_utilization_pct: number;
    avg_revpav: number;
    high_cost_units: number;
  };
  vehicles: Array<{
    vehicle_id: number;
    plate_number: string;
    brand: string;
    model: string;
    status: string;
    rented_days: number;
    maintenance_days: number;
    idle_days: number;
    utilization_pct: number;
    revenue: number;
    maintenance_cost: number;
    total_expense: number;
    net_roi: number;
    revpav: number;
    cost_to_income_pct: number;
    work_order_count: number;
    incident_count: number;
    health_status: 'optimal' | 'high_cost' | 'underutilized' | 'normal';
  }>;
}

export interface ReportReceivablesEscrowResponse {
  as_of_date: string;
  ar_aging: {
    not_due: { count: number; amount: number };
    days_1_7: { count: number; amount: number };
    days_8_30: { count: number; amount: number };
    over_30: { count: number; amount: number };
  };
  postpaid_collection_rate_pct: number;
  postpaid_draft_count: number;
  postpaid_draft_amount: number;
  overdue_invoices: Array<{
    invoice_id: number;
    invoice_number: string;
    invoice_type: string;
    period_sequence: number | null;
    rental_id: number;
    rental_code: string;
    customer_name: string;
    billing_cycle: string;
    due_date: string;
    days_overdue: number;
    total_amount: number;
    paid_amount: number;
    remaining_due: number;
    status: string;
  }>;
  recurring_schedule_upcoming: Array<{
    rental_id: number;
    rental_code: string;
    customer_name: string;
    plate_number: string;
    issued_periods: number;
    total_periods: number;
    monthly_recurring_amount: number;
    monthly_billing_timing: string;
    next_billing_at: string;
  }>;
  escrow_summary: {
    held_amount: number;
    awaiting_reconciliation_count: number;
    total_applied: number;
    total_refunded: number;
    total_forfeited: number;
    avg_reconcile_hours: number;
  };
}

export interface ReportOperationsRiskResponse {
  period: { start_date: string; end_date: string };
  driver_settlement: {
    total_allocated: number;
    total_spent: number;
    cash_returned: number;
    cash_reimbursed: number;
    unsettled_advances: number;
    payout_paid_total: number;
    payout_pending_count: number;
    expenses_by_category: Array<{ category: string; amount: number; count: number }>;
  };
  telemetry_alerts: Array<{ type: string; total: number; unresolved: number }>;
  operational_rates: {
    total_rentals: number;
    completed_rentals: number;
    cancelled_rentals: number;
    cancellation_rate_pct: number;
    late_returns: number;
    late_return_rate_pct: number;
    incident_count: number;
  };
  top_risk_units: Array<{
    vehicle_id: number;
    plate_number: string;
    vehicle_name: string;
    alert_count: number;
    unresolved_alerts: number;
    incident_count: number;
    late_return_count: number;
    risk_score: number;
  }>;
}

export function fetchExecutiveReport(params: ReportFilterParams) {
  return api.get<ReportExecutiveResponse>('/reports/executive', { params });
}

export function fetchFleetUtilizationReport(params: ReportFilterParams) {
  return api.get<ReportFleetUtilizationResponse>('/reports/fleet-utilization', { params });
}

export function fetchReceivablesEscrowReport(params: ReportFilterParams) {
  return api.get<ReportReceivablesEscrowResponse>('/reports/receivables-escrow', { params });
}

export function fetchOperationsRiskReport(params: ReportFilterParams) {
  return api.get<ReportOperationsRiskResponse>('/reports/operations-risk', { params });
}

export function exportAnalyticsCsv(
  section: 'executive' | 'utilization' | 'ar_aging' | 'operations',
  params: ReportFilterParams
) {
  return api.get('/reports/export', {
    params: { section, ...params },
    responseType: 'blob',
  });
}






