<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Driver;
use App\Models\DriverTripAdvance;
use App\Models\DriverTripExpense;
use App\Models\FinancialTransaction;
use App\Models\OperationalWallet;
use App\Models\Rental;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class TripAdvanceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $advances = DriverTripAdvance::with([
            'rental:id,rental_code,vehicle_id,customer_name,status,driver_mode,service_package,start_date,end_date',
            'rental.vehicle:id,plate_number,brand,model',
            'driver:id,driver_code,name,employment_type,pay_cycle',
            'cashWallet:id,wallet_code,name,type,current_balance',
            'etollWallet:id,wallet_code,name,type,current_balance',
            'fuelWallet:id,wallet_code,name,type,current_balance',
            'expenses' => fn ($q) => $q->with('wallet:id,wallet_code,name,type')->latest('incurred_at'),
        ])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('rental_id'), fn ($q) => $q->where('rental_id', $request->integer('rental_id')))
            ->latest()
            ->get();

        return response()->json(['data' => $advances]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'rental_id' => ['required', 'exists:rentals,id'],
            'driver_id' => ['nullable', 'exists:drivers,id'],
            'cash_wallet_id' => ['nullable', 'exists:operational_wallets,id'],
            'etoll_wallet_id' => ['nullable', 'exists:operational_wallets,id'],
            'fuel_wallet_id' => ['nullable', 'exists:operational_wallets,id'],
            'estimated_distance_km' => ['nullable', 'integer', 'min:0', 'max:50000'],
            'route_summary' => ['nullable', 'string', 'max:255'],
            'cash_advance_amount' => ['nullable', 'numeric', 'min:0'],
            'etoll_allocated_amount' => ['nullable', 'numeric', 'min:0'],
            'fuel_allocated_amount' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:500'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
        ]);

        if (! empty($validated['idempotency_key'])) {
            $existing = DriverTripAdvance::where('idempotency_key', $validated['idempotency_key'])
                ->with(['rental.vehicle:id,plate_number,brand,model', 'driver:id,driver_code,name,employment_type', 'cashWallet', 'etollWallet', 'fuelWallet', 'expenses'])
                ->first();
            if ($existing) {
                return response()->json(['data' => $existing, 'deduplicated' => true]);
            }
        }

        return DB::transaction(function () use ($request, $validated) {
            $rental = Rental::whereKey($validated['rental_id'])->lockForUpdate()->firstOrFail();
            $driverId = $validated['driver_id'] ?? $rental->driver_id;

            if (! $driverId) {
                return response()->json([
                    'message' => 'Rental ini belum memiliki supir. Pilih driver_id terlebih dahulu.',
                ], 422);
            }

            Driver::findOrFail($driverId);

            $cashAdvance = (float) ($validated['cash_advance_amount'] ?? 0);
            $cashWallet = null;

            if ($cashAdvance > 0) {
                $cashWallet = ! empty($validated['cash_wallet_id'])
                    ? OperationalWallet::whereKey($validated['cash_wallet_id'])->lockForUpdate()->firstOrFail()
                    : OperationalWallet::where('type', 'cash_box')->where('is_active', true)->lockForUpdate()->first();

                if (! $cashWallet || $cashWallet->type !== 'cash_box') {
                    return response()->json(['message' => 'Dompet Kas Operasional (cash_box) tidak ditemukan.'], 422);
                }

                if ((float) $cashWallet->current_balance < $cashAdvance) {
                    return response()->json([
                        'message' => "Saldo {$cashWallet->name} tidak mencukupi (tersedia Rp " . number_format((float) $cashWallet->current_balance, 0, ',', '.') . ').',
                    ], 422);
                }

                $cashWallet->decrement('current_balance', $cashAdvance);
            } elseif (! empty($validated['cash_wallet_id'])) {
                $cashWallet = OperationalWallet::findOrFail($validated['cash_wallet_id']);
            }

            if (! empty($validated['etoll_wallet_id'])) {
                $etollWallet = OperationalWallet::findOrFail($validated['etoll_wallet_id']);
                if ($etollWallet->type !== 'e_toll_card') {
                    return response()->json(['message' => 'Wallet e-Toll harus bertipe e_toll_card.'], 422);
                }
            }

            if (! empty($validated['fuel_wallet_id'])) {
                $fuelWallet = OperationalWallet::findOrFail($validated['fuel_wallet_id']);
                if ($fuelWallet->type !== 'mypertamina') {
                    return response()->json(['message' => 'Wallet BBM harus bertipe mypertamina.'], 422);
                }
            }

            $advance = DriverTripAdvance::create([
                'advance_code' => 'ADV-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'rental_id' => $rental->id,
                'driver_id' => $driverId,
                'cash_wallet_id' => $cashWallet?->id,
                'etoll_wallet_id' => $validated['etoll_wallet_id'] ?? null,
                'fuel_wallet_id' => $validated['fuel_wallet_id'] ?? null,
                'estimated_distance_km' => (int) ($validated['estimated_distance_km'] ?? 0),
                'route_summary' => $validated['route_summary'] ?? $rental->route_notes,
                'cash_advance_amount' => $cashAdvance,
                'etoll_allocated_amount' => (float) ($validated['etoll_allocated_amount'] ?? 0),
                'fuel_allocated_amount' => (float) ($validated['fuel_allocated_amount'] ?? 0),
                'status' => 'issued',
                'idempotency_key' => $validated['idempotency_key'] ?? null,
                'issued_by' => $request->user()->id,
                'notes' => $validated['notes'] ?? null,
            ]);

            AuditLogger::log(
                action: 'TRIP_ADVANCE_ISSUED',
                reason: "Issued trip advance {$advance->advance_code} for {$rental->rental_code}",
                userId: $request->user()->id,
                vehicleId: $rental->vehicle_id,
                after: [
                    'advance_code' => $advance->advance_code,
                    'cash_advance_amount' => $cashAdvance,
                    'etoll_wallet_id' => $advance->etoll_wallet_id,
                    'fuel_wallet_id' => $advance->fuel_wallet_id,
                ],
                request: $request,
            );

            return response()->json([
                'data' => $advance->load([
                    'rental:id,rental_code,vehicle_id,customer_name,status,driver_mode,service_package',
                    'rental.vehicle:id,plate_number,brand,model',
                    'driver:id,driver_code,name,employment_type,pay_cycle',
                    'cashWallet:id,wallet_code,name,type,current_balance',
                    'etollWallet:id,wallet_code,name,type,current_balance',
                    'fuelWallet:id,wallet_code,name,type,current_balance',
                    'expenses',
                ]),
            ], 201);
        });
    }

    public function recordExpense(Request $request, DriverTripAdvance $advance): JsonResponse
    {
        $validated = $request->validate([
            'category' => ['required', Rule::in(['toll', 'parking', 'fuel', 'driver_meal', 'lodging', 'other'])],
            'payment_instrument' => ['required', Rule::in(['cash_advance', 'e_toll', 'mypertamina', 'driver_personal'])],
            'wallet_id' => ['nullable', 'exists:operational_wallets,id'],
            'amount' => ['required', 'numeric', 'min:1'],
            'receipt_reference' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:255'],
            'incurred_at' => ['nullable', 'date'],
        ]);

        return DB::transaction(function () use ($request, $advance, $validated) {
            $lockedAdvance = DriverTripAdvance::whereKey($advance->id)->lockForUpdate()->firstOrFail();

            if ($lockedAdvance->status === 'settled') {
                return response()->json(['message' => 'Uang jalan ini sudah diselesaikan (settled).'], 422);
            }

            $amount = (float) $validated['amount'];
            $instrument = $validated['payment_instrument'];
            $walletId = null;

            if ($instrument === 'e_toll') {
                $targetId = $validated['wallet_id'] ?? $lockedAdvance->etoll_wallet_id;
                if (! $targetId) {
                    return response()->json(['message' => 'Pilih kartu e-Toll terlebih dahulu.'], 422);
                }
                $wallet = OperationalWallet::whereKey($targetId)->lockForUpdate()->firstOrFail();
                if ($wallet->type !== 'e_toll_card') {
                    return response()->json(['message' => 'Wallet bukan kartu e-Toll.'], 422);
                }
                if ((float) $wallet->current_balance < $amount) {
                    return response()->json(['message' => "Saldo {$wallet->name} tidak mencukupi."], 422);
                }
                $wallet->decrement('current_balance', $amount);
                $lockedAdvance->increment('total_etoll_spent', $amount);
                $walletId = $wallet->id;
            } elseif ($instrument === 'mypertamina') {
                $targetId = $validated['wallet_id'] ?? $lockedAdvance->fuel_wallet_id;
                if (! $targetId) {
                    return response()->json(['message' => 'Pilih akun MyPertamina terlebih dahulu.'], 422);
                }
                $wallet = OperationalWallet::whereKey($targetId)->lockForUpdate()->firstOrFail();
                if ($wallet->type !== 'mypertamina') {
                    return response()->json(['message' => 'Wallet bukan akun MyPertamina.'], 422);
                }
                if ((float) $wallet->current_balance < $amount) {
                    return response()->json(['message' => "Saldo {$wallet->name} tidak mencukupi."], 422);
                }
                $wallet->decrement('current_balance', $amount);
                $lockedAdvance->increment('total_fuel_spent', $amount);
                $walletId = $wallet->id;
            } else {
                $lockedAdvance->increment('total_cash_spent', $amount);
            }

            if ($lockedAdvance->status === 'issued') {
                $lockedAdvance->update(['status' => 'in_progress']);
            }

            $expense = DriverTripExpense::create([
                'trip_advance_id' => $lockedAdvance->id,
                'rental_id' => $lockedAdvance->rental_id,
                'driver_id' => $lockedAdvance->driver_id,
                'category' => $validated['category'],
                'payment_instrument' => $instrument,
                'wallet_id' => $walletId,
                'amount' => $amount,
                'receipt_reference' => $validated['receipt_reference'] ?? null,
                'notes' => $validated['notes'] ?? null,
                'incurred_at' => $validated['incurred_at'] ?? now(),
                'recorded_by' => $request->user()->id,
            ]);

            AuditLogger::log(
                action: 'TRIP_EXPENSE_RECORDED',
                reason: "Recorded {$validated['category']} expense via {$instrument} on {$lockedAdvance->advance_code}",
                userId: $request->user()->id,
                vehicleId: $lockedAdvance->rental?->vehicle_id,
                after: ['amount' => $amount, 'instrument' => $instrument, 'wallet_id' => $walletId],
                request: $request,
            );

            return response()->json([
                'data' => $lockedAdvance->fresh()->load([
                    'rental:id,rental_code,vehicle_id,customer_name,status,driver_mode,service_package',
                    'rental.vehicle:id,plate_number,brand,model',
                    'driver:id,driver_code,name,employment_type,pay_cycle',
                    'cashWallet:id,wallet_code,name,type,current_balance',
                    'etollWallet:id,wallet_code,name,type,current_balance',
                    'fuelWallet:id,wallet_code,name,type,current_balance',
                    'expenses.wallet:id,wallet_code,name,type',
                ]),
                'expense' => $expense,
            ], 201);
        });
    }

    public function settle(Request $request, DriverTripAdvance $advance): JsonResponse
    {
        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $advance, $validated) {
            $lockedAdvance = DriverTripAdvance::whereKey($advance->id)->lockForUpdate()->firstOrFail();

            if ($lockedAdvance->status === 'settled') {
                return response()->json(['message' => 'Uang jalan sudah diselesaikan sebelumnya.'], 422);
            }

            $cashAdvanceSpent = (float) $lockedAdvance->expenses()
                ->where('payment_instrument', 'cash_advance')
                ->sum('amount');
            $personalSpent = (float) $lockedAdvance->expenses()
                ->where('payment_instrument', 'driver_personal')
                ->sum('amount');
            $etollSpent = (float) $lockedAdvance->expenses()
                ->where('payment_instrument', 'e_toll')
                ->sum('amount');
            $fuelSpent = (float) $lockedAdvance->expenses()
                ->where('payment_instrument', 'mypertamina')
                ->sum('amount');

            $totalCashAndPersonal = round($cashAdvanceSpent + $personalSpent, 2);
            $netCashDiff = round((float) $lockedAdvance->cash_advance_amount - $totalCashAndPersonal, 2);
            $returned = $netCashDiff > 0 ? $netCashDiff : 0.0;
            $reimbursed = $netCashDiff < 0 ? abs($netCashDiff) : 0.0;

            if ($returned > 0 || $reimbursed > 0) {
                $cashWallet = $lockedAdvance->cash_wallet_id
                    ? OperationalWallet::whereKey($lockedAdvance->cash_wallet_id)->lockForUpdate()->first()
                    : OperationalWallet::where('type', 'cash_box')->where('is_active', true)->lockForUpdate()->first();

                if ($returned > 0 && $cashWallet) {
                    $cashWallet->increment('current_balance', $returned);
                }
                if ($reimbursed > 0) {
                    if (! $cashWallet || (float) $cashWallet->current_balance < $reimbursed) {
                        return response()->json([
                            'message' => 'Saldo cash_box tidak cukup untuk membayar reimburse kekurangan uang jalan.',
                        ], 422);
                    }
                    $cashWallet->decrement('current_balance', $reimbursed);
                }
            }

            $lockedAdvance->update([
                'total_cash_spent' => $totalCashAndPersonal,
                'total_etoll_spent' => $etollSpent,
                'total_fuel_spent' => $fuelSpent,
                'cash_returned_amount' => $returned,
                'cash_reimbursed_amount' => $reimbursed,
                'status' => 'settled',
                'settled_by' => $request->user()->id,
                'settled_at' => now(),
                'notes' => $validated['notes'] ?? $lockedAdvance->notes,
            ]);

            $totalOperationalExpenses = round($totalCashAndPersonal + $etollSpent + $fuelSpent, 2);
            if ($totalOperationalExpenses > 0) {
                $rental = $lockedAdvance->rental;
                FinancialTransaction::create([
                    'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'type' => 'expense',
                    'category' => 'trip_operational_expense',
                    'amount' => $totalOperationalExpenses,
                    'vehicle_id' => $rental?->vehicle_id,
                    'rental_id' => $lockedAdvance->rental_id,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'approved_by' => $request->user()->id,
                    'notes' => "Pertanggungjawaban {$lockedAdvance->advance_code} (Tunai: {$totalCashAndPersonal}, e-Toll: {$etollSpent}, BBM: {$fuelSpent})",
                    'transaction_date' => now(),
                    'created_by' => $request->user()->id,
                ]);
            }

            AuditLogger::log(
                action: 'TRIP_ADVANCE_SETTLED',
                reason: "Settled trip advance {$lockedAdvance->advance_code}",
                userId: $request->user()->id,
                vehicleId: $lockedAdvance->rental?->vehicle_id,
                after: [
                    'returned_cash' => $returned,
                    'reimbursed_cash' => $reimbursed,
                    'total_expense_posted' => $totalOperationalExpenses,
                ],
                request: $request,
            );

            return response()->json([
                'data' => $lockedAdvance->fresh()->load([
                    'rental:id,rental_code,vehicle_id,customer_name,status,driver_mode,service_package',
                    'rental.vehicle:id,plate_number,brand,model',
                    'driver:id,driver_code,name,employment_type,pay_cycle',
                    'cashWallet:id,wallet_code,name,type,current_balance',
                    'etollWallet:id,wallet_code,name,type,current_balance',
                    'fuelWallet:id,wallet_code,name,type,current_balance',
                    'expenses.wallet:id,wallet_code,name,type',
                ]),
            ]);
        });
    }
}
