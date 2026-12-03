<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\FinancialTransaction;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\Vehicle;
use App\Models\VehicleInspection;
use App\Models\VehicleStatusLog;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class GarageMaintenanceController extends Controller
{
    public function queue(): JsonResponse
    {
        if (DB::getDriverName() === 'pgsql') {
            $row = DB::selectOne("
                SELECT json_build_object(
                    'in_garage_vehicles', COALESCE((
                        SELECT json_agg(v_row)
                        FROM (
                            SELECT v.*, (
                                SELECT COUNT(*)::int FROM maintenance_work_orders m
                                WHERE m.vehicle_id = v.id AND m.status IN ('open', 'in_progress')
                            ) AS open_work_orders_count
                            FROM vehicles v
                            WHERE v.status = ? AND v.deleted_at IS NULL
                            ORDER BY v.plate_number
                        ) v_row
                    ), '[]'::json),
                    'inspections', COALESCE((
                        SELECT json_agg(ins_row)
                        FROM (
                            SELECT ins.*,
                                json_build_object('id', v.id, 'plate_number', v.plate_number, 'brand', v.brand, 'model', v.model) AS vehicle,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) ELSE NULL END AS inspector
                            FROM vehicle_inspections ins
                            JOIN vehicles v ON v.id = ins.vehicle_id
                            LEFT JOIN users u ON u.id = ins.inspector_id
                            ORDER BY ins.created_at DESC
                            LIMIT 30
                        ) ins_row
                    ), '[]'::json),
                    'work_orders', COALESCE((
                        SELECT json_agg(wo_row)
                        FROM (
                            SELECT wo.*,
                                json_build_object('id', v.id, 'plate_number', v.plate_number, 'brand', v.brand, 'model', v.model) AS vehicle,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) ELSE NULL END AS creator,
                                CASE WHEN uc.id IS NOT NULL THEN json_build_object('id', uc.id, 'name', uc.name) ELSE NULL END AS completer
                            FROM maintenance_work_orders wo
                            JOIN vehicles v ON v.id = wo.vehicle_id
                            LEFT JOIN users u ON u.id = wo.created_by
                            LEFT JOIN users uc ON uc.id = wo.completed_by
                            ORDER BY wo.created_at DESC
                            LIMIT 50
                        ) wo_row
                    ), '[]'::json)
                ) AS payload
            ", [Vehicle::STATUS_IN_GARAGE]);

            return response()->json(json_decode($row->payload, true));
        }

        $inGarageVehicles = Vehicle::where('status', Vehicle::STATUS_IN_GARAGE)
            ->withCount(['workOrders as open_work_orders_count' => fn ($q) => $q->whereIn('status', ['open', 'in_progress'])])
            ->orderBy('plate_number')
            ->get();

        $inspections = VehicleInspection::with(['vehicle:id,plate_number,brand,model', 'inspector:id,name'])
            ->latest()
            ->limit(30)
            ->get();

        $workOrders = MaintenanceWorkOrder::with(['vehicle:id,plate_number,brand,model', 'creator:id,name', 'completer:id,name'])
            ->latest()
            ->limit(50)
            ->get();

        return response()->json([
            'in_garage_vehicles' => $inGarageVehicles,
            'inspections' => $inspections,
            'work_orders' => $workOrders,
        ]);
    }

    public function storeInspection(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'vehicle_id' => ['required', 'exists:vehicles,id'],
            'type' => ['required', Rule::in(['pre_rental', 'post_rental', 'periodic'])],
            'odometer' => ['required', 'integer', 'min:0'],
            'fuel_level_percent' => ['required', 'integer', 'between:0,100'],
            'exterior_ok' => ['required', 'boolean'],
            'interior_ok' => ['required', 'boolean'],
            'tires_ok' => ['required', 'boolean'],
            'lights_ok' => ['required', 'boolean'],
            'result' => ['required', Rule::in(['pass', 'needs_repair'])],
            'inspected_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'photos' => ['nullable', 'array'],
            'photos.*' => ['string', 'max:500'],
            'auto_release' => ['boolean'],
            'work_order_title' => ['nullable', 'string', 'max:150'],
            'estimated_cost' => ['nullable', 'numeric', 'min:0'],
        ]);

        return DB::transaction(function () use ($request, $validated) {
            $vehicle = Vehicle::whereKey($validated['vehicle_id'])->lockForUpdate()->firstOrFail();

            $activeRentalId = Rental::where('vehicle_id', $vehicle->id)
                ->latest()
                ->value('id');

            $inspection = VehicleInspection::create([
                'inspection_code' => 'INS-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'vehicle_id' => $vehicle->id,
                'rental_id' => $activeRentalId,
                'inspector_id' => $request->user()->id,
                'type' => $validated['type'],
                'odometer' => $validated['odometer'],
                'fuel_level_percent' => $validated['fuel_level_percent'],
                'exterior_ok' => $validated['exterior_ok'],
                'interior_ok' => $validated['interior_ok'],
                'tires_ok' => $validated['tires_ok'],
                'lights_ok' => $validated['lights_ok'],
                'result' => $validated['result'],
                'inspected_at' => $validated['inspected_at'] ?? now(),
                'notes' => $validated['notes'] ?? null,
                'photos' => $validated['photos'] ?? null,
            ]);

            $vehicle->update(['last_odometer' => max($vehicle->last_odometer, $validated['odometer'])]);

            $createdWorkOrder = null;

            if ($validated['result'] === 'needs_repair') {
                if ($vehicle->status === Vehicle::STATUS_AVAILABLE) {
                    $vehicle->update(['status' => Vehicle::STATUS_IN_GARAGE]);
                    VehicleStatusLog::create([
                        'vehicle_id' => $vehicle->id,
                        'previous_status' => Vehicle::STATUS_AVAILABLE,
                        'new_status' => Vehicle::STATUS_IN_GARAGE,
                        'notes' => "Ditahan untuk perbaikan dari inspeksi {$inspection->inspection_code}",
                        'created_by' => $request->user()->id,
                    ]);
                }

                $createdWorkOrder = MaintenanceWorkOrder::create([
                    'work_order_code' => 'WO-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'vehicle_id' => $vehicle->id,
                    'inspection_id' => $inspection->id,
                    'type' => 'repair',
                    'title' => $validated['work_order_title'] ?? "Temuan Inspeksi {$inspection->inspection_code}",
                    'description' => $validated['notes'] ?? 'Memerlukan perbaikan berdasarkan hasil checklist garasi.',
                    'estimated_cost' => $validated['estimated_cost'] ?? 0,
                    'status' => 'open',
                    'created_by' => $request->user()->id,
                ]);
            } elseif (! empty($validated['auto_release']) && $vehicle->status === Vehicle::STATUS_IN_GARAGE) {
                $openOrders = MaintenanceWorkOrder::where('vehicle_id', $vehicle->id)
                    ->whereIn('status', ['open', 'in_progress'])
                    ->count();

                if ($openOrders > 0) {
                    return response()->json([
                        'message' => "Inspeksi tercatat, namun unit masih memiliki {$openOrders} Work Order aktif sehingga tidak dapat dirilis ke Available.",
                        'inspection' => $inspection,
                    ], 422);
                }

                $vehicle->update(['status' => Vehicle::STATUS_AVAILABLE]);
                VehicleStatusLog::create([
                    'vehicle_id' => $vehicle->id,
                    'previous_status' => Vehicle::STATUS_IN_GARAGE,
                    'new_status' => Vehicle::STATUS_AVAILABLE,
                    'notes' => "Lolos inspeksi {$inspection->inspection_code}: " . ($validated['notes'] ?? 'Siap disewa'),
                    'inspection_photos' => $validated['photos'] ?? null,
                    'created_by' => $request->user()->id,
                ]);
            }

            AuditLogger::log(
                action: 'VEHICLE_INSPECTION_RECORDED',
                reason: "Inspection {$inspection->inspection_code} ({$inspection->result})",
                userId: $request->user()->id,
                vehicleId: $vehicle->id,
                after: ['inspection_code' => $inspection->inspection_code, 'result' => $inspection->result],
                request: $request,
            );

            return response()->json([
                'data' => $inspection->load(['vehicle:id,plate_number,brand,model,status', 'inspector:id,name']),
                'work_order' => $createdWorkOrder,
            ], 201);
        });
    }

    public function storeWorkOrder(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'vehicle_id' => ['required', 'exists:vehicles,id'],
            'incident_id' => ['nullable', 'exists:vehicle_incidents,id'],
            'type' => ['required', Rule::in(['routine_service', 'repair', 'incident_repair', 'towing'])],
            'title' => ['required', 'string', 'min:3', 'max:150'],
            'description' => ['nullable', 'string', 'max:2000'],
            'vendor_name' => ['nullable', 'string', 'max:100'],
            'estimated_cost' => ['nullable', 'numeric', 'min:0'],
            'work_date' => ['nullable', 'date'],
        ]);

        return DB::transaction(function () use ($request, $validated) {
            $vehicle = Vehicle::whereKey($validated['vehicle_id'])->lockForUpdate()->firstOrFail();

            if ($vehicle->status === Vehicle::STATUS_AVAILABLE) {
                $vehicle->update(['status' => Vehicle::STATUS_IN_GARAGE]);
                VehicleStatusLog::create([
                    'vehicle_id' => $vehicle->id,
                    'previous_status' => Vehicle::STATUS_AVAILABLE,
                    'new_status' => Vehicle::STATUS_IN_GARAGE,
                    'notes' => "Masuk garasi untuk Work Order: {$validated['title']}",
                    'created_by' => $request->user()->id,
                ]);
            }

            $workOrder = MaintenanceWorkOrder::create([
                'work_order_code' => 'WO-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'vehicle_id' => $vehicle->id,
                'incident_id' => $validated['incident_id'] ?? null,
                'type' => $validated['type'],
                'title' => $validated['title'],
                'description' => $validated['description'] ?? null,
                'vendor_name' => $validated['vendor_name'] ?? null,
                'estimated_cost' => $validated['estimated_cost'] ?? 0,
                'status' => 'open',
                'work_date' => $validated['work_date'] ?? now(),
                'created_by' => $request->user()->id,
            ]);

            AuditLogger::log(
                action: 'WORK_ORDER_CREATED',
                reason: "{$workOrder->work_order_code}: {$workOrder->title}",
                userId: $request->user()->id,
                vehicleId: $vehicle->id,
                after: ['work_order_code' => $workOrder->work_order_code],
                request: $request,
            );

            return response()->json([
                'data' => $workOrder->load(['vehicle:id,plate_number,brand,model', 'creator:id,name']),
            ], 201);
        });
    }

    public function updateWorkOrder(Request $request, MaintenanceWorkOrder $workOrder): JsonResponse
    {
        $validated = $request->validate([
            'type' => ['sometimes', 'required', Rule::in(['routine_service', 'repair', 'incident_repair', 'towing'])],
            'title' => ['sometimes', 'required', 'string', 'min:3', 'max:150'],
            'description' => ['nullable', 'string', 'max:2000'],
            'vendor_name' => ['nullable', 'string', 'max:100'],
            'estimated_cost' => ['nullable', 'numeric', 'min:0'],
        ]);

        return DB::transaction(function () use ($request, $workOrder, $validated) {
            $locked = MaintenanceWorkOrder::whereKey($workOrder->id)->lockForUpdate()->firstOrFail();

            if ($locked->status !== 'open') {
                return response()->json([
                    'message' => 'Hanya Work Order berstatus OPEN yang dapat diedit.',
                ], 422);
            }

            $before = $locked->only(['type', 'title', 'vendor_name', 'estimated_cost', 'description']);
            $locked->update($validated);
            $fresh = $locked->fresh();

            AuditLogger::log(
                action: 'WORK_ORDER_EDITED',
                reason: "Edited Work Order {$fresh->work_order_code}",
                userId: $request->user()->id,
                vehicleId: $fresh->vehicle_id,
                before: $before,
                after: $fresh->only(['type', 'title', 'vendor_name', 'estimated_cost', 'description']),
                request: $request,
            );

            return response()->json([
                'data' => $fresh->load(['vehicle:id,plate_number,brand,model', 'creator:id,name']),
            ]);
        });
    }

    public function updateWorkOrderStatus(Request $request, MaintenanceWorkOrder $workOrder): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', Rule::in(['in_progress', 'completed', 'cancelled'])],
            'actual_cost' => ['nullable', 'numeric', 'min:0'],
            'vendor_name' => ['nullable', 'string', 'max:100'],
            'receipt_photo' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        return DB::transaction(function () use ($request, $workOrder, $validated) {
            $locked = MaintenanceWorkOrder::whereKey($workOrder->id)->lockForUpdate()->firstOrFail();

            if (in_array($locked->status, ['completed', 'cancelled'], true)) {
                return response()->json(['message' => 'Work order is already closed.'], 422);
            }

            $before = ['status' => $locked->status];

            $locked->update([
                'status' => $validated['status'],
                'actual_cost' => $validated['actual_cost'] ?? $locked->actual_cost,
                'vendor_name' => $validated['vendor_name'] ?? $locked->vendor_name,
                'receipt_photo' => $validated['receipt_photo'] ?? $locked->receipt_photo,
                'started_at' => $validated['status'] === 'in_progress'
                    ? ($locked->started_at ?? now())
                    : $locked->started_at,
                'completed_by' => $validated['status'] === 'completed' ? $request->user()->id : null,
                'completed_at' => $validated['status'] === 'completed' ? now() : null,
            ]);

            $pendingTransaction = null;

            // Segregation of Duties: Create pending_approval expense for Finance verification
            if ($validated['status'] === 'completed' && (float) ($locked->actual_cost ?? 0) > 0) {
                $pendingTransaction = FinancialTransaction::create([
                    'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                    'type' => 'expense',
                    'category' => 'maintenance',
                    'amount' => $locked->actual_cost,
                    'vehicle_id' => $locked->vehicle_id,
                    'work_order_id' => $locked->id,
                    'payment_status' => 'pending',
                    'idempotency_key' => 'WO-COMPLETE-' . $locked->work_order_code,
                    'approval_status' => 'pending_approval',
                    'notes' => "Biaya {$locked->work_order_code} ({$locked->title})" . ($locked->vendor_name ? " - {$locked->vendor_name}" : ''),
                    'transaction_date' => now(),
                    'created_by' => $request->user()->id,
                ]);
            }

            AuditLogger::log(
                action: 'WORK_ORDER_UPDATED',
                reason: $validated['notes'] ?? "Work order {$locked->work_order_code} -> {$validated['status']}",
                userId: $request->user()->id,
                vehicleId: $locked->vehicle_id,
                before: $before,
                after: ['status' => $locked->status, 'actual_cost' => $locked->actual_cost],
                request: $request,
            );

            return response()->json([
                'data' => $locked->fresh()->load(['vehicle:id,plate_number,brand,model', 'creator:id,name']),
                'pending_transaction_id' => $pendingTransaction?->id,
            ]);
        });
    }

    public function auditHistory(Vehicle $vehicle): JsonResponse
    {
        if (DB::getDriverName() === 'pgsql') {
            $row = DB::selectOne("
                SELECT json_build_object(
                    'vehicle', (SELECT row_to_json(v) FROM vehicles v WHERE v.id = ?),
                    'inspections', COALESCE((
                        SELECT json_agg(ins_row)
                        FROM (
                            SELECT ins.*,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) ELSE NULL END AS inspector
                            FROM vehicle_inspections ins
                            LEFT JOIN users u ON u.id = ins.inspector_id
                            WHERE ins.vehicle_id = ?
                            ORDER BY ins.created_at DESC
                        ) ins_row
                    ), '[]'::json),
                    'work_orders', COALESCE((
                        SELECT json_agg(wo_row)
                        FROM (
                            SELECT wo.*,
                                CASE WHEN c.id IS NOT NULL THEN json_build_object('id', c.id, 'name', c.name) ELSE NULL END AS creator,
                                CASE WHEN cp.id IS NOT NULL THEN json_build_object('id', cp.id, 'name', cp.name) ELSE NULL END AS completer
                            FROM maintenance_work_orders wo
                            LEFT JOIN users c ON c.id = wo.created_by
                            LEFT JOIN users cp ON cp.id = wo.completed_by
                            WHERE wo.vehicle_id = ?
                            ORDER BY wo.created_at DESC
                        ) wo_row
                    ), '[]'::json),
                    'incidents', COALESCE((
                        SELECT json_agg(inc_row)
                        FROM (
                            SELECT * FROM vehicle_incidents WHERE vehicle_id = ? ORDER BY created_at DESC
                        ) inc_row
                    ), '[]'::json),
                    'status_logs', COALESCE((
                        SELECT json_agg(sl_row)
                        FROM (
                            SELECT sl.*,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) ELSE NULL END AS creator
                            FROM vehicle_status_logs sl
                            LEFT JOIN users u ON u.id = sl.created_by
                            WHERE sl.vehicle_id = ?
                            ORDER BY sl.created_at DESC
                        ) sl_row
                    ), '[]'::json)
                ) AS payload
            ", [$vehicle->id, $vehicle->id, $vehicle->id, $vehicle->id, $vehicle->id]);

            return response()->json(json_decode($row->payload, true));
        }

        return response()->json([
            'vehicle' => $vehicle,
            'inspections' => $vehicle->inspections()->with('inspector:id,name')->latest()->get(),
            'work_orders' => $vehicle->workOrders()->with(['creator:id,name', 'completer:id,name'])->latest()->get(),
            'incidents' => $vehicle->incidents()->latest()->get(),
            'status_logs' => $vehicle->statusLogs()->with('creator:id,name')->latest()->get(),
        ]);
    }
}
