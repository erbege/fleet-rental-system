<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\FinancialTransaction;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleStatusLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class OfflineSyncController extends Controller
{
    public function push(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'device_id' => ['required', 'string', 'max:100'],
            'synced_at' => ['required', 'date'],
            'mutations' => ['required', 'array', 'min:1'],
            'mutations.*.offline_sync_id' => ['required', 'uuid'],
            'mutations.*.entity' => ['required', 'in:vehicle_status_logs,financial_transactions'],
            'mutations.*.action' => ['required', 'in:CREATE'],
            'mutations.*.client_timestamp' => ['required', 'date'],
            'mutations.*.idempotency_key' => ['nullable', 'string', 'max:100'],
            'mutations.*.data' => ['required', 'array'],
        ]);

        $user = $request->user();
        $canSyncFleet = $user->checkPermissionTo('vehicles.transition');
        $canSyncFinanceDirect = $user->checkPermissionTo('finance.create');
        $canSubmitPendingExpense = $canSyncFinanceDirect || $canSyncFleet;

        foreach ($validated['mutations'] as $mutation) {
            if ($mutation['entity'] === 'vehicle_status_logs' && ! $canSyncFleet) {
                return response()->json([
                    'message' => 'Role Anda tidak memiliki otorisasi untuk sinkronisasi log status armada.',
                ], 403);
            }
            if ($mutation['entity'] === 'financial_transactions') {
                $trxType = $mutation['data']['type'] ?? null;
                if (! $canSubmitPendingExpense || (! $canSyncFinanceDirect && $trxType !== 'expense')) {
                    return response()->json([
                        'message' => 'Role Anda hanya dapat mensinkronkan pengajuan biaya operasional (pending expense).',
                    ], 403);
                }
            }
        }

        $results = [];

        foreach ($validated['mutations'] as $mutation) {
            if ($mutation['entity'] === 'vehicle_status_logs') {
                $results[] = $this->syncVehicleStatusLog($mutation, $user->id);
            } elseif ($mutation['entity'] === 'financial_transactions') {
                $results[] = $this->syncFinancialTransaction($mutation, $user->id, $canSyncFinanceDirect);
            }
        }

        return response()->json([
            'success' => true,
            'processed_at' => now()->toIso8601String(),
            'results' => $results,
        ]);
    }

    private function syncVehicleStatusLog(array $mutation, int $userId): array
    {
        $existing = VehicleStatusLog::where('offline_sync_id', $mutation['offline_sync_id'])->first();
        if ($existing) {
            return [
                'offline_sync_id' => $mutation['offline_sync_id'],
                'status' => 'SUCCESS',
                'server_id' => $existing->id,
                'deduplicated' => true,
            ];
        }

        $data = $mutation['data'];

        return DB::transaction(function () use ($mutation, $data, $userId) {
            $vehicle = Vehicle::whereKey($data['vehicle_id'] ?? 0)->lockForUpdate()->first();
            if (! $vehicle) {
                return [
                    'offline_sync_id' => $mutation['offline_sync_id'],
                    'status' => 'ERROR',
                    'message' => 'Vehicle not found.',
                ];
            }

            // Server-Authoritative State Check (SAD 4.C.2)
            $expectedPrev = $data['previous_status'] ?? null;
            $newStatus = $data['new_status'] ?? null;

            if (($expectedPrev && $vehicle->status !== $expectedPrev) || ! $vehicle->canTransitionTo((string) $newStatus)) {
                return [
                    'offline_sync_id' => $mutation['offline_sync_id'],
                    'status' => 'CONFLICT',
                    'message' => 'Server state conflict detected.',
                    'server_status' => $vehicle->status,
                ];
            }

            $previousStatus = $vehicle->status;
            $vehicle->update(['status' => $newStatus]);

            $log = VehicleStatusLog::create([
                'vehicle_id' => $vehicle->id,
                'previous_status' => $previousStatus,
                'new_status' => $newStatus,
                'notes' => $data['notes'] ?? null,
                'inspection_photos' => $data['inspection_photos'] ?? null,
                'created_by' => $userId,
                'offline_sync_id' => $mutation['offline_sync_id'],
                'client_timestamp' => $mutation['client_timestamp'],
            ]);

            return [
                'offline_sync_id' => $mutation['offline_sync_id'],
                'status' => 'SUCCESS',
                'server_id' => $log->id,
            ];
        });
    }

    private function syncFinancialTransaction(array $mutation, int $userId, bool $canSyncFinanceDirect = false): array
    {
        $idemKey = $mutation['idempotency_key'] ?? $mutation['offline_sync_id'];

        $existing = FinancialTransaction::where('idempotency_key', $idemKey)->first();
        if ($existing) {
            return [
                'offline_sync_id' => $mutation['offline_sync_id'],
                'status' => 'SUCCESS',
                'server_id' => $existing->id,
                'deduplicated' => true,
            ];
        }

        $data = $mutation['data'];

        $trx = FinancialTransaction::create([
            'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
            'type' => $data['type'],
            'category' => $data['category'],
            'amount' => $data['amount'],
            'vehicle_id' => $data['vehicle_id'] ?? null,
            'rental_id' => $data['rental_id'] ?? null,
            'payment_status' => $canSyncFinanceDirect ? ($data['payment_status'] ?? 'paid') : 'pending',
            'idempotency_key' => $idemKey,
            'approval_status' => $canSyncFinanceDirect ? 'approved' : 'pending_approval',
            'notes' => $data['notes'] ?? null,
            'transaction_date' => $mutation['client_timestamp'],
            'created_by' => $userId,
        ]);

        return [
            'offline_sync_id' => $mutation['offline_sync_id'],
            'status' => 'SUCCESS',
            'server_id' => $trx->id,
        ];
    }
}
