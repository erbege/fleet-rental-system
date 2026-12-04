<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use App\Models\VehicleStatusLog;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class VehicleController extends Controller
{
    public static function maskImeiOnPayload(array $vehicle, bool $canViewImei): array
    {
        if (! $canViewImei) {
            $vehicle['device_imei'] = null;
            $vehicle['backup_device_imei'] = null;
        }

        return $vehicle;
    }

    public function index(Request $request): JsonResponse
    {
        $canViewImei = (bool) $request->user()?->checkPermissionTo('vehicles.view_imei');

        $query = Vehicle::with([
            'ratePlan',
            'activeRental:id,rental_code,vehicle_id,driver_id,customer_name,with_driver,driver_mode,service_package,status',
            'activeRental.driver:id,driver_code,name,photo_url,employment_type,license_type',
            'alerts' => fn ($q) => $q->whereNull('resolved_at')->latest(),
        ])
            ->orderBy('plate_number');

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }

        $items = $query->get()->map(
            fn (Vehicle $v) => self::maskImeiOnPayload($v->toArray(), $canViewImei)
        );

        return response()->json([
            'data' => $items,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'plate_number' => ['required', 'string', 'max:20', 'unique:vehicles,plate_number'],
            'brand' => ['required', 'string', 'max:50'],
            'model' => ['required', 'string', 'max:50'],
            'year' => ['required', 'integer', 'min:1990', 'max:2035'],
            'transmission' => ['required', Rule::in(['manual', 'automatic'])],
            'color' => ['nullable', 'string', 'max:30'],
            'chassis_number' => ['nullable', 'string', 'max:50'],
            'engine_number' => ['nullable', 'string', 'max:50'],
            'stnk_expiry_date' => ['nullable', 'date'],
            'last_odometer' => ['nullable', 'integer', 'min:0'],
            'daily_rate' => ['required', 'numeric', 'min:0'],
            'device_imei' => ['nullable', 'string', 'max:50', 'unique:vehicles,device_imei'],
            'backup_device_imei' => ['nullable', 'string', 'max:50'],
        ]);

        $vehicle = Vehicle::create($validated);

        AuditLogger::log(
            action: 'VEHICLE_CREATED',
            reason: 'New vehicle registered in fleet',
            userId: $request->user()->id,
            vehicleId: $vehicle->id,
            after: $vehicle->toArray(),
            request: $request,
        );

        return response()->json(['data' => $vehicle], 201);
    }

    public function show(Request $request, int $vehicle): JsonResponse
    {
        $canViewImei = (bool) $request->user()?->checkPermissionTo('vehicles.view_imei');

        if (DB::getDriverName() === 'pgsql') {
            $row = DB::selectOne("
                SELECT json_build_object(
                    'id', v.id,
                    'plate_number', v.plate_number,
                    'brand', v.brand,
                    'model', v.model,
                    'year', v.year,
                    'transmission', v.transmission,
                    'color', v.color,
                    'chassis_number', v.chassis_number,
                    'engine_number', v.engine_number,
                    'stnk_expiry_date', v.stnk_expiry_date,
                    'last_odometer', v.last_odometer,
                    'daily_rate', v.daily_rate::float8,
                    'device_imei', v.device_imei,
                    'backup_device_imei', v.backup_device_imei,
                    'status', v.status,
                    'last_latitude', v.last_latitude::float8,
                    'last_longitude', v.last_longitude::float8,
                    'last_speed_kmh', v.last_speed_kmh::float8,
                    'last_seen_at', v.last_seen_at,
                    'engine_cut_off_active', v.engine_cut_off_active,
                    'engine_cut_off_mode', v.engine_cut_off_mode,
                    'created_at', v.created_at,
                    'updated_at', v.updated_at,
                    'status_logs', COALESCE((
                        SELECT json_agg(sl_row)
                        FROM (
                            SELECT sl.* FROM vehicle_status_logs sl
                            WHERE sl.vehicle_id = v.id
                            ORDER BY sl.created_at DESC
                            LIMIT 20
                        ) sl_row
                    ), '[]'::json),
                    'inspections', COALESCE((
                        SELECT json_agg(ins_row)
                        FROM (
                            SELECT ins.*,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) ELSE NULL END AS inspector
                            FROM vehicle_inspections ins
                            LEFT JOIN users u ON u.id = ins.inspector_id
                            WHERE ins.vehicle_id = v.id
                            ORDER BY COALESCE(ins.inspected_at, ins.created_at) DESC
                            LIMIT 15
                        ) ins_row
                    ), '[]'::json),
                    'alerts', COALESCE((
                        SELECT json_agg(al_row)
                        FROM (
                            SELECT a.* FROM vehicle_alerts a
                            WHERE a.vehicle_id = v.id AND a.resolved_at IS NULL
                            ORDER BY a.created_at DESC
                        ) al_row
                    ), '[]'::json)
                ) AS payload
                FROM vehicles v
                WHERE v.id = ? AND v.deleted_at IS NULL
                LIMIT 1
            ", [$vehicle]);

            abort_if(! $row || ! $row->payload, 404);

            $decoded = json_decode($row->payload, true);

            return response()->json([
                'data' => self::maskImeiOnPayload($decoded, $canViewImei),
            ]);
        }

        $record = Vehicle::with([
            'statusLogs' => fn ($q) => $q->latest()->limit(20),
            'inspections' => fn ($q) => $q->with('inspector:id,name')->latest()->limit(15),
            'alerts' => fn ($q) => $q->whereNull('resolved_at')->latest(),
        ])->findOrFail($vehicle);

        return response()->json([
            'data' => self::maskImeiOnPayload($record->toArray(), $canViewImei),
        ]);
    }

    public function transitionStatus(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'new_status' => ['required', Rule::in([
                Vehicle::STATUS_AVAILABLE,
                Vehicle::STATUS_RENTED,
                Vehicle::STATUS_IN_GARAGE,
            ])],
            'notes' => ['nullable', 'string', 'max:1000'],
            'inspection_photos' => ['nullable', 'array'],
            'inspection_photos.*' => ['string', 'max:500'],
            'last_odometer' => ['nullable', 'integer', 'min:0'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $lockedVehicle = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();

            if (! $lockedVehicle->canTransitionTo($validated['new_status'])) {
                return response()->json([
                    'message' => "Invalid status transition from {$lockedVehicle->status} to {$validated['new_status']}.",
                    'current_status' => $lockedVehicle->status,
                ], 422);
            }

            // Gatekeeper rule: block release to available if open/in_progress work orders exist
            if ($lockedVehicle->status === Vehicle::STATUS_IN_GARAGE && $validated['new_status'] === Vehicle::STATUS_AVAILABLE) {
                $openOrders = MaintenanceWorkOrder::where('vehicle_id', $lockedVehicle->id)
                    ->whereIn('status', ['open', 'in_progress'])
                    ->count();

                if ($openOrders > 0) {
                    return response()->json([
                        'message' => "Gatekeeper blocked: unit {$lockedVehicle->plate_number} masih memiliki {$openOrders} Work Order maintenance aktif.",
                    ], 422);
                }
            }

            $previousStatus = $lockedVehicle->status;

            $lockedVehicle->update([
                'status' => $validated['new_status'],
                'last_odometer' => isset($validated['last_odometer'])
                    ? max($lockedVehicle->last_odometer, $validated['last_odometer'])
                    : $lockedVehicle->last_odometer,
            ]);

            $log = VehicleStatusLog::create([
                'vehicle_id' => $lockedVehicle->id,
                'previous_status' => $previousStatus,
                'new_status' => $validated['new_status'],
                'notes' => $validated['notes'] ?? null,
                'inspection_photos' => $validated['inspection_photos'] ?? null,
                'created_by' => $request->user()->id,
            ]);

            AuditLogger::log(
                action: 'VEHICLE_STATUS_CHANGED',
                reason: $validated['notes'] ?? 'Manual status checkpoint',
                userId: $request->user()->id,
                vehicleId: $lockedVehicle->id,
                before: ['status' => $previousStatus],
                after: ['status' => $validated['new_status']],
                request: $request,
            );

            return response()->json([
                'data' => $lockedVehicle->fresh(),
                'log' => $log,
            ]);
        });
    }

    public function logCheckpoint(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'notes' => ['required', 'string', 'min:3', 'max:1000'],
            'inspection_photos' => ['nullable', 'array'],
            'inspection_photos.*' => ['string', 'max:500'],
            'last_odometer' => ['nullable', 'integer', 'min:0'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $lockedVehicle = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();

            if (isset($validated['last_odometer'])) {
                $lockedVehicle->update(['last_odometer' => $validated['last_odometer']]);
            }

            $log = VehicleStatusLog::create([
                'vehicle_id' => $lockedVehicle->id,
                'previous_status' => $lockedVehicle->status,
                'new_status' => $lockedVehicle->status,
                'notes' => $validated['notes'],
                'inspection_photos' => $validated['inspection_photos'] ?? null,
                'created_by' => $request->user()->id,
            ]);

            AuditLogger::log(
                action: 'VEHICLE_CHECKPOINT_LOGGED',
                reason: $validated['notes'],
                userId: $request->user()->id,
                vehicleId: $lockedVehicle->id,
                after: ['status' => $lockedVehicle->status, 'last_odometer' => $lockedVehicle->last_odometer],
                request: $request,
            );

            return response()->json([
                'data' => $lockedVehicle->fresh(),
                'log' => $log,
            ], 201);
        });
    }

    public function update(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'plate_number' => ['sometimes', 'required', 'string', 'max:20', Rule::unique('vehicles', 'plate_number')->ignore($vehicle->id)],
            'brand' => ['sometimes', 'required', 'string', 'max:50'],
            'model' => ['sometimes', 'required', 'string', 'max:50'],
            'year' => ['sometimes', 'required', 'integer', 'min:1990', 'max:2035'],
            'transmission' => ['sometimes', 'required', Rule::in(['manual', 'automatic'])],
            'color' => ['nullable', 'string', 'max:30'],
            'chassis_number' => ['nullable', 'string', 'max:50'],
            'engine_number' => ['nullable', 'string', 'max:50'],
            'stnk_expiry_date' => ['nullable', 'date'],
            'last_odometer' => ['nullable', 'integer', 'min:0'],
            'daily_rate' => ['sometimes', 'required', 'numeric', 'min:0'],
            'device_imei' => ['nullable', 'string', 'max:50', Rule::unique('vehicles', 'device_imei')->ignore($vehicle->id)],
            'backup_device_imei' => ['nullable', 'string', 'max:50'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $locked = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();
            $before = $locked->only(array_keys($validated));

            $locked->update($validated);

            if (array_key_exists('daily_rate', $validated)) {
                VehicleRatePlan::where('vehicle_id', $locked->id)
                    ->update(['daily_rate' => $validated['daily_rate']]);
            }

            AuditLogger::log(
                action: 'VEHICLE_UPDATED',
                reason: "Updated vehicle metadata {$locked->plate_number}",
                userId: $request->user()->id,
                vehicleId: $locked->id,
                before: $before,
                after: $locked->fresh()->only(array_keys($validated)),
                request: $request,
            );

            return response()->json(['data' => $locked->fresh()]);
        });
    }

    public function destroy(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $locked = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === Vehicle::STATUS_RENTED) {
                return response()->json([
                    'message' => "Unit {$locked->plate_number} sedang disewa sehingga tidak dapat diarsipkan.",
                ], 422);
            }

            $hasActiveRental = Rental::where('vehicle_id', $locked->id)
                ->whereIn('status', ['active', 'overdue'])
                ->exists();
            if ($hasActiveRental) {
                return response()->json([
                    'message' => "Unit {$locked->plate_number} masih memiliki kontrak sewa aktif.",
                ], 422);
            }

            $hasOpenWorkOrders = MaintenanceWorkOrder::where('vehicle_id', $locked->id)
                ->whereIn('status', ['open', 'in_progress'])
                ->exists();
            if ($hasOpenWorkOrders) {
                return response()->json([
                    'message' => "Unit {$locked->plate_number} masih memiliki Work Order maintenance aktif.",
                ], 422);
            }

            $before = ['plate_number' => $locked->plate_number, 'status' => $locked->status];
            $locked->delete();

            AuditLogger::log(
                action: 'VEHICLE_ARCHIVED',
                reason: $validated['reason'] ?? "Archived vehicle {$locked->plate_number}",
                userId: $request->user()->id,
                vehicleId: $locked->id,
                before: $before,
                after: ['deleted_at' => now()->toIso8601String()],
                request: $request,
            );

            return response()->json([
                'message' => "Unit {$locked->plate_number} berhasil diarsipkan.",
            ]);
        });
    }

    public function archived(): JsonResponse
    {
        $vehicles = Vehicle::onlyTrashed()
            ->orderByDesc('deleted_at')
            ->get();

        return response()->json(['data' => $vehicles]);
    }

    public function restore(Request $request, int $vehicle): JsonResponse
    {
        return DB::transaction(function () use ($request, $vehicle) {
            $locked = Vehicle::withTrashed()->whereKey($vehicle)->lockForUpdate()->firstOrFail();

            if (! $locked->trashed()) {
                return response()->json([
                    'message' => "Unit {$locked->plate_number} tidak dalam status terarsip.",
                ], 422);
            }

            $locked->restore();
            if ($locked->status === Vehicle::STATUS_RENTED) {
                $locked->update(['status' => Vehicle::STATUS_AVAILABLE]);
            }

            AuditLogger::log(
                action: 'VEHICLE_RESTORED',
                reason: "Restored archived vehicle {$locked->plate_number}",
                userId: $request->user()->id,
                vehicleId: $locked->id,
                after: ['plate_number' => $locked->plate_number, 'status' => $locked->status],
                request: $request,
            );

            return response()->json(['data' => $locked->fresh()]);
        });
    }
}
