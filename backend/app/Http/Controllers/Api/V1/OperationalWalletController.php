<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DriverTripAdvance;
use App\Models\OperationalWallet;
use App\Models\WalletTopup;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class OperationalWalletController extends Controller
{
    public function index(): JsonResponse
    {
        if (DB::getDriverName() === 'pgsql') {
            $row = DB::selectOne("
                SELECT COALESCE((
                    SELECT json_agg(w_out)
                    FROM (
                        SELECT w.id, w.wallet_code, w.type, w.name, w.card_or_account_number,
                            w.vehicle_id, w.current_balance::float8 AS current_balance,
                            w.is_active, w.created_at, w.updated_at,
                            CASE WHEN v.id IS NOT NULL THEN json_build_object(
                                'id', v.id,
                                'plate_number', v.plate_number,
                                'brand', v.brand,
                                'model', v.model
                            ) ELSE NULL END AS vehicle,
                            COALESCE((
                                SELECT json_agg(wt_out)
                                FROM (
                                    SELECT wt.*
                                    FROM wallet_topups wt
                                    WHERE wt.wallet_id = w.id
                                    ORDER BY wt.created_at DESC
                                    LIMIT 5
                                ) wt_out
                            ), '[]'::json) AS topups
                        FROM operational_wallets w
                        LEFT JOIN vehicles v ON v.id = w.vehicle_id
                        ORDER BY w.type ASC, w.wallet_code ASC
                    ) w_out
                ), '[]'::json) AS data
            ");

            return response()->json(['data' => json_decode($row->data, true)]);
        }

        $wallets = OperationalWallet::with([
            'vehicle:id,plate_number,brand,model',
            'topups' => fn ($q) => $q->latest()->limit(5),
        ])->orderBy('type')->orderBy('wallet_code')->get();

        return response()->json(['data' => $wallets]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'wallet_code' => ['required', 'string', 'max:40', 'unique:operational_wallets,wallet_code'],
            'type' => ['required', Rule::in(['cash_box', 'e_toll_card', 'mypertamina'])],
            'name' => ['required', 'string', 'max:100'],
            'card_or_account_number' => ['nullable', 'string', 'max:60'],
            'vehicle_id' => ['nullable', 'exists:vehicles,id'],
            'current_balance' => ['nullable', 'numeric', 'min:0'],
        ]);

        $wallet = OperationalWallet::create([
            'wallet_code' => $validated['wallet_code'],
            'type' => $validated['type'],
            'name' => $validated['name'],
            'card_or_account_number' => $validated['card_or_account_number'] ?? null,
            'vehicle_id' => $validated['vehicle_id'] ?? null,
            'current_balance' => $validated['current_balance'] ?? 0,
            'is_active' => true,
        ]);

        AuditLogger::log(
            action: 'OPERATIONAL_WALLET_CREATED',
            reason: "Created {$wallet->type} wallet {$wallet->wallet_code}",
            userId: $request->user()->id,
            vehicleId: $wallet->vehicle_id,
            after: $wallet->toArray(),
            request: $request,
        );

        return response()->json(['data' => $wallet->load('vehicle:id,plate_number,brand,model')], 201);
    }

    public function update(Request $request, OperationalWallet $wallet): JsonResponse
    {
        $validated = $request->validate([
            'wallet_code' => ['sometimes', 'required', 'string', 'max:40', Rule::unique('operational_wallets', 'wallet_code')->ignore($wallet->id)],
            'type' => ['sometimes', 'required', Rule::in(['cash_box', 'e_toll_card', 'mypertamina'])],
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'card_or_account_number' => ['nullable', 'string', 'max:60'],
            'vehicle_id' => ['nullable', 'exists:vehicles,id'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        return DB::transaction(function () use ($request, $wallet, $validated) {
            $locked = OperationalWallet::whereKey($wallet->id)->lockForUpdate()->firstOrFail();

            if (array_key_exists('is_active', $validated) && ! $validated['is_active']) {
                $inActiveAdvance = DriverTripAdvance::whereIn('status', ['issued', 'in_progress'])
                    ->where(function ($q) use ($locked) {
                        $q->where('cash_wallet_id', $locked->id)
                            ->orWhere('etoll_wallet_id', $locked->id)
                            ->orWhere('fuel_wallet_id', $locked->id);
                    })
                    ->exists();
                if ($inActiveAdvance) {
                    return response()->json([
                        'message' => "Dompet {$locked->wallet_code} masih dipakai oleh Uang Jalan trip aktif.",
                    ], 422);
                }
            }

            $before = $locked->only(['wallet_code', 'type', 'name', 'card_or_account_number', 'vehicle_id', 'is_active']);
            $locked->update($validated);
            $fresh = $locked->fresh()->load('vehicle:id,plate_number,brand,model');

            AuditLogger::log(
                action: 'OPERATIONAL_WALLET_UPDATED',
                reason: "Updated wallet {$fresh->wallet_code}",
                userId: $request->user()->id,
                vehicleId: $fresh->vehicle_id,
                before: $before,
                after: $fresh->only(['wallet_code', 'type', 'name', 'card_or_account_number', 'vehicle_id', 'is_active']),
                request: $request,
            );

            return response()->json(['data' => $fresh]);
        });
    }

    public function topUp(Request $request, OperationalWallet $wallet): JsonResponse
    {
        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'min:1'],
            'source_account' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:500'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
        ]);

        if (! empty($validated['idempotency_key'])) {
            $existing = WalletTopup::where('idempotency_key', $validated['idempotency_key'])->first();
            if ($existing) {
                return response()->json([
                    'data' => $wallet->fresh()->load('vehicle:id,plate_number,brand,model'),
                    'topup' => $existing,
                    'deduplicated' => true,
                ]);
            }
        }

        return DB::transaction(function () use ($request, $wallet, $validated) {
            $locked = OperationalWallet::whereKey($wallet->id)->lockForUpdate()->firstOrFail();
            if (! $locked->is_active) {
                return response()->json([
                    'message' => "Dompet {$locked->wallet_code} berstatus NONAKTIF dan tidak dapat di-top-up.",
                ], 422);
            }
            $before = ['current_balance' => (float) $locked->current_balance];

            $locked->increment('current_balance', $validated['amount']);

            $topup = WalletTopup::create([
                'wallet_id' => $locked->id,
                'amount' => $validated['amount'],
                'source_account' => $validated['source_account'] ?? 'Kas/Bank Perusahaan',
                'idempotency_key' => $validated['idempotency_key'] ?? null,
                'notes' => $validated['notes'] ?? "Top-up {$locked->name}",
                'created_by' => $request->user()->id,
            ]);

            $fresh = $locked->fresh()->load('vehicle:id,plate_number,brand,model');

            AuditLogger::log(
                action: 'OPERATIONAL_WALLET_TOPPED_UP',
                reason: $topup->notes ?? "Top-up {$locked->wallet_code}",
                userId: $request->user()->id,
                vehicleId: $locked->vehicle_id,
                before: $before,
                after: ['current_balance' => (float) $fresh->current_balance, 'amount' => (float) $validated['amount']],
                request: $request,
            );

            return response()->json([
                'data' => $fresh,
                'topup' => $topup,
            ], 201);
        });
    }
}
