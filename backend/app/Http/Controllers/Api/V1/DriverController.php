<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\DriverResource;
use App\Models\Driver;
use App\Models\DriverTripAdvance;
use App\Models\Rental;
use App\Services\AuditLogger;
use App\Services\DataMasker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class DriverController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        // Prioritize permanent drivers first to optimize fixed-cost utilization
        $drivers = Driver::query()
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('employment_type'), fn ($q) => $q->where('employment_type', $request->string('employment_type')))
            ->orderByRaw("CASE WHEN employment_type = 'permanent' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get();

        return response()->json([
            'data' => DriverResource::collection($drivers),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'driver_code' => ['required', 'string', 'max:30', 'unique:drivers,driver_code'],
            'name' => ['required', 'string', 'max:100'],
            'photo_url' => ['nullable', 'string', 'max:500'],
            'phone' => ['required', 'string', 'max:30'],
            'license_number' => ['required', 'string', 'max:50'],
            'license_type' => ['required', Rule::in(['SIM A', 'SIM B1', 'SIM B2'])],
            'employment_type' => ['required', Rule::in(['permanent', 'freelance'])],
            'pay_cycle' => ['required', Rule::in(['monthly', 'weekly', 'per_trip'])],
            'base_salary' => ['nullable', 'numeric', 'min:0'],
            'trip_rate_daily' => ['nullable', 'numeric', 'min:0'],
            'trip_rate_hourly' => ['nullable', 'numeric', 'min:0'],
            'overtime_rate_per_hour' => ['nullable', 'numeric', 'min:0'],
            'bank_account_info' => ['nullable', 'string', 'max:255'],
        ]);

        $driver = Driver::create([
            'driver_code' => $validated['driver_code'],
            'name' => $validated['name'],
            'photo_url' => $validated['photo_url'] ?? null,
            'phone_masked' => DataMasker::maskPhone($validated['phone']),
            'phone_encrypted' => $validated['phone'],
            'license_number_encrypted' => $validated['license_number'],
            'license_type' => $validated['license_type'],
            'employment_type' => $validated['employment_type'],
            'pay_cycle' => $validated['pay_cycle'],
            'base_salary' => $validated['base_salary'] ?? 0,
            'trip_rate_daily' => $validated['trip_rate_daily'] ?? 0,
            'trip_rate_hourly' => $validated['trip_rate_hourly'] ?? 0,
            'overtime_rate_per_hour' => $validated['overtime_rate_per_hour'] ?? 0,
            'bank_account_info_encrypted' => $validated['bank_account_info'] ?? null,
            'status' => 'available',
        ]);

        AuditLogger::log(
            action: 'DRIVER_CREATED',
            reason: "Registered {$driver->employment_type} driver {$driver->driver_code}",
            userId: $request->user()->id,
            after: ['driver_code' => $driver->driver_code, 'employment_type' => $driver->employment_type],
            request: $request,
        );

        return response()->json([
            'data' => new DriverResource($driver),
        ], 201);
    }

    public function update(Request $request, Driver $driver): JsonResponse
    {
        $validated = $request->validate([
            'driver_code' => ['sometimes', 'required', 'string', 'max:30', Rule::unique('drivers', 'driver_code')->ignore($driver->id)],
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'photo_url' => ['nullable', 'string', 'max:500'],
            'phone' => ['sometimes', 'required', 'string', 'max:30'],
            'license_number' => ['sometimes', 'required', 'string', 'max:50'],
            'license_type' => ['sometimes', 'required', Rule::in(['SIM A', 'SIM B1', 'SIM B2'])],
            'status' => ['nullable', Rule::in(['available', 'on_duty', 'on_leave', 'inactive'])],
            'employment_type' => ['nullable', Rule::in(['permanent', 'freelance'])],
            'pay_cycle' => ['nullable', Rule::in(['monthly', 'weekly', 'per_trip'])],
            'base_salary' => ['nullable', 'numeric', 'min:0'],
            'trip_rate_daily' => ['nullable', 'numeric', 'min:0'],
            'trip_rate_hourly' => ['nullable', 'numeric', 'min:0'],
            'overtime_rate_per_hour' => ['nullable', 'numeric', 'min:0'],
            'bank_account_info' => ['nullable', 'string', 'max:255'],
        ]);

        return DB::transaction(function () use ($request, $driver, $validated) {
            $locked = Driver::whereKey($driver->id)->lockForUpdate()->firstOrFail();

            if (
                isset($validated['status'])
                && in_array($validated['status'], ['on_leave', 'inactive'], true)
                && ($locked->status === 'on_duty' || Rental::where('driver_id', $locked->id)->whereIn('status', ['active', 'overdue'])->exists())
            ) {
                return response()->json([
                    'message' => "Supir {$locked->name} sedang bertugas pada kontrak aktif sehingga status belum dapat diubah ke {$validated['status']}.",
                ], 422);
            }

            $before = [
                'driver_code' => $locked->driver_code,
                'name' => $locked->name,
                'employment_type' => $locked->employment_type,
                'status' => $locked->status,
            ];

            $payload = collect($validated)->except(['phone', 'license_number', 'bank_account_info'])->all();
            if (array_key_exists('phone', $validated)) {
                $payload['phone_masked'] = DataMasker::maskPhone($validated['phone']);
                $payload['phone_encrypted'] = $validated['phone'];
            }
            if (array_key_exists('license_number', $validated)) {
                $payload['license_number_encrypted'] = $validated['license_number'];
            }
            if (array_key_exists('bank_account_info', $validated)) {
                $payload['bank_account_info_encrypted'] = $validated['bank_account_info'];
            }

            $locked->update($payload);
            $fresh = $locked->fresh();

            AuditLogger::log(
                action: 'DRIVER_UPDATED',
                reason: "Updated driver {$fresh->driver_code}",
                userId: $request->user()->id,
                before: $before,
                after: [
                    'driver_code' => $fresh->driver_code,
                    'name' => $fresh->name,
                    'employment_type' => $fresh->employment_type,
                    'status' => $fresh->status,
                ],
                request: $request,
            );

            return response()->json([
                'data' => new DriverResource($fresh),
            ]);
        });
    }

    public function destroy(Request $request, Driver $driver): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $driver, $validated) {
            $locked = Driver::whereKey($driver->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === 'on_duty' || Rental::where('driver_id', $locked->id)->whereIn('status', ['active', 'overdue'])->exists()) {
                return response()->json([
                    'message' => "Supir {$locked->name} masih terikat pada kontrak sewa aktif.",
                ], 422);
            }

            $hasOpenAdvances = DriverTripAdvance::where('driver_id', $locked->id)
                ->whereIn('status', ['issued', 'in_progress'])
                ->exists();
            if ($hasOpenAdvances) {
                return response()->json([
                    'message' => "Supir {$locked->name} masih memiliki Uang Jalan yang belum diselesaikan (settled).",
                ], 422);
            }

            $before = ['driver_code' => $locked->driver_code, 'status' => $locked->status];
            $locked->update(['status' => 'inactive']);
            $locked->delete();

            AuditLogger::log(
                action: 'DRIVER_ARCHIVED',
                reason: $validated['reason'] ?? "Archived driver {$locked->driver_code}",
                userId: $request->user()->id,
                before: $before,
                after: ['status' => 'inactive', 'deleted_at' => now()->toIso8601String()],
                request: $request,
            );

            return response()->json([
                'message' => "Supir {$locked->name} berhasil dinonaktifkan & diarsipkan.",
            ]);
        });
    }

    public function archived(): JsonResponse
    {
        $drivers = Driver::onlyTrashed()
            ->orderByDesc('deleted_at')
            ->get();

        return response()->json([
            'data' => DriverResource::collection($drivers),
        ]);
    }

    public function restore(Request $request, int $driver): JsonResponse
    {
        return DB::transaction(function () use ($request, $driver) {
            $locked = Driver::withTrashed()->whereKey($driver)->lockForUpdate()->firstOrFail();

            if (! $locked->trashed()) {
                return response()->json([
                    'message' => "Supir {$locked->name} tidak dalam status terarsip.",
                ], 422);
            }

            $locked->restore();
            $locked->update(['status' => 'available']);

            AuditLogger::log(
                action: 'DRIVER_RESTORED',
                reason: "Restored archived driver {$locked->driver_code}",
                userId: $request->user()->id,
                after: ['driver_code' => $locked->driver_code, 'status' => 'available'],
                request: $request,
            );

            return response()->json([
                'data' => new DriverResource($locked->fresh()),
            ]);
        });
    }
}
