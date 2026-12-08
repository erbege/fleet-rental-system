<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\RentalResource;
use App\Models\CompanySetting;
use App\Models\DepositMovement;
use App\Models\Driver;
use App\Models\DriverTripAdvance;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\RentalLineItem;
use App\Models\RentalVehicleAssignment;
use App\Models\Vehicle;
use App\Models\VehicleIncident;
use App\Models\VehicleStatusLog;
use App\Services\AuditLogger;
use App\Services\DataMasker;
use App\Services\DepositReconciliationService;
use App\Services\RecurringInvoiceService;
use App\Services\RentalPricingService;
use App\Services\ScheduleAvailabilityService;
use Carbon\Carbon;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class RentalController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $rentals = Rental::with(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('service_package'), fn ($q) => $q->where('service_package', $request->string('service_package')))
            ->latest()
            ->get();

        return response()->json([
            'data' => RentalResource::collection($rentals),
        ]);
    }

    public function availability(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => ['required', 'date'],
            'end_date' => ['nullable', 'date', 'after:start_date'],
            'duration_unit' => ['nullable', Rule::in(RentalPricingService::DURATION_UNITS)],
            'duration_value' => ['nullable', 'integer', 'min:1', 'max:1000'],
        ]);

        $startDate = Carbon::parse($validated['start_date']);
        $companySetting = CompanySetting::first();
        $bufferHours = (int) ($companySetting?->min_turnaround_hours ?? 3);

        if (! empty($validated['end_date'])) {
            $endDate = Carbon::parse($validated['end_date']);
        } else {
            $durationUnit = $validated['duration_unit'] ?? 'daily';
            $durationValue = (int) ($validated['duration_value'] ?? 1);
            $endDate = match ($durationUnit) {
                'hourly' => $startDate->copy()->addHours($durationValue),
                'half_day' => $startDate->copy()->addHours($durationValue * 12),
                'weekly' => $startDate->copy()->addWeeks($durationValue),
                'monthly' => $startDate->copy()->addMonths($durationValue),
                'yearly' => $startDate->copy()->addYears($durationValue),
                default => $startDate->copy()->addDays($durationValue),
            };
        }

        $isFutureSlot = $startDate->greaterThan(now()->addHour());

        $blockingRentals = Rental::query()
            ->whereIn('status', ScheduleAvailabilityService::BLOCKING_RENTAL_STATUSES)
            ->get(['id', 'vehicle_id', 'driver_id', 'rental_code', 'status', 'start_date', 'end_date', 'grace_until']);

        $byVehicle = $blockingRentals->groupBy('vehicle_id');
        $byDriver = $blockingRentals->whereNotNull('driver_id')->groupBy('driver_id');

        $vehicles = Vehicle::with('ratePlan')->orderBy('plate_number')->get()->map(function (Vehicle $v) use ($byVehicle, $startDate, $endDate, $bufferHours, $isFutureSlot) {
            $conflict = ScheduleAvailabilityService::firstOverlapping(
                $byVehicle->get($v->id, collect()),
                $startDate,
                $endDate,
                $bufferHours,
            );
            $immediateOk = $isFutureSlot
                ? in_array($v->status, [Vehicle::STATUS_AVAILABLE, Vehicle::STATUS_RENTED], true)
                : $v->status === Vehicle::STATUS_AVAILABLE;

            return [
                'id' => $v->id,
                'plate_number' => $v->plate_number,
                'brand' => $v->brand,
                'model' => $v->model,
                'year' => $v->year,
                'status' => $v->status,
                'daily_rate' => (float) $v->daily_rate,
                'rate_plan' => $v->ratePlan,
                'available_for_slot' => $immediateOk && $conflict === null,
                'conflict' => $conflict ? [
                    'rental_code' => $conflict->rental_code,
                    'status' => $conflict->status,
                    'start_date' => $conflict->start_date?->toIso8601String(),
                    'end_date' => ($conflict->grace_until ?? $conflict->end_date)?->toIso8601String(),
                ] : null,
            ];
        })->values();

        $drivers = Driver::orderBy('name')->get()->map(function (Driver $d) use ($byDriver, $startDate, $endDate, $bufferHours, $isFutureSlot) {
            $conflict = ScheduleAvailabilityService::firstOverlapping(
                $byDriver->get($d->id, collect()),
                $startDate,
                $endDate,
                $bufferHours,
            );
            $immediateOk = $isFutureSlot ? ! in_array($d->status, ['inactive'], true) : $d->status === 'available';

            return [
                'id' => $d->id,
                'driver_code' => $d->driver_code,
                'name' => $d->name,
                'employment_type' => $d->employment_type,
                'license_type' => $d->license_type,
                'status' => $d->status,
                'available_for_slot' => $immediateOk && $conflict === null,
                'conflict' => $conflict ? [
                    'rental_code' => $conflict->rental_code,
                    'status' => $conflict->status,
                    'start_date' => $conflict->start_date?->toIso8601String(),
                    'end_date' => ($conflict->grace_until ?? $conflict->end_date)?->toIso8601String(),
                ] : null,
            ];
        })->values();

        return response()->json([
            'slot' => [
                'start_date' => $startDate->toIso8601String(),
                'end_date' => $endDate->toIso8601String(),
                'is_future_booking' => $isFutureSlot,
                'min_turnaround_hours' => $bufferHours,
                'default_deposit_amount' => (float) ($companySetting?->default_deposit_amount ?? 500000),
                'require_booking_deposit' => (bool) ($companySetting?->require_booking_deposit ?? true),
            ],
            'vehicles' => $vehicles,
            'drivers' => $drivers,
        ]);
    }

    public function calculateQuote(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'vehicle_id' => ['required', 'exists:vehicles,id'],
            'duration_unit' => ['required', Rule::in(RentalPricingService::DURATION_UNITS)],
            'duration_value' => ['required', 'integer', 'min:1', 'max:1000'],
            'driver_mode' => ['required', Rule::in(RentalPricingService::DRIVER_MODES)],
            'service_package' => ['required', Rule::in(RentalPricingService::SERVICE_PACKAGES)],
            'start_date' => ['nullable', 'date'],
            'extra_fee' => ['nullable', 'numeric', 'min:0'],
            'discount_amount' => ['nullable', 'numeric', 'min:0'],
        ]);

        $vehicle = Vehicle::with('ratePlan')->findOrFail($validated['vehicle_id']);
        $start = ! empty($validated['start_date']) ? Carbon::parse($validated['start_date']) : now();

        $quote = RentalPricingService::calculate(
            vehicle: $vehicle,
            durationUnit: $validated['duration_unit'],
            durationValue: (int) $validated['duration_value'],
            driverMode: $validated['driver_mode'],
            servicePackage: $validated['service_package'],
            startDate: $start,
            extraFee: (float) ($validated['extra_fee'] ?? 0),
            discountAmount: (float) ($validated['discount_amount'] ?? 0),
        );

        return response()->json(['quote' => $quote]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'vehicle_id' => ['required', 'exists:vehicles,id'],
            'pickup_garage_id' => ['nullable', 'exists:garages,id'],
            'return_garage_id' => ['nullable', 'exists:garages,id'],
            'driver_id' => ['nullable', 'exists:drivers,id'],
            'customer_name' => ['required', 'string', 'max:100'],
            'customer_phone' => ['required', 'string', 'max:30'],
            'identity_card_number' => ['required', 'string', 'max:50'],
            'driver_license_number' => ['nullable', 'string', 'max:50'],
            'start_date' => ['required', 'date'],
            'end_date' => ['nullable', 'date', 'after:start_date'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'deposit_amount' => ['nullable', 'numeric', 'min:0'],
            'with_driver' => ['boolean'],
            'driver_mode' => ['nullable', Rule::in(RentalPricingService::DRIVER_MODES)],
            'service_package' => ['nullable', Rule::in(RentalPricingService::SERVICE_PACKAGES)],
            'duration_unit' => ['nullable', Rule::in(RentalPricingService::DURATION_UNITS)],
            'duration_value' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'billing_cycle' => ['nullable', Rule::in(RentalPricingService::BILLING_CYCLES)],
            'auto_monthly_billing' => ['nullable', 'boolean'],
            'monthly_billing_timing' => ['nullable', Rule::in(RentalPricingService::MONTHLY_BILLING_TIMINGS)],
            'corporate_reference' => ['nullable', 'string', 'max:100'],
            'route_notes' => ['nullable', 'string', 'max:1000'],
            'extra_fee' => ['nullable', 'numeric', 'min:0'],
            'discount_amount' => ['nullable', 'numeric', 'min:0'],
            'use_rate_plan' => ['nullable', 'boolean'],
            'booking_mode' => ['nullable', Rule::in(['auto', 'immediate', 'reserved'])],
            'deposit_payment_method' => ['nullable', 'string', 'max:40'],
            'deposit_reference' => ['nullable', 'string', 'max:100'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
        ]);

        return DB::transaction(function () use ($request, $validated) {
            if (! empty($validated['idempotency_key'])) {
                $existingTrx = FinancialTransaction::where('idempotency_key', $validated['idempotency_key'])
                    ->whereNotNull('rental_id')
                    ->first();
                if ($existingTrx) {
                    $existingRental = Rental::with(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices'])
                        ->findOrFail($existingTrx->rental_id);

                    return response()->json([
                        'data' => new RentalResource($existingRental),
                        'idempotent_replay' => true,
                    ], 200);
                }
            }

            $vehicle = Vehicle::with('ratePlan')->whereKey($validated['vehicle_id'])->lockForUpdate()->firstOrFail();

            $servicePackage = $validated['service_package'] ?? 'standard';
            $requestedDriverMode = $validated['driver_mode'] ?? (($validated['with_driver'] ?? false) ? 'with_driver' : 'self_drive');
            $durationUnit = $validated['duration_unit'] ?? 'daily';
            $durationValue = (int) ($validated['duration_value'] ?? 1);
            $startDate = Carbon::parse($validated['start_date']);

            $bookingMode = $validated['booking_mode'] ?? 'auto';
            $isReserved = match ($bookingMode) {
                'reserved' => true,
                'immediate' => false,
                default => $startDate->greaterThan(now()->addHour()),
            };

            if ($isReserved) {
                if (! in_array($vehicle->status, [Vehicle::STATUS_AVAILABLE, Vehicle::STATUS_RENTED], true)) {
                    return response()->json([
                        'message' => 'Vehicle cannot be booked while in status: '.$vehicle->status.'.',
                    ], 409);
                }
            } elseif ($vehicle->status !== Vehicle::STATUS_AVAILABLE) {
                return response()->json([
                    'message' => 'Vehicle is not available for rental (current status: '.$vehicle->status.').',
                ], 409);
            }

            $quote = RentalPricingService::calculate(
                vehicle: $vehicle,
                durationUnit: $durationUnit,
                durationValue: $durationValue,
                driverMode: $requestedDriverMode,
                servicePackage: $servicePackage,
                startDate: $startDate,
                extraFee: (float) ($validated['extra_fee'] ?? 0),
                discountAmount: (float) ($validated['discount_amount'] ?? 0),
            );

            $effectiveDriverMode = $quote['driver_mode'];
            $withDriver = $effectiveDriverMode === 'with_driver';

            $useRatePlan = array_key_exists('use_rate_plan', $validated)
                ? (bool) $validated['use_rate_plan']
                : (! array_key_exists('total_amount', $validated) || $validated['total_amount'] === null);

            $finalTotal = $useRatePlan ? (float) $quote['total_amount'] : (float) $validated['total_amount'];
            $finalEndDate = ! empty($validated['end_date'])
                ? Carbon::parse($validated['end_date'])
                : Carbon::parse($quote['computed_end_date']);

            $settings = CompanySetting::first();
            $turnaroundHours = ScheduleAvailabilityService::minTurnaroundHours($settings);

            $vehicleConflict = ScheduleAvailabilityService::findVehicleConflict(
                vehicleId: $vehicle->id,
                start: $startDate,
                end: $finalEndDate,
                turnaroundHours: $turnaroundHours,
                lock: true,
            );
            if ($vehicleConflict) {
                return response()->json([
                    'message' => "Unit {$vehicle->plate_number} bentrok jadwal dengan kontrak {$vehicleConflict->rental_code} ({$vehicleConflict->start_date->format('d M Y H:i')} s/d {$vehicleConflict->end_date->format('d M Y H:i')}, jeda garasi {$turnaroundHours} jam).",
                ], 409);
            }

            $depositAmount = round((float) ($validated['deposit_amount'] ?? 0), 2);
            if ($isReserved && ($settings?->require_booking_deposit ?? false)) {
                $minDeposit = round((float) ($settings->default_deposit_amount ?? 0), 2);
                if ($minDeposit > 0 && $depositAmount < $minDeposit) {
                    $formattedMin = 'Rp '.number_format($minDeposit, 0, ',', '.');

                    return response()->json([
                        'message' => "Booking terjadwal membutuhkan deposit tanda jadi minimal {$formattedMin}.",
                        'errors' => [
                            'deposit_amount' => ["Minimal deposit booking adalah {$formattedMin}."],
                        ],
                    ], 422);
                }
            }

            $assignedDriver = null;
            if ($withDriver && ! empty($validated['driver_id'])) {
                $assignedDriver = Driver::whereKey($validated['driver_id'])->lockForUpdate()->firstOrFail();

                if ($isReserved) {
                    if (! in_array($assignedDriver->status, ['available', 'on_duty'], true)) {
                        return response()->json([
                            'message' => "Driver {$assignedDriver->name} cannot be scheduled (current status: {$assignedDriver->status}).",
                        ], 409);
                    }
                } elseif ($assignedDriver->status !== 'available') {
                    return response()->json([
                        'message' => "Driver {$assignedDriver->name} is not available (current status: {$assignedDriver->status}).",
                    ], 409);
                }

                $driverConflict = ScheduleAvailabilityService::findDriverConflict(
                    driverId: $assignedDriver->id,
                    start: $startDate,
                    end: $finalEndDate,
                    turnaroundHours: $turnaroundHours,
                    lock: true,
                );
                if ($driverConflict) {
                    return response()->json([
                        'message' => "Supir {$assignedDriver->name} bentrok jadwal dengan kontrak {$driverConflict->rental_code} ({$driverConflict->start_date->format('d M Y H:i')} s/d {$driverConflict->end_date->format('d M Y H:i')}).",
                    ], 409);
                }

                if (! $isReserved) {
                    $assignedDriver->update(['status' => 'on_duty']);
                }
            }

            $billingCycle = $validated['billing_cycle'] ?? 'prepaid';
            $isPrepaid = $billingCycle === 'prepaid';
            $isPostpaid = $billingCycle === 'postpaid';

            if ($isPostpaid) {
                if (! ($settings?->allow_retail_postpaid ?? true)) {
                    return response()->json([
                        'message' => 'Skema pembayaran postpaid sedang dinonaktifkan oleh kebijakan perusahaan.',
                    ], 422);
                }

                if (! $request->user()->checkPermissionTo('rentals.create_postpaid')) {
                    return response()->json([
                        'message' => 'Anda tidak memiliki izin untuk membuat kontrak dengan skema postpaid.',
                    ], 403);
                }

                if ($settings?->postpaid_requires_deposit ?? false) {
                    $minPostpaidDeposit = round((float) ($settings->default_deposit_amount ?? 0), 2);
                    if ($minPostpaidDeposit > 0 && $depositAmount < $minPostpaidDeposit) {
                        $formattedMin = 'Rp '.number_format($minPostpaidDeposit, 0, ',', '.');

                        return response()->json([
                            'message' => "Skema postpaid mewajibkan deposit jaminan minimal {$formattedMin}.",
                            'errors' => [
                                'deposit_amount' => ["Minimal deposit postpaid adalah {$formattedMin}."],
                            ],
                        ], 422);
                    }
                }
            }

            $scheduleFields = RecurringInvoiceService::initializeScheduleFields(
                billingCycle: $billingCycle,
                durationUnit: $durationUnit,
                durationValue: $durationValue,
                totalAmount: $finalTotal,
                startDate: $startDate,
                isReserved: $isReserved,
                autoMonthlyBilling: array_key_exists('auto_monthly_billing', $validated)
                    ? (bool) $validated['auto_monthly_billing']
                    : null,
                timing: $validated['monthly_billing_timing'] ?? null,
            );

            $rental = Rental::create([
                'rental_code' => 'RNT-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'vehicle_id' => $vehicle->id,
                'pickup_garage_id' => $validated['pickup_garage_id'] ?? null,
                'return_garage_id' => $validated['return_garage_id'] ?? ($validated['pickup_garage_id'] ?? null),
                'driver_id' => $assignedDriver?->id,
                'customer_name' => $validated['customer_name'],
                'customer_phone_masked' => DataMasker::maskPhone($validated['customer_phone']),
                'customer_phone_encrypted' => $validated['customer_phone'],
                'identity_card_number_encrypted' => $validated['identity_card_number'],
                'driver_license_encrypted' => $validated['driver_license_number'] ?? null,
                'start_date' => $startDate,
                'end_date' => $finalEndDate,
                'status' => $isReserved ? 'reserved' : 'active',
                'total_amount' => $finalTotal,
                'deposit_amount' => $depositAmount,
                'deposit_status' => 'held',
                'with_driver' => $withDriver,
                'driver_mode' => $effectiveDriverMode,
                'service_package' => $servicePackage,
                'duration_unit' => $durationUnit,
                'duration_value' => $durationValue,
                'billing_cycle' => $billingCycle,
                'auto_monthly_billing' => $scheduleFields['auto_monthly_billing'],
                'monthly_billing_timing' => $scheduleFields['monthly_billing_timing'],
                'billing_anchor_day' => $scheduleFields['billing_anchor_day'],
                'billing_total_periods' => $scheduleFields['billing_total_periods'],
                'billing_issued_periods' => $scheduleFields['billing_issued_periods'],
                'monthly_recurring_amount' => $scheduleFields['monthly_recurring_amount'],
                'next_billing_at' => $scheduleFields['next_billing_at'],
                'corporate_reference' => $validated['corporate_reference'] ?? null,
                'route_notes' => $validated['route_notes'] ?? null,
                'created_by' => $request->user()->id,
            ]);

            if ($useRatePlan) {
                foreach ($quote['line_items'] as $item) {
                    RentalLineItem::create([
                        'rental_id' => $rental->id,
                        'item_type' => $item['item_type'],
                        'description' => $item['description'],
                        'qty' => $item['qty'],
                        'unit' => $item['unit'],
                        'unit_price' => $item['unit_price'],
                        'subtotal' => $item['subtotal'],
                    ]);
                }
            } else {
                RentalLineItem::create([
                    'rental_id' => $rental->id,
                    'item_type' => 'base_rental',
                    'description' => "Sewa {$vehicle->plate_number} ({$durationValue} {$durationUnit})",
                    'qty' => $durationValue,
                    'unit' => $durationUnit,
                    'unit_price' => $durationValue > 0 ? round($finalTotal / $durationValue, 2) : $finalTotal,
                    'subtotal' => $finalTotal,
                ]);
            }

            if ($scheduleFields['auto_monthly_billing']) {
                if (! $isReserved && $scheduleFields['monthly_billing_timing'] === 'advance') {
                    RecurringInvoiceService::issueNextPeriod(
                        rental: $rental,
                        actorId: $request->user()->id,
                        isAutoGenerated: false,
                        request: $request,
                    );
                }
            } else {
                $defaultDueDays = (int) ($settings?->default_invoice_due_days ?? 7);
                $settleInvoiceImmediately = ! $isReserved && $isPrepaid;
                $invoiceStatus = $isPostpaid ? 'draft' : ($settleInvoiceImmediately ? 'paid' : 'issued');
                $invoiceType = $isPostpaid ? 'postpaid_final' : 'standard';
                $invoiceDueDate = $isReserved
                    ? $startDate
                    : ($isPostpaid ? $finalEndDate : ($isPrepaid ? now() : now()->addDays($defaultDueDays)));

                $invoice = RentalInvoice::create([
                    'invoice_number' => ($isPostpaid ? 'INV-PP-' : 'INV-') . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'rental_id' => $rental->id,
                    'invoice_type' => $invoiceType,
                    'billing_period_start' => $startDate,
                    'billing_period_end' => $finalEndDate,
                    'due_date' => $invoiceDueDate,
                    'subtotal' => $finalTotal,
                    'tax_amount' => 0,
                    'total_amount' => $finalTotal,
                    'paid_amount' => $settleInvoiceImmediately ? $finalTotal : 0,
                    'status' => $invoiceStatus,
                    'paid_at' => $settleInvoiceImmediately ? now() : null,
                    'payment_method' => $settleInvoiceImmediately ? 'front_office' : null,
                    'notes' => $isPostpaid
                        ? "Tagihan estimasi postpaid ({$rental->rental_code}) — difinalisasi saat unit kembali"
                        : ($isReserved
                            ? "Tagihan booking terjadwal ({$billingCycle}) — pelunasan saat serah terima"
                            : ($isPrepaid ? 'Pelunasan awal front office' : "Tagihan termin ({$billingCycle})")),
                    'created_by' => $request->user()->id,
                ]);

                if ($finalTotal > 0) {
                    FinancialTransaction::create([
                        'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                        'type' => 'income',
                        'category' => 'rental_fee',
                        'amount' => $finalTotal,
                        'vehicle_id' => $vehicle->id,
                        'rental_id' => $rental->id,
                        'invoice_id' => $invoice->id,
                        'payment_status' => $settleInvoiceImmediately ? 'paid' : 'pending',
                        'is_escrow' => false,
                        'idempotency_key' => $validated['idempotency_key'] ?? null,
                        'notes' => ($isPostpaid ? 'Estimasi sewa postpaid' : ($isReserved ? 'Scheduled rental fee' : 'Rental fee')) . " ({$servicePackage}) for {$rental->rental_code}",
                        'transaction_date' => now(),
                        'created_by' => $request->user()->id,
                    ]);
                }
            }

            if (! $isReserved) {
                $vehicle->update(['status' => Vehicle::STATUS_RENTED]);

                RentalVehicleAssignment::create([
                    'rental_id' => $rental->id,
                    'vehicle_id' => $vehicle->id,
                    'assigned_from' => now(),
                    'assigned_by' => $request->user()->id,
                ]);

                VehicleStatusLog::create([
                    'vehicle_id' => $vehicle->id,
                    'previous_status' => Vehicle::STATUS_AVAILABLE,
                    'new_status' => Vehicle::STATUS_RENTED,
                    'notes' => "Rental started: {$rental->rental_code} ({$servicePackage}/{$durationUnit})",
                    'created_by' => $request->user()->id,
                ]);
            }

            if ($depositAmount > 0) {
                $depositTx = FinancialTransaction::create([
                    'transaction_code' => 'TRX-DEP-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                    'type' => 'income',
                    'category' => 'security_deposit',
                    'amount' => $depositAmount,
                    'vehicle_id' => $vehicle->id,
                    'rental_id' => $rental->id,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'is_escrow' => true,
                    'idempotency_key' => ($finalTotal <= 0 && ! empty($validated['idempotency_key'])) ? $validated['idempotency_key'] : null,
                    'notes' => "Deposit jaminan (escrow) untuk {$rental->rental_code}",
                    'transaction_date' => now(),
                    'created_by' => $request->user()->id,
                ]);

                DepositMovement::create([
                    'rental_id' => $rental->id,
                    'movement_type' => 'received',
                    'amount' => $depositAmount,
                    'payment_method' => $validated['deposit_payment_method'] ?? 'transfer',
                    'reference_number' => $validated['deposit_reference'] ?? null,
                    'financial_transaction_id' => $depositTx->id,
                    'notes' => $isReserved
                        ? "Deposit tanda jadi booking terjadwal {$rental->rental_code}"
                        : "Deposit jaminan awal {$rental->rental_code}",
                    'created_by' => $request->user()->id,
                ]);
            }

            AuditLogger::log(
                action: 'RENTAL_CREATED',
                reason: ($isReserved ? 'Scheduled booking' : 'Rental') . " {$rental->rental_code} created ({$servicePackage}, {$effectiveDriverMode})",
                userId: $request->user()->id,
                vehicleId: $vehicle->id,
                after: [
                    'rental_code' => $rental->rental_code,
                    'status' => $rental->status,
                    'booking_mode' => $isReserved ? 'reserved' : 'immediate',
                    'service_package' => $servicePackage,
                    'driver_mode' => $effectiveDriverMode,
                    'driver_id' => $assignedDriver?->id,
                    'billing_cycle' => $billingCycle,
                    'deposit_amount' => $depositAmount,
                ],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($rental->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'depositMovements'])),
            ], 201);
        });
    }

    public function activate(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'driver_id' => ['nullable', 'exists:drivers,id'],
            'pickup_garage_id' => ['nullable', 'exists:garages,id'],
            'collect_payment' => ['nullable', 'boolean'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::with(['invoices'])->whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if ($lockedRental->status !== 'reserved') {
                return response()->json([
                    'message' => "Kontrak {$lockedRental->rental_code} berstatus {$lockedRental->status}; hanya booking 'reserved' yang dapat diaktifkan.",
                ], 422);
            }

            $vehicle = Vehicle::whereKey($lockedRental->vehicle_id)->lockForUpdate()->firstOrFail();
            if ($vehicle->status !== Vehicle::STATUS_AVAILABLE) {
                return response()->json([
                    'message' => "Unit {$vehicle->plate_number} belum tersedia untuk serah terima (status saat ini: {$vehicle->status}).",
                ], 409);
            }

            $settings = CompanySetting::first();
            $turnaroundHours = ScheduleAvailabilityService::minTurnaroundHours($settings);

            $driverId = $validated['driver_id'] ?? $lockedRental->driver_id;
            if ($lockedRental->with_driver && ! empty($driverId)) {
                $driver = Driver::whereKey($driverId)->lockForUpdate()->firstOrFail();
                if ($driver->status !== 'available') {
                    return response()->json([
                        'message' => "Supir {$driver->name} sedang tidak tersedia (status saat ini: {$driver->status}).",
                    ], 409);
                }

                $driverConflict = ScheduleAvailabilityService::findDriverConflict(
                    driverId: $driver->id,
                    start: $lockedRental->start_date,
                    end: $lockedRental->end_date,
                    excludeRentalId: $lockedRental->id,
                    turnaroundHours: $turnaroundHours,
                    lock: true,
                );
                if ($driverConflict) {
                    return response()->json([
                        'message' => "Supir {$driver->name} bentrok jadwal dengan kontrak {$driverConflict->rental_code}.",
                    ], 409);
                }

                $driver->update(['status' => 'on_duty']);
            }

            $lockedRental->update([
                'status' => 'active',
                'driver_id' => $driverId,
                'pickup_garage_id' => $validated['pickup_garage_id'] ?? $lockedRental->pickup_garage_id,
            ]);

            $vehicle->update(['status' => Vehicle::STATUS_RENTED]);

            RentalVehicleAssignment::create([
                'rental_id' => $lockedRental->id,
                'vehicle_id' => $vehicle->id,
                'assigned_from' => now(),
                'assigned_by' => $request->user()->id,
                'notes' => $validated['notes'] ?? 'Check-in booking terjadwal',
            ]);

            VehicleStatusLog::create([
                'vehicle_id' => $vehicle->id,
                'previous_status' => Vehicle::STATUS_AVAILABLE,
                'new_status' => Vehicle::STATUS_RENTED,
                'notes' => "Scheduled booking activated: {$lockedRental->rental_code}",
                'created_by' => $request->user()->id,
            ]);

            if (
                $lockedRental->auto_monthly_billing
                && ($lockedRental->monthly_billing_timing ?? 'advance') === 'advance'
                && (int) $lockedRental->billing_issued_periods === 0
            ) {
                RecurringInvoiceService::issueNextPeriod(
                    rental: $lockedRental,
                    actorId: $request->user()->id,
                    isAutoGenerated: false,
                    request: $request,
                );
            }

            $shouldCollectPayment = array_key_exists('collect_payment', $validated)
                ? (bool) $validated['collect_payment']
                : ($lockedRental->billing_cycle === 'prepaid');

            if ($shouldCollectPayment) {
                $lockedRental->invoices()
                    ->whereIn('status', ['draft', 'issued', 'partial', 'overdue'])
                    ->each(function (RentalInvoice $invoice) {
                        $invoice->update([
                            'paid_amount' => $invoice->total_amount,
                            'status' => 'paid',
                            'paid_at' => now(),
                            'payment_method' => $invoice->payment_method ?? 'front_office',
                        ]);
                    });

                FinancialTransaction::where('rental_id', $lockedRental->id)
                    ->where('category', 'rental_fee')
                    ->where('payment_status', 'pending')
                    ->update([
                        'payment_status' => 'paid',
                        'transaction_date' => now(),
                    ]);
            }

            AuditLogger::log(
                action: 'RENTAL_ACTIVATED',
                reason: "Activated scheduled booking {$lockedRental->rental_code}",
                userId: $request->user()->id,
                vehicleId: $vehicle->id,
                before: ['status' => 'reserved', 'vehicle_status' => Vehicle::STATUS_AVAILABLE],
                after: [
                    'status' => 'active',
                    'vehicle_status' => Vehicle::STATUS_RENTED,
                    'driver_id' => $driverId,
                    'payment_collected' => $shouldCollectPayment,
                ],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($lockedRental->fresh()->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'vehicleAssignments', 'depositMovements'])),
            ]);
        });
    }

    public function show(Request $request, Rental $rental): JsonResponse
    {
        $user = $request->user();
        if ($user->checkPermissionTo('rentals.view_pii')) {
            AuditLogger::log(
                action: 'SENSITIVE_DATA_VIEW',
                reason: "Viewed decrypted customer PII for rental {$rental->rental_code}",
                userId: $user->id,
                vehicleId: $rental->vehicle_id,
                request: $request,
            );
        }

        return response()->json([
            'data' => new RentalResource($rental->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'vehicleAssignments'])),
        ]);
    }

    public function complete(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'late_fee' => ['nullable', 'numeric', 'min:0'],
            'damage_fee' => ['nullable', 'numeric', 'min:0'],
            'extra_mileage_fee' => ['nullable', 'numeric', 'min:0'],
            'settlement_mode' => ['nullable', Rule::in(['pay_now', 'deduct_deposit', 'keep_receivable'])],
            'payment_amount' => ['nullable', 'numeric', 'min:0'],
            'payment_method' => ['nullable', 'string', 'max:40'],
            'payment_reference' => ['nullable', 'string', 'max:100'],
            'deposit_action' => ['nullable', Rule::in(['refunded', 'applied', 'hold_for_inspection'])],
            'deposit_applied_amount' => ['nullable', 'numeric', 'min:0'],
            'deposit_refunded_amount' => ['nullable', 'numeric', 'min:0'],
            'deposit_forfeited_amount' => ['nullable', 'numeric', 'min:0'],
            'deposit_payment_method' => ['nullable', 'string', 'max:40'],
            'deposit_reference' => ['nullable', 'string', 'max:100'],
            'deposit_proof_photo_url' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if (! in_array($lockedRental->status, ['active', 'overdue'], true)) {
                return response()->json(['message' => 'Rental is already closed.'], 422);
            }

            $vehicle = Vehicle::whereKey($lockedRental->vehicle_id)->lockForUpdate()->firstOrFail();
            $previousVehicleStatus = $vehicle->status;

            if ($lockedRental->driver_id) {
                $driver = Driver::whereKey($lockedRental->driver_id)->lockForUpdate()->first();
                if ($driver && $driver->status === 'on_duty') {
                    $stillAssigned = Rental::where('driver_id', $driver->id)
                        ->where('id', '!=', $lockedRental->id)
                        ->whereIn('status', ['active', 'overdue'])
                        ->exists();
                    if (! $stillAssigned) {
                        $driver->update(['status' => 'available']);
                    }
                }
            }

            $depositAmount = round((float) $lockedRental->deposit_amount, 2);
            $settlementMode = $validated['settlement_mode'] ?? null;
            $defaultDepositAction = $depositAmount > 0
                ? ($settlementMode === 'deduct_deposit' ? 'applied' : 'hold_for_inspection')
                : 'refunded';
            $requestedAction = $validated['deposit_action'] ?? $defaultDepositAction;
            $isHoldForInspection = $depositAmount > 0 && $requestedAction === 'hold_for_inspection';

            $lockedRental->update([
                'status' => 'completed',
                'actual_return_date' => now(),
                'deposit_status' => $depositAmount > 0 ? $lockedRental->deposit_status : ($requestedAction === 'applied' ? 'applied' : 'refunded'),
            ]);

            $vehicle->update(['status' => Vehicle::STATUS_IN_GARAGE]);

            RentalVehicleAssignment::where('rental_id', $lockedRental->id)
                ->whereNull('assigned_to')
                ->update(['assigned_to' => now()]);

            VehicleStatusLog::create([
                'vehicle_id' => $vehicle->id,
                'previous_status' => $previousVehicleStatus,
                'new_status' => Vehicle::STATUS_IN_GARAGE,
                'notes' => $validated['notes'] ?? "Returned from rental {$lockedRental->rental_code}",
                'created_by' => $request->user()->id,
            ]);

            if ($lockedRental->auto_monthly_billing) {
                RecurringInvoiceService::finalizeOnContractEnd(
                    lockedRental: $lockedRental,
                    endedAt: now(),
                    actorId: $request->user()->id,
                    emitProRataIfArrears: true,
                    request: $request,
                );
            }

            $lateFee = round((float) ($validated['late_fee'] ?? 0), 2);
            $damageFee = round((float) ($validated['damage_fee'] ?? 0), 2);
            $extraMileageFee = round((float) ($validated['extra_mileage_fee'] ?? 0), 2);
            $chargesTotal = round($lateFee + $damageFee + $extraMileageFee, 2);

            $isPostpaid = ($lockedRental->billing_cycle ?? 'prepaid') === 'postpaid';
            $targetInvoiceForCharges = null;

            if ($isPostpaid) {
                $targetInvoiceForCharges = $lockedRental->invoices()
                    ->whereIn('invoice_type', ['postpaid_final', 'standard'])
                    ->where('status', '!=', 'void')
                    ->orderBy('id')
                    ->first();

                if ($targetInvoiceForCharges) {
                    $newSubtotal = round((float) $targetInvoiceForCharges->subtotal + $chargesTotal, 2);
                    $newTotal = round((float) $targetInvoiceForCharges->total_amount + $chargesTotal, 2);
                    $targetInvoiceForCharges->update([
                        'invoice_type' => 'postpaid_final',
                        'billing_period_end' => now(),
                        'due_date' => now(),
                        'subtotal' => $newSubtotal,
                        'total_amount' => $newTotal,
                        'status' => ((float) $targetInvoiceForCharges->paid_amount >= $newTotal - 0.01) ? 'paid' : (((float) $targetInvoiceForCharges->paid_amount > 0.01) ? 'partial' : 'issued'),
                        'notes' => trim(($targetInvoiceForCharges->notes ? $targetInvoiceForCharges->notes.' | ' : '') . "Tagihan final postpaid ({$lockedRental->rental_code})"),
                    ]);
                } elseif ((float) $lockedRental->total_amount + $chargesTotal > 0) {
                    $combined = round((float) $lockedRental->total_amount + $chargesTotal, 2);
                    $targetInvoiceForCharges = RentalInvoice::create([
                        'invoice_number' => 'INV-PP-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                        'rental_id' => $lockedRental->id,
                        'invoice_type' => 'postpaid_final',
                        'billing_period_start' => $lockedRental->start_date ?? now(),
                        'billing_period_end' => now(),
                        'due_date' => now(),
                        'subtotal' => $combined,
                        'tax_amount' => 0,
                        'total_amount' => $combined,
                        'paid_amount' => 0,
                        'status' => 'issued',
                        'notes' => "Tagihan final postpaid ({$lockedRental->rental_code})",
                        'created_by' => $request->user()->id,
                    ]);
                }
            } elseif ($chargesTotal > 0 && ($isHoldForInspection || $settlementMode === 'keep_receivable')) {
                $targetInvoiceForCharges = RentalInvoice::create([
                    'invoice_number' => 'INV-CHG-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                    'rental_id' => $lockedRental->id,
                    'invoice_type' => 'adjustment_charge',
                    'billing_period_start' => $lockedRental->start_date ?? now(),
                    'billing_period_end' => now(),
                    'due_date' => now()->addDays(7),
                    'subtotal' => $chargesTotal,
                    'tax_amount' => 0,
                    'total_amount' => $chargesTotal,
                    'paid_amount' => 0,
                    'status' => 'issued',
                    'notes' => "Tagihan klaim/overtime check-out ({$lockedRental->rental_code})",
                    'created_by' => $request->user()->id,
                ]);
            }

            $chargeDefinitions = [
                'late_fee' => ['category' => 'late_fee', 'desc' => 'Denda Keterlambatan / Overtime'],
                'damage_fee' => ['category' => 'damage_compensation', 'desc' => 'Biaya Klaim Kerusakan Unit'],
                'extra_mileage_fee' => ['category' => 'late_fee', 'desc' => 'Biaya Kelebihan Kilometer / Penggunaan'],
            ];

            $immediateChargesCreatedAsPaid = false;
            foreach ($chargeDefinitions as $field => $meta) {
                if (! empty($validated[$field]) && (float) $validated[$field] > 0) {
                    $amount = round((float) $validated[$field], 2);
                    RentalLineItem::create([
                        'rental_id' => $lockedRental->id,
                        'item_type' => $field,
                        'description' => $meta['desc'],
                        'qty' => 1,
                        'unit' => 'kasus',
                        'unit_price' => $amount,
                        'subtotal' => $amount,
                    ]);

                    // Keep charges pending when linked to an open invoice (postpaid or hold_for_inspection or keep_receivable)
                    // so either pay_now or DepositReconciliationService settles them deterministically without double-counting.
                    $createAsPending = $targetInvoiceForCharges !== null || $isHoldForInspection || $settlementMode === 'deduct_deposit';
                    if (! $createAsPending) {
                        $immediateChargesCreatedAsPaid = true;
                    }

                    FinancialTransaction::create([
                        'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                        'type' => 'income',
                        'category' => $meta['category'],
                        'amount' => $amount,
                        'vehicle_id' => $vehicle->id,
                        'rental_id' => $lockedRental->id,
                        'invoice_id' => $targetInvoiceForCharges?->id,
                        'payment_status' => $createAsPending ? 'pending' : 'paid',
                        'is_escrow' => false,
                        'notes' => ucfirst(str_replace('_', ' ', $meta['category'])) . " for {$lockedRental->rental_code}",
                        'transaction_date' => now(),
                        'created_by' => $request->user()->id,
                    ]);
                }
            }

            if ($settlementMode === 'pay_now') {
                $openInvoices = $lockedRental->invoices()
                    ->whereIn('status', ['issued', 'partial', 'overdue'])
                    ->orderBy('id')
                    ->get();

                $paymentBudget = array_key_exists('payment_amount', $validated) && $validated['payment_amount'] !== null
                    ? round((float) $validated['payment_amount'], 2)
                    : round((float) $openInvoices->sum(fn ($inv) => max(0.0, (float) $inv->total_amount - (float) $inv->paid_amount)), 2);

                foreach ($openInvoices as $openInv) {
                    if ($paymentBudget <= 0.009) {
                        break;
                    }
                    $due = max(0.0, round((float) $openInv->total_amount - (float) $openInv->paid_amount, 2));
                    if ($due <= 0.009) {
                        continue;
                    }
                    $toPay = min($paymentBudget, $due);
                    self::settleInvoicePayment(
                        invoice: $openInv,
                        payAmount: $toPay,
                        actorId: $request->user()->id,
                        paymentMethod: $validated['payment_method'] ?? 'transfer',
                        referenceNumber: $validated['payment_reference'] ?? null,
                        notes: $validated['notes'] ?? "Pelunasan saat pengembalian ({$lockedRental->rental_code})",
                        request: $request,
                    );
                    $paymentBudget = round($paymentBudget - $toPay, 2);
                }
            }

            if ($depositAmount > 0 && ! $isHoldForInspection) {
                $remainingHeld = max(0.0, round(
                    $depositAmount
                    - (float) ($lockedRental->deposit_applied_amount ?? 0)
                    - (float) ($lockedRental->deposit_refunded_amount ?? 0)
                    - (float) ($lockedRental->deposit_forfeited_amount ?? 0),
                    2
                ));

                if ($remainingHeld > 0.009) {
                    if ($requestedAction === 'refunded') {
                        $reconcilePayload = [
                            'apply_amount' => 0,
                            'refund_amount' => $remainingHeld,
                            'forfeit_amount' => 0,
                        ];
                    } else {
                        $hasExplicitSplit = array_key_exists('deposit_applied_amount', $validated)
                            || array_key_exists('deposit_refunded_amount', $validated)
                            || array_key_exists('deposit_forfeited_amount', $validated);

                        $openReceivables = (float) $lockedRental->invoices()
                            ->whereIn('status', ['issued', 'partial', 'overdue'])
                            ->get()
                            ->sum(fn ($inv) => max(0.0, (float) $inv->total_amount - (float) $inv->paid_amount));
                        $neededOffset = max($chargesTotal, $openReceivables);

                        if ($hasExplicitSplit) {
                            $applyAmt = round((float) ($validated['deposit_applied_amount'] ?? 0), 2);
                            $refundAmt = round((float) ($validated['deposit_refunded_amount'] ?? 0), 2);
                            $forfeitAmt = round((float) ($validated['deposit_forfeited_amount'] ?? 0), 2);
                        } elseif ($neededOffset > 0 && $neededOffset < $remainingHeld) {
                            $applyAmt = $neededOffset;
                            $refundAmt = round($remainingHeld - $neededOffset, 2);
                            $forfeitAmt = 0;
                        } else {
                            $applyAmt = $remainingHeld;
                            $refundAmt = 0;
                            $forfeitAmt = 0;
                        }

                        $alreadyAccounted = $immediateChargesCreatedAsPaid ? min($applyAmt, $chargesTotal) : 0.0;
                        $reconcilePayload = [
                            'apply_amount' => $applyAmt,
                            'refund_amount' => $refundAmt,
                            'forfeit_amount' => $forfeitAmt,
                            'apply_category' => $damageFee > 0 ? 'damage_compensation' : ($lateFee > 0 ? 'late_fee' : ($isPostpaid ? 'rental_fee' : 'deposit_offset')),
                            'already_accounted_charges' => $alreadyAccounted,
                        ];
                    }

                    $reconcilePayload['payment_method'] = $validated['deposit_payment_method'] ?? 'transfer';
                    $reconcilePayload['reference_number'] = $validated['deposit_reference'] ?? null;
                    $reconcilePayload['proof_photo_url'] = $validated['deposit_proof_photo_url'] ?? null;
                    $reconcilePayload['notes'] = $validated['notes'] ?? null;

                    DepositReconciliationService::reconcile(
                        rental: $lockedRental,
                        payload: $reconcilePayload,
                        actor: $request->user(),
                        request: $request,
                    );
                }
            }

            return response()->json([
                'data' => new RentalResource($lockedRental->fresh()->load(['vehicle', 'driver', 'lineItems', 'invoices', 'depositMovements', 'depositReconciler'])),
            ]);
        });
    }

    public function reconcileDeposit(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'apply_amount' => ['nullable', 'numeric', 'min:0'],
            'refund_amount' => ['nullable', 'numeric', 'min:0'],
            'forfeit_amount' => ['nullable', 'numeric', 'min:0'],
            'apply_category' => ['nullable', Rule::in(DepositReconciliationService::VALID_APPLY_CATEGORIES)],
            'payment_method' => ['nullable', 'string', 'max:40'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'proof_photo_url' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:500'],
            'keep_remaining_held' => ['nullable', 'boolean'],
        ]);

        $reconciled = DepositReconciliationService::reconcile(
            rental: $rental,
            payload: $validated,
            actor: $request->user(),
            request: $request,
        );

        return response()->json([
            'data' => new RentalResource($reconciled),
        ]);
    }

    public function issueInvoice(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'min:1'],
            'billing_period_start' => ['nullable', 'date'],
            'billing_period_end' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            $invoice = RentalInvoice::create([
                'invoice_number' => 'INV-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'rental_id' => $lockedRental->id,
                'billing_period_start' => $validated['billing_period_start'] ?? now(),
                'billing_period_end' => $validated['billing_period_end'] ?? now()->addMonth(),
                'due_date' => $validated['due_date'] ?? now()->addDays(14),
                'subtotal' => $validated['amount'],
                'tax_amount' => 0,
                'total_amount' => $validated['amount'],
                'paid_amount' => 0,
                'status' => 'issued',
                'notes' => $validated['notes'] ?? "Termin invoice untuk {$lockedRental->rental_code}",
                'created_by' => $request->user()->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => $validated['amount'],
                'vehicle_id' => $lockedRental->vehicle_id,
                'rental_id' => $lockedRental->id,
                'invoice_id' => $invoice->id,
                'payment_status' => 'pending',
                'notes' => "Issued invoice {$invoice->invoice_number}",
                'transaction_date' => now(),
                'created_by' => $request->user()->id,
            ]);

            return response()->json(['data' => $invoice], 201);
        });
    }

    public function generateNextInvoice(Request $request, Rental $rental): JsonResponse
    {
        $invoice = RecurringInvoiceService::issueNextPeriod(
            rental: $rental,
            actorId: $request->user()->id,
            isAutoGenerated: false,
            request: $request,
            strictManual: true,
        );

        return response()->json([
            'data' => $invoice,
            'rental' => new RentalResource($rental->fresh()->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'depositMovements'])),
        ], 201);
    }

    public function processRecurringBilling(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'as_of' => ['nullable', 'date'],
        ]);

        $asOf = ! empty($validated['as_of']) ? Carbon::parse($validated['as_of']) : now();
        $summary = RecurringInvoiceService::processScheduledBilling($asOf);

        AuditLogger::log(
            action: 'RECURRING_BILLING_SIMULATED',
            reason: "Executed recurring billing batch as of {$asOf->toDateTimeString()} ({$summary['invoices_issued']} issued, {$summary['overdue_marked']} marked overdue)",
            userId: $request->user()->id,
            after: array_merge(['as_of' => $asOf->toIso8601String()], $summary),
            request: $request,
        );

        return response()->json([
            'as_of' => $asOf->toIso8601String(),
            'summary' => $summary,
        ]);
    }

    public function payInvoice(Request $request, RentalInvoice $invoice): JsonResponse
    {
        $validated = $request->validate([
            'amount' => ['nullable', 'numeric', 'min:0.01'],
            'payment_method' => ['nullable', 'string', 'max:40'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return DB::transaction(function () use ($request, $invoice, $validated) {
            $lockedInvoice = RentalInvoice::whereKey($invoice->id)->lockForUpdate()->firstOrFail();

            if ($lockedInvoice->status === 'void') {
                return response()->json(['message' => 'Invoice sudah dibatalkan (void).'], 422);
            }

            if ($lockedInvoice->status === 'paid') {
                return response()->json(['data' => $lockedInvoice]);
            }

            $due = max(0.0, round((float) $lockedInvoice->total_amount - (float) $lockedInvoice->paid_amount, 2));
            if ($due <= 0.009) {
                return response()->json(['data' => $lockedInvoice]);
            }

            $payAmount = array_key_exists('amount', $validated) && $validated['amount'] !== null
                ? round((float) $validated['amount'], 2)
                : $due;

            if ($payAmount > $due + 0.01) {
                return response()->json([
                    'message' => 'Nominal pembayaran melebihi sisa tagihan invoice (Rp '.number_format($due, 0, ',', '.').').',
                ], 422);
            }

            $updated = self::settleInvoicePayment(
                invoice: $lockedInvoice,
                payAmount: $payAmount,
                actorId: $request->user()->id,
                paymentMethod: $validated['payment_method'] ?? 'transfer',
                referenceNumber: $validated['reference_number'] ?? null,
                notes: $validated['notes'] ?? null,
                request: $request,
            );

            return response()->json(['data' => $updated]);
        });
    }

    private static function settleInvoicePayment(
        RentalInvoice $invoice,
        float $payAmount,
        int $actorId,
        string $paymentMethod = 'transfer',
        ?string $referenceNumber = null,
        ?string $notes = null,
        ?Request $request = null,
    ): RentalInvoice {
        $due = max(0.0, round((float) $invoice->total_amount - (float) $invoice->paid_amount, 2));
        $appliedPay = min($due, round($payAmount, 2));
        $newPaid = round((float) $invoice->paid_amount + $appliedPay, 2);
        $isFullyPaid = $newPaid >= round((float) $invoice->total_amount, 2) - 0.01;

        $invoice->update([
            'paid_amount' => $isFullyPaid ? $invoice->total_amount : $newPaid,
            'status' => $isFullyPaid ? 'paid' : 'partial',
            'paid_at' => $isFullyPaid ? now() : $invoice->paid_at,
            'payment_method' => $paymentMethod,
            'payment_reference' => $referenceNumber ?: $invoice->payment_reference,
            'notes' => $notes ?: $invoice->notes,
        ]);

        // Deterministic invoice_id link first; fallback to legacy match by rental_id + amount when invoice_id is null.
        $pendingTxs = FinancialTransaction::where('invoice_id', $invoice->id)
            ->where('type', 'income')
            ->where('payment_status', 'pending')
            ->orderBy('id')
            ->get();

        if ($pendingTxs->isEmpty()) {
            $pendingTxs = FinancialTransaction::where('rental_id', $invoice->rental_id)
                ->whereNull('invoice_id')
                ->where('type', 'income')
                ->where('payment_status', 'pending')
                ->where('amount', $invoice->total_amount)
                ->orderBy('id')
                ->limit(1)
                ->get();
        }

        $budget = $appliedPay;
        foreach ($pendingTxs as $tx) {
            if ($budget <= 0.009) {
                break;
            }
            $txAmount = round((float) $tx->amount, 2);
            if ($txAmount <= $budget + 0.01) {
                $tx->update([
                    'invoice_id' => $invoice->id,
                    'payment_status' => 'paid',
                    'transaction_date' => now(),
                    'notes' => trim(($notes ?: "Pembayaran {$invoice->invoice_number}") . ($referenceNumber ? " (Ref: {$referenceNumber})" : '')),
                ]);
                $budget = round($budget - $txAmount, 2);
            } else {
                // Split partial payment deterministically so P&L counts only cash settled.
                $tx->update([
                    'invoice_id' => $invoice->id,
                    'amount' => round($txAmount - $budget, 2),
                ]);
                FinancialTransaction::create([
                    'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'type' => 'income',
                    'category' => $tx->category,
                    'amount' => $budget,
                    'vehicle_id' => $tx->vehicle_id,
                    'rental_id' => $invoice->rental_id,
                    'invoice_id' => $invoice->id,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'is_escrow' => false,
                    'notes' => "Pembayaran parsial {$invoice->invoice_number}" . ($referenceNumber ? " (Ref: {$referenceNumber})" : ''),
                    'transaction_date' => now(),
                    'created_by' => $actorId,
                ]);
                $budget = 0.0;
            }
        }

        if ($budget > 0.009) {
            $rental = Rental::find($invoice->rental_id);
            FinancialTransaction::create([
                'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => $budget,
                'vehicle_id' => $rental?->vehicle_id,
                'rental_id' => $invoice->rental_id,
                'invoice_id' => $invoice->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => "Paid invoice {$invoice->invoice_number}" . ($referenceNumber ? " (Ref: {$referenceNumber})" : ''),
                'transaction_date' => now(),
                'created_by' => $actorId,
            ]);
        }

        AuditLogger::log(
            action: $isFullyPaid ? 'INVOICE_PAID' : 'INVOICE_PARTIAL_PAID',
            reason: "Invoice {$invoice->invoice_number} " . ($isFullyPaid ? 'settled' : 'partially paid') . " ({$paymentMethod})",
            userId: $actorId,
            vehicleId: Rental::whereKey($invoice->rental_id)->value('vehicle_id'),
            after: [
                'invoice_number' => $invoice->invoice_number,
                'payment_amount' => $appliedPay,
                'paid_amount' => (float) $invoice->paid_amount,
                'status' => $invoice->status,
                'payment_method' => $paymentMethod,
                'reference_number' => $referenceNumber,
            ],
            request: $request,
        );

        return $invoice->fresh();
    }

    public function swapVehicle(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'replacement_vehicle_id' => ['required', 'exists:vehicles,id'],
            'reason' => ['required', 'string', 'min:5', 'max:500'],
            'incident_id' => ['nullable', 'exists:vehicle_incidents,id'],
            'grace_until' => ['nullable', 'date'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if (! in_array($lockedRental->status, ['active', 'overdue'], true)) {
                return response()->json(['message' => 'Cannot swap vehicle on a closed rental.'], 422);
            }

            if ((int) $validated['replacement_vehicle_id'] === (int) $lockedRental->vehicle_id) {
                return response()->json(['message' => 'Replacement vehicle must be different from current vehicle.'], 422);
            }

            // Lock both vehicles in deterministic ID order to avoid deadlocks
            $ids = [(int) $lockedRental->vehicle_id, (int) $validated['replacement_vehicle_id']];
            sort($ids);
            $lockedVehicles = Vehicle::whereIn('id', $ids)->lockForUpdate()->get()->keyBy('id');

            $oldVehicle = $lockedVehicles->get($lockedRental->vehicle_id);
            $newVehicle = $lockedVehicles->get((int) $validated['replacement_vehicle_id']);

            if ($newVehicle->status !== Vehicle::STATUS_AVAILABLE) {
                return response()->json([
                    'message' => "Replacement vehicle {$newVehicle->plate_number} is not available (status: {$newVehicle->status}).",
                ], 409);
            }

            $now = now();

            RentalVehicleAssignment::where('rental_id', $lockedRental->id)
                ->whereNull('assigned_to')
                ->update(['assigned_to' => $now]);

            RentalVehicleAssignment::create([
                'rental_id' => $lockedRental->id,
                'vehicle_id' => $newVehicle->id,
                'incident_id' => $validated['incident_id'] ?? null,
                'assigned_from' => $now,
                'swap_reason' => $validated['reason'],
                'assigned_by' => $request->user()->id,
            ]);

            $oldPrevStatus = $oldVehicle->status;
            $oldVehicle->update(['status' => Vehicle::STATUS_IN_GARAGE]);
            VehicleStatusLog::create([
                'vehicle_id' => $oldVehicle->id,
                'previous_status' => $oldPrevStatus,
                'new_status' => Vehicle::STATUS_IN_GARAGE,
                'notes' => "Swapped out from {$lockedRental->rental_code}: {$validated['reason']}",
                'created_by' => $request->user()->id,
            ]);

            $newVehicle->update(['status' => Vehicle::STATUS_RENTED]);
            VehicleStatusLog::create([
                'vehicle_id' => $newVehicle->id,
                'previous_status' => Vehicle::STATUS_AVAILABLE,
                'new_status' => Vehicle::STATUS_RENTED,
                'notes' => "Swapped in as replacement for {$lockedRental->rental_code}",
                'created_by' => $request->user()->id,
            ]);

            $lockedRental->update([
                'vehicle_id' => $newVehicle->id,
                'grace_until' => $validated['grace_until'] ?? $lockedRental->grace_until,
                'delay_reason' => $validated['reason'],
            ]);

            if (! empty($validated['incident_id'])) {
                VehicleIncident::whereKey($validated['incident_id'])
                    ->update(['status' => 'vehicle_swapped']);
            }

            AuditLogger::log(
                action: 'RENTAL_VEHICLE_SWAPPED',
                reason: $validated['reason'],
                userId: $request->user()->id,
                vehicleId: $newVehicle->id,
                before: ['vehicle_id' => $oldVehicle->id, 'plate' => $oldVehicle->plate_number],
                after: ['vehicle_id' => $newVehicle->id, 'plate' => $newVehicle->plate_number],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($lockedRental->fresh()->load(['vehicle', 'vehicleAssignments'])),
            ]);
        });
    }

    public function applyGracePeriod(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'grace_until' => ['required', 'date', 'after:now'],
            'delay_reason' => ['required', 'string', 'min:5', 'max:255'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if (! in_array($lockedRental->status, ['active', 'overdue'], true)) {
                return response()->json(['message' => 'Cannot apply grace period to closed rental.'], 422);
            }

            $before = [
                'status' => $lockedRental->status,
                'grace_until' => $lockedRental->grace_until?->toIso8601String(),
            ];

            $lockedRental->update([
                'status' => 'active',
                'grace_until' => $validated['grace_until'],
                'delay_reason' => $validated['delay_reason'],
            ]);

            AuditLogger::log(
                action: 'RENTAL_GRACE_PERIOD_APPLIED',
                reason: $validated['delay_reason'],
                userId: $request->user()->id,
                vehicleId: $lockedRental->vehicle_id,
                before: $before,
                after: [
                    'status' => 'active',
                    'grace_until' => $lockedRental->grace_until?->toIso8601String(),
                ],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($lockedRental->fresh()->load('vehicle')),
            ]);
        });
    }

    public function printReceipt(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'printer_format' => ['nullable', 'in:thermal_58,thermal_80,dot_matrix,inkjet_a4'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::with(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices'])
                ->whereKey($rental->id)
                ->lockForUpdate()
                ->firstOrFail();

            $isReprint = ($lockedRental->receipt_print_count ?? 0) > 0;
            $lockedRental->increment('receipt_print_count');
            $printCount = $lockedRental->fresh()->receipt_print_count;

            $format = $validated['printer_format'] ?? 'thermal_80';

            AuditLogger::log(
                action: $isReprint ? 'RECEIPT_REPRINTED' : 'RECEIPT_PRINTED',
                reason: "Printed rental receipt {$lockedRental->rental_code} ({$format}, copy #{$printCount})",
                userId: $request->user()->id,
                vehicleId: $lockedRental->vehicle_id,
                after: ['printer_format' => $format, 'print_count' => $printCount, 'is_reprint' => $isReprint],
                request: $request,
            );

            $company = CompanySetting::first();
            $latestInvoice = $lockedRental->invoices->sortByDesc('id')->first();
            $identityCardMasked = '********';
            try {
                $identityCard = $lockedRental->identity_card_number_encrypted;
                if (is_string($identityCard) && $identityCard !== '') {
                    $identityCardMasked = DataMasker::maskIdentity($identityCard);
                }
            } catch (DecryptException) {
                $identityCardMasked = '********';
            }

            return response()->json([
                'receipt' => [
                    'rental_code' => $lockedRental->rental_code,
                    'status' => $lockedRental->status,
                    'customer_name' => $lockedRental->customer_name,
                    'customer_phone_masked' => $lockedRental->customer_phone_masked,
                    'identity_card_masked' => $identityCardMasked,
                    'start_date' => $lockedRental->start_date?->toIso8601String(),
                    'end_date' => $lockedRental->end_date?->toIso8601String(),
                    'total_amount' => (float) $lockedRental->total_amount,
                    'deposit_amount' => (float) $lockedRental->deposit_amount,
                    'deposit_status' => $lockedRental->deposit_status,
                    'with_driver' => $lockedRental->with_driver,
                    'driver_mode' => $lockedRental->driver_mode ?? ($lockedRental->with_driver ? 'with_driver' : 'self_drive'),
                    'service_package' => $lockedRental->service_package ?? 'standard',
                    'duration_unit' => $lockedRental->duration_unit ?? 'daily',
                    'duration_value' => $lockedRental->duration_value ?? 1,
                    'billing_cycle' => $lockedRental->billing_cycle ?? 'prepaid',
                    'auto_monthly_billing' => (bool) ($lockedRental->auto_monthly_billing ?? false),
                    'billing_issued_periods' => (int) ($lockedRental->billing_issued_periods ?? 0),
                    'billing_total_periods' => (int) ($lockedRental->billing_total_periods ?? 1),
                    'payment_summary' => [
                        'payment_badge' => match (true) {
                            ($lockedRental->billing_cycle ?? 'prepaid') === 'postpaid' && (! $latestInvoice || $latestInvoice->status !== 'paid') => 'BELUM LUNAS — POSTPAID (ESTIMASI)',
                            (bool) ($lockedRental->auto_monthly_billing ?? false) => 'TERMIN BULANAN ('.((int) ($lockedRental->billing_issued_periods ?? 0)).'/'.((int) ($lockedRental->billing_total_periods ?? 1)).')',
                            $latestInvoice && $latestInvoice->status === 'paid' => 'LUNAS',
                            $latestInvoice && $latestInvoice->status === 'partial' => 'SEBAGIAN DIBAYAR',
                            default => 'MENUNGGU PELUNASAN',
                        },
                        'total_billed' => (float) $lockedRental->invoices->where('status', '!=', 'void')->sum('total_amount'),
                        'total_paid' => (float) $lockedRental->invoices->where('status', '!=', 'void')->sum('paid_amount'),
                        'outstanding_balance' => max(0.0, round(
                            (float) $lockedRental->invoices->where('status', '!=', 'void')->sum('total_amount')
                            - (float) $lockedRental->invoices->where('status', '!=', 'void')->sum('paid_amount'),
                            2
                        )),
                    ],
                    'corporate_reference' => $lockedRental->corporate_reference,
                    'route_notes' => $lockedRental->route_notes,
                    'driver' => $lockedRental->driver ? [
                        'driver_code' => $lockedRental->driver->driver_code,
                        'name' => $lockedRental->driver->name,
                        'employment_type' => $lockedRental->driver->employment_type,
                    ] : null,
                    'line_items' => $lockedRental->lineItems->map(fn ($item) => [
                        'item_type' => $item->item_type,
                        'description' => $item->description,
                        'qty' => (float) $item->qty,
                        'unit' => $item->unit,
                        'unit_price' => (float) $item->unit_price,
                        'subtotal' => (float) $item->subtotal,
                    ])->values(),
                    'invoice' => $latestInvoice ? [
                        'invoice_number' => $latestInvoice->invoice_number,
                        'status' => $latestInvoice->status,
                        'due_date' => $latestInvoice->due_date?->toIso8601String(),
                    ] : null,
                    'vehicle' => [
                        'plate_number' => $lockedRental->vehicle->plate_number,
                        'brand' => $lockedRental->vehicle->brand,
                        'model' => $lockedRental->vehicle->model,
                        'year' => $lockedRental->vehicle->year,
                        'transmission' => $lockedRental->vehicle->transmission,
                    ],
                    'pickup_garage' => $lockedRental->pickupGarage ? [
                        'code' => $lockedRental->pickupGarage->code,
                        'name' => $lockedRental->pickupGarage->name,
                        'address' => $lockedRental->pickupGarage->address,
                    ] : null,
                    'return_garage' => $lockedRental->returnGarage ? [
                        'code' => $lockedRental->returnGarage->code,
                        'name' => $lockedRental->returnGarage->name,
                        'address' => $lockedRental->returnGarage->address,
                    ] : null,
                    'company' => $company ? [
                        'company_name' => $company->company_name,
                        'company_tagline' => $company->company_tagline,
                        'company_address' => $company->company_address,
                        'company_phone' => $company->company_phone,
                        'company_npwp' => $company->company_npwp,
                        'receipt_footer_note' => $company->receipt_footer_note,
                    ] : null,
                    'printed_by' => $request->user()->name,
                    'printed_at' => now()->toIso8601String(),
                    'print_count' => $printCount,
                    'is_reprint' => $isReprint,
                    'printer_format' => $format,
                ],
            ]);
        });
    }

    public function update(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'pickup_garage_id' => ['nullable', 'exists:garages,id'],
            'return_garage_id' => ['nullable', 'exists:garages,id'],
            'driver_id' => ['nullable', 'exists:drivers,id'],
            'corporate_reference' => ['nullable', 'string', 'max:80'],
            'route_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if (! in_array($lockedRental->status, ['draft', 'reserved', 'active', 'overdue'], true)) {
                return response()->json([
                    'message' => "Kontrak {$lockedRental->rental_code} berstatus {$lockedRental->status} dan tidak dapat diubah.",
                ], 422);
            }

            $isReserved = $lockedRental->status === 'reserved';

            if (! $isReserved) {
                unset($validated['start_date']);
            }

            $effectiveStart = ($isReserved && ! empty($validated['start_date']))
                ? Carbon::parse($validated['start_date'])
                : $lockedRental->start_date;
            $effectiveEnd = ! empty($validated['end_date'])
                ? Carbon::parse($validated['end_date'])
                : $lockedRental->end_date;

            if ($effectiveStart && $effectiveEnd && $effectiveEnd->lessThanOrEqualTo($effectiveStart)) {
                return response()->json([
                    'message' => 'Tanggal selesai sewa harus lebih besar dari tanggal mulai.',
                ], 422);
            }

            $turnaroundHours = ScheduleAvailabilityService::minTurnaroundHours();
            $datesChanged = ($isReserved && ! empty($validated['start_date'])) || ! empty($validated['end_date']);
            if ($datesChanged && $effectiveStart && $effectiveEnd) {
                $vehicleConflict = ScheduleAvailabilityService::findVehicleConflict(
                    vehicleId: $lockedRental->vehicle_id,
                    start: $effectiveStart,
                    end: $effectiveEnd,
                    excludeRentalId: $lockedRental->id,
                    turnaroundHours: $turnaroundHours,
                    lock: true,
                );
                if ($vehicleConflict) {
                    return response()->json([
                        'message' => "Perubahan jadwal bentrok dengan kontrak {$vehicleConflict->rental_code}.",
                    ], 409);
                }
            }

            $before = [
                'driver_id' => $lockedRental->driver_id,
                'return_garage_id' => $lockedRental->return_garage_id,
                'start_date' => $lockedRental->start_date?->toIso8601String(),
                'end_date' => $lockedRental->end_date?->toIso8601String(),
                'route_notes' => $lockedRental->route_notes,
            ];

            if (array_key_exists('driver_id', $validated)) {
                $newDriverId = $validated['driver_id'];
                if ($newDriverId !== $lockedRental->driver_id) {
                    if (! $isReserved && $lockedRental->driver_id) {
                        $oldDriver = Driver::whereKey($lockedRental->driver_id)->lockForUpdate()->first();
                        if ($oldDriver && $oldDriver->status === 'on_duty') {
                            $stillAssigned = Rental::where('driver_id', $oldDriver->id)
                                ->where('id', '!=', $lockedRental->id)
                                ->whereIn('status', ['active', 'overdue'])
                                ->exists();
                            if (! $stillAssigned) {
                                $oldDriver->update(['status' => 'available']);
                            }
                        }
                    }

                    if ($newDriverId) {
                        $newDriver = Driver::whereKey($newDriverId)->lockForUpdate()->firstOrFail();

                        if ($isReserved) {
                            if (! in_array($newDriver->status, ['available', 'on_duty'], true)) {
                                return response()->json([
                                    'message' => "Supir {$newDriver->name} tidak dapat dijadwalkan (status: {$newDriver->status}).",
                                ], 409);
                            }
                        } elseif ($newDriver->status !== 'available') {
                            return response()->json([
                                'message' => "Supir {$newDriver->name} sedang tidak tersedia (status: {$newDriver->status}).",
                            ], 409);
                        }

                        if ($effectiveStart && $effectiveEnd) {
                            $driverConflict = ScheduleAvailabilityService::findDriverConflict(
                                driverId: $newDriver->id,
                                start: $effectiveStart,
                                end: $effectiveEnd,
                                excludeRentalId: $lockedRental->id,
                                turnaroundHours: $turnaroundHours,
                                lock: true,
                            );
                            if ($driverConflict) {
                                return response()->json([
                                    'message' => "Supir {$newDriver->name} bentrok jadwal dengan kontrak {$driverConflict->rental_code}.",
                                ], 409);
                            }
                        }

                        if (! $isReserved) {
                            $newDriver->update(['status' => 'on_duty']);
                        }
                        $validated['with_driver'] = true;
                        $validated['driver_mode'] = 'with_driver';
                    }
                }
            } elseif ($datesChanged && $lockedRental->driver_id && $effectiveStart && $effectiveEnd) {
                $driverConflict = ScheduleAvailabilityService::findDriverConflict(
                    driverId: $lockedRental->driver_id,
                    start: $effectiveStart,
                    end: $effectiveEnd,
                    excludeRentalId: $lockedRental->id,
                    turnaroundHours: $turnaroundHours,
                    lock: true,
                );
                if ($driverConflict) {
                    return response()->json([
                        'message' => "Perubahan jadwal supir bentrok dengan kontrak {$driverConflict->rental_code}.",
                    ], 409);
                }
            }

            $lockedRental->update($validated);
            $fresh = $lockedRental->fresh()->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'vehicleAssignments']);

            AuditLogger::log(
                action: 'RENTAL_UPDATED',
                reason: "Updated rental contract {$fresh->rental_code}",
                userId: $request->user()->id,
                vehicleId: $fresh->vehicle_id,
                before: $before,
                after: [
                    'driver_id' => $fresh->driver_id,
                    'return_garage_id' => $fresh->return_garage_id,
                    'start_date' => $fresh->start_date?->toIso8601String(),
                    'end_date' => $fresh->end_date?->toIso8601String(),
                    'route_notes' => $fresh->route_notes,
                ],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($fresh),
            ]);
        });
    }

    public function cancel(Request $request, Rental $rental): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'deposit_action' => ['nullable', Rule::in(['refunded', 'held', 'forfeited'])],
        ]);

        return DB::transaction(function () use ($request, $rental, $validated) {
            $lockedRental = Rental::whereKey($rental->id)->lockForUpdate()->firstOrFail();

            if (in_array($lockedRental->status, ['completed', 'cancelled'], true)) {
                return response()->json([
                    'message' => "Kontrak {$lockedRental->rental_code} sudah berstatus {$lockedRental->status}.",
                ], 422);
            }

            $hasOpenAdvances = DriverTripAdvance::where('rental_id', $lockedRental->id)
                ->whereIn('status', ['issued', 'in_progress'])
                ->exists();
            if ($hasOpenAdvances) {
                return response()->json([
                    'message' => "Kontrak {$lockedRental->rental_code} masih memiliki Uang Jalan aktif. Selesaikan (settle) uang jalan terlebih dahulu sebelum membatalkan kontrak.",
                ], 422);
            }

            $vehicle = Vehicle::whereKey($lockedRental->vehicle_id)->lockForUpdate()->firstOrFail();
            $previousVehicleStatus = $vehicle->status;
            $previousRentalStatus = $lockedRental->status;
            $wasLiveRental = in_array($previousRentalStatus, ['active', 'overdue'], true);

            if ($wasLiveRental && $lockedRental->driver_id) {
                $driver = Driver::whereKey($lockedRental->driver_id)->lockForUpdate()->first();
                if ($driver && $driver->status === 'on_duty') {
                    $stillAssigned = Rental::where('driver_id', $driver->id)
                        ->where('id', '!=', $lockedRental->id)
                        ->whereIn('status', ['active', 'overdue'])
                        ->exists();
                    if (! $stillAssigned) {
                        $driver->update(['status' => 'available']);
                    }
                }
            }

            $settings = CompanySetting::first();
            $depositAmount = round((float) $lockedRental->deposit_amount, 2);
            $depositAction = $validated['deposit_action']
                ?? (($previousRentalStatus === 'reserved' && ($settings?->forfeit_deposit_on_cancel ?? false) && $depositAmount > 0)
                    ? 'forfeited'
                    : 'refunded');

            $depositUpdates = ['deposit_status' => $depositAction];
            if ($depositAmount > 0 && in_array($depositAction, ['forfeited', 'refunded'], true)) {
                $depositUpdates['deposit_reconciled_at'] = now();
                $depositUpdates['deposit_reconciled_by'] = $request->user()->id;
                if ($depositAction === 'forfeited') {
                    $depositUpdates['deposit_forfeited_amount'] = $depositAmount;
                } else {
                    $depositUpdates['deposit_refunded_amount'] = $depositAmount;
                }
            }

            $lockedRental->update(array_merge([
                'status' => 'cancelled',
                'cancellation_reason' => $validated['reason'],
                'cancelled_at' => now(),
                'next_billing_at' => null,
            ], $depositUpdates));

            if ($depositAmount > 0 && $depositAction === 'forfeited') {
                $forfeitTx = FinancialTransaction::create([
                    'transaction_code' => 'TRX-CXL-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                    'type' => 'income',
                    'category' => 'cancellation_fee',
                    'amount' => $depositAmount,
                    'vehicle_id' => $vehicle->id,
                    'rental_id' => $lockedRental->id,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'is_escrow' => false,
                    'notes' => "Hangus deposit pembatalan {$lockedRental->rental_code}: {$validated['reason']}",
                    'transaction_date' => now(),
                    'created_by' => $request->user()->id,
                ]);

                DepositMovement::create([
                    'rental_id' => $lockedRental->id,
                    'movement_type' => 'forfeited',
                    'amount' => $depositAmount,
                    'payment_method' => 'system_forfeit',
                    'financial_transaction_id' => $forfeitTx->id,
                    'notes' => "Deposit hangus karena pembatalan {$lockedRental->rental_code}",
                    'created_by' => $request->user()->id,
                ]);
            } elseif ($depositAmount > 0 && $depositAction === 'refunded') {
                DepositMovement::create([
                    'rental_id' => $lockedRental->id,
                    'movement_type' => 'refunded',
                    'amount' => $depositAmount,
                    'payment_method' => 'transfer',
                    'notes' => "Pengembalian deposit pembatalan {$lockedRental->rental_code}",
                    'created_by' => $request->user()->id,
                ]);
            }

            if ($wasLiveRental) {
                $lockedRental->vehicleAssignments()
                    ->whereNull('assigned_to')
                    ->update(['assigned_to' => now()]);

                if ($previousVehicleStatus === Vehicle::STATUS_RENTED) {
                    $hasOtherActiveRental = Rental::where('vehicle_id', $vehicle->id)
                        ->where('id', '!=', $lockedRental->id)
                        ->whereIn('status', ['active', 'overdue'])
                        ->exists();

                    if (! $hasOtherActiveRental) {
                        $vehicle->update(['status' => Vehicle::STATUS_AVAILABLE]);

                        VehicleStatusLog::create([
                            'vehicle_id' => $vehicle->id,
                            'previous_status' => $previousVehicleStatus,
                            'new_status' => Vehicle::STATUS_AVAILABLE,
                            'notes' => "Rental {$lockedRental->rental_code} cancelled: {$validated['reason']}",
                            'created_by' => $request->user()->id,
                        ]);
                    }
                }
            }

            $lockedRental->invoices()
                ->whereIn('status', ['draft', 'issued', 'partial', 'overdue'])
                ->update(['status' => 'void']);

            FinancialTransaction::where('rental_id', $lockedRental->id)
                ->where('payment_status', 'pending')
                ->update([
                    'approval_status' => 'rejected',
                    'notes' => "Dibatalkan ({$lockedRental->rental_code}): {$validated['reason']}",
                ]);

            AuditLogger::log(
                action: 'RENTAL_CANCELLED',
                reason: $validated['reason'],
                userId: $request->user()->id,
                vehicleId: $vehicle->id,
                before: ['status' => $previousRentalStatus, 'vehicle_status' => $previousVehicleStatus],
                after: [
                    'status' => 'cancelled',
                    'vehicle_status' => $vehicle->fresh()->status,
                    'deposit_action' => $depositAction,
                ],
                request: $request,
            );

            return response()->json([
                'data' => new RentalResource($lockedRental->fresh()->load(['vehicle', 'pickupGarage', 'returnGarage', 'driver', 'lineItems', 'invoices', 'vehicleAssignments', 'depositMovements'])),
            ]);
        });
    }
}
