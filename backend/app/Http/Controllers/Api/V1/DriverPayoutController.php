<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Driver;
use App\Models\DriverPayout;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class DriverPayoutController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $payouts = DriverPayout::with([
            'driver:id,driver_code,name,employment_type,pay_cycle,base_salary,trip_rate_daily,trip_rate_hourly,overtime_rate_per_hour',
            'rental:id,rental_code,vehicle_id,start_date,end_date,duration_unit,duration_value,status',
            'rental.vehicle:id,plate_number,brand,model',
        ])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('driver_id'), fn ($q) => $q->where('driver_id', $request->integer('driver_id')))
            ->latest()
            ->get();

        return response()->json(['data' => $payouts]);
    }

    public function generatePerTrip(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'rental_id' => ['required', 'exists:rentals,id'],
            'overtime_hours' => ['nullable', 'numeric', 'min:0'],
            'bonus_amount' => ['nullable', 'numeric', 'min:0'],
            'reimbursement_amount' => ['nullable', 'numeric', 'min:0'],
            'deductions_amount' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $validated) {
            $rental = Rental::with('driver')->whereKey($validated['rental_id'])->lockForUpdate()->firstOrFail();

            if (! $rental->driver_id || ! $rental->driver) {
                return response()->json(['message' => 'Kontrak sewa ini tidak memiliki supir yang ditugaskan.'], 422);
            }

            $driver = $rental->driver;
            $existing = DriverPayout::where('rental_id', $rental->id)
                ->where('driver_id', $driver->id)
                ->where('payout_type', 'per_trip')
                ->first();

            if ($existing) {
                return response()->json([
                    'message' => "Fee per-trip untuk {$rental->rental_code} sudah dibuat ({$existing->payout_code}).",
                ], 422);
            }

            $qty = max(1, (int) ($rental->duration_value ?? 1));
            $unit = $rental->duration_unit ?? 'daily';
            $dailyRate = (float) $driver->trip_rate_daily;
            $hourlyRate = (float) $driver->trip_rate_hourly > 0
                ? (float) $driver->trip_rate_hourly
                : round($dailyRate / 8, -3);

            $baseAmount = match ($unit) {
                'hourly' => round($hourlyRate * $qty, 2),
                'half_day' => round($dailyRate * 0.6 * $qty, 2),
                'weekly' => round($dailyRate * $qty * 7, 2),
                'monthly' => round($dailyRate * $qty * 30, 2),
                'yearly' => round($dailyRate * $qty * 365, 2),
                default => round($dailyRate * $qty, 2),
            };

            $overtimeHours = (float) ($validated['overtime_hours'] ?? 0);
            $overtimeAmount = round($overtimeHours * (float) $driver->overtime_rate_per_hour, 2);
            $bonus = (float) ($validated['bonus_amount'] ?? 0);
            $reimbursement = (float) ($validated['reimbursement_amount'] ?? 0);
            $deductions = (float) ($validated['deductions_amount'] ?? 0);

            $netPayout = max(0, round($baseAmount + $overtimeAmount + $bonus + $reimbursement - $deductions, 2));

            $payout = DriverPayout::create([
                'payout_code' => 'PAY-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'driver_id' => $driver->id,
                'rental_id' => $rental->id,
                'payout_type' => 'per_trip',
                'period_start' => $rental->start_date,
                'period_end' => $rental->actual_return_date ?? $rental->end_date,
                'base_amount' => $baseAmount,
                'overtime_hours' => $overtimeHours,
                'overtime_amount' => $overtimeAmount,
                'bonus_amount' => $bonus,
                'reimbursement_amount' => $reimbursement,
                'deductions_amount' => $deductions,
                'net_payout' => $netPayout,
                'status' => 'pending',
                'notes' => $validated['notes'] ?? "Fee trip {$rental->rental_code} ({$qty} {$unit})",
                'created_by' => $request->user()->id,
            ]);

            return response()->json([
                'data' => $payout->load([
                    'driver:id,driver_code,name,employment_type,pay_cycle',
                    'rental:id,rental_code,vehicle_id,duration_unit,duration_value',
                ]),
            ], 201);
        });
    }

    public function generatePeriodic(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'driver_id' => ['required', 'exists:drivers,id'],
            'period_start' => ['required', 'date'],
            'period_end' => ['required', 'date', 'after_or_equal:period_start'],
            'overtime_hours' => ['nullable', 'numeric', 'min:0'],
            'bonus_amount' => ['nullable', 'numeric', 'min:0'],
            'reimbursement_amount' => ['nullable', 'numeric', 'min:0'],
            'deductions_amount' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $driver = Driver::findOrFail($validated['driver_id']);
        if ($driver->employment_type !== 'permanent') {
            return response()->json([
                'message' => 'Gaji periodik hanya untuk supir tetap (permanent). Gunakan settlement per trip untuk supir non-tetap.',
            ], 422);
        }

        $baseSalary = (float) $driver->base_salary;
        $overtimeHours = (float) ($validated['overtime_hours'] ?? 0);
        $overtimeAmount = round($overtimeHours * (float) $driver->overtime_rate_per_hour, 2);
        $bonus = (float) ($validated['bonus_amount'] ?? 0);
        $reimbursement = (float) ($validated['reimbursement_amount'] ?? 0);
        $deductions = (float) ($validated['deductions_amount'] ?? 0);
        $netPayout = max(0, round($baseSalary + $overtimeAmount + $bonus + $reimbursement - $deductions, 2));

        $payoutType = $driver->pay_cycle === 'weekly' ? 'weekly_salary' : 'monthly_salary';

        $payout = DriverPayout::create([
            'payout_code' => 'PAY-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
            'driver_id' => $driver->id,
            'rental_id' => null,
            'payout_type' => $payoutType,
            'period_start' => $validated['period_start'],
            'period_end' => $validated['period_end'],
            'base_amount' => $baseSalary,
            'overtime_hours' => $overtimeHours,
            'overtime_amount' => $overtimeAmount,
            'bonus_amount' => $bonus,
            'reimbursement_amount' => $reimbursement,
            'deductions_amount' => $deductions,
            'net_payout' => $netPayout,
            'status' => 'pending',
            'notes' => $validated['notes'] ?? "Gaji {$payoutType} {$driver->name}",
            'created_by' => $request->user()->id,
        ]);

        return response()->json([
            'data' => $payout->load('driver:id,driver_code,name,employment_type,pay_cycle'),
        ], 201);
    }

    public function pay(Request $request, DriverPayout $payout): JsonResponse
    {
        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $payout, $validated) {
            $locked = DriverPayout::with(['driver', 'rental'])->whereKey($payout->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === 'paid') {
                return response()->json(['data' => $locked]);
            }

            $locked->update([
                'status' => 'paid',
                'paid_at' => now(),
                'paid_by' => $request->user()->id,
                'notes' => $validated['notes'] ?? $locked->notes,
            ]);

            if ((float) $locked->net_payout > 0) {
                FinancialTransaction::create([
                    'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'type' => 'expense',
                    'category' => $locked->payout_type === 'per_trip' ? 'driver_trip_fee' : 'driver_payroll',
                    'amount' => $locked->net_payout,
                    'vehicle_id' => $locked->rental?->vehicle_id,
                    'rental_id' => $locked->rental_id,
                    'bank_account_info_encrypted' => $locked->driver?->bank_account_info_encrypted,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'approved_by' => $request->user()->id,
                    'notes' => "Pembayaran {$locked->payout_code} untuk {$locked->driver?->name}",
                    'transaction_date' => now(),
                    'created_by' => $request->user()->id,
                ]);
            }

            AuditLogger::log(
                action: 'DRIVER_PAYOUT_PAID',
                reason: "Paid driver payout {$locked->payout_code}",
                userId: $request->user()->id,
                vehicleId: $locked->rental?->vehicle_id,
                after: [
                    'payout_code' => $locked->payout_code,
                    'payout_type' => $locked->payout_type,
                    'net_payout' => (float) $locked->net_payout,
                ],
                request: $request,
            );

            return response()->json([
                'data' => $locked->fresh()->load([
                    'driver:id,driver_code,name,employment_type,pay_cycle',
                    'rental:id,rental_code,vehicle_id,duration_unit,duration_value',
                ]),
            ]);
        });
    }
}
