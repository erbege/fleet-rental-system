<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\FinancialTransactionResource;
use App\Http\Resources\RentalResource;
use App\Models\FinancialTransaction;
use App\Models\Geofence;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleIncident;
use App\Services\DataMasker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    /**
     * Consolidated initial load payload. On PostgreSQL/Supabase this runs in ONE SQL round-trip
     * via json_build_object() to avoid remote network RTT amplification.
     */
    public function bootstrap(Request $request): JsonResponse
    {
        $startedAt = microtime(true);
        $user = $request->user();
        $user->loadMissing('roles');

        $canViewGeofences = $user->checkPermissionTo('geofences.manage');
        $canViewImei = $user->checkPermissionTo('vehicles.view_imei');
        $canViewFinance = $user->checkPermissionTo('finance.view');
        $canViewSensitive = $user->checkPermissionTo('rentals.view_pii');
        $canViewFinancial = $user->checkPermissionTo('rentals.view_financial');

        if (DB::getDriverName() === 'pgsql') {
            return $this->bootstrapPgsql(
                $canViewGeofences,
                $canViewImei,
                $canViewFinance,
                $canViewSensitive,
                $canViewFinancial,
                $startedAt,
            );
        }

        $vehicles = Vehicle::with([
            'ratePlan',
            'activeRental:id,rental_code,vehicle_id,driver_id,customer_name,with_driver,driver_mode,service_package,status',
            'activeRental.driver:id,driver_code,name,photo_url,employment_type,license_type',
            'alerts' => fn ($q) => $q->whereNull('resolved_at')->latest(),
        ])->orderBy('plate_number')->get()->map(
            fn (Vehicle $v) => VehicleController::maskImeiOnPayload($v->toArray(), $canViewImei)
        );

        $alerts = VehicleAlert::with('vehicle:id,plate_number,brand,model')
            ->whereNull('resolved_at')
            ->latest()
            ->get();

        $incidents = VehicleIncident::with([
            'vehicle:id,plate_number,brand,model,status',
            'rental:id,rental_code,customer_name,status',
            'assignedOfficer:id,name,role',
        ])->latest()->limit(50)->get();

        $rentals = Rental::with([
            'vehicle',
            'pickupGarage',
            'returnGarage',
            'driver',
            'lineItems',
            'invoices',
            'depositMovements',
        ])->latest()->limit(100)->get();

        $geofences = $canViewGeofences ? Geofence::all() : [];

        $report = null;
        $transactions = [];
        if ($canViewFinance) {
            $report = FinanceController::buildProfitLossPayload();
            $transactions = FinancialTransactionResource::collection(
                FinancialTransaction::latest('transaction_date')->limit(100)->get()
            );
        }

        return response()->json([
            'vehicles' => $vehicles,
            'alerts' => $alerts,
            'incidents' => $incidents,
            'rentals' => RentalResource::collection($rentals),
            'geofences' => $geofences,
            'report' => $report,
            'transactions' => $transactions,
            'system_health' => self::collectSystemHealth($startedAt),
        ]);
    }

    /**
     * Lightweight polling payload combining vehicles, alerts, and incidents into 1 HTTP & 1 SQL call.
     */
    public function telemetryTick(Request $request): JsonResponse
    {
        $startedAt = microtime(true);
        $user = $request->user();
        $user->loadMissing('roles');
        $canViewImei = $user->checkPermissionTo('vehicles.view_imei');

        if (DB::getDriverName() === 'pgsql') {
            $row = DB::selectOne("
                SELECT json_build_object(
                    'vehicles', COALESCE((
                        SELECT json_agg(row_to_json(v_out))
                        FROM (
                            SELECT v.id, v.plate_number, v.brand, v.model, v.year, v.transmission,
                                v.color, v.chassis_number, v.engine_number, v.stnk_expiry_date,
                                v.last_odometer, v.daily_rate::float8 AS daily_rate, v.device_imei,
                                v.backup_device_imei, v.status,
                                v.last_latitude::float8 AS last_latitude,
                                v.last_longitude::float8 AS last_longitude,
                                v.last_speed_kmh::float8 AS last_speed_kmh,
                                v.last_seen_at, v.engine_cut_off_active, v.engine_cut_off_mode,
                                (
                                    SELECT row_to_json(ar_out)
                                    FROM (
                                        SELECT r.id, r.rental_code, r.vehicle_id, r.driver_id,
                                            r.customer_name, r.with_driver, r.driver_mode,
                                            r.service_package, r.status,
                                            CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                                'id', d.id,
                                                'driver_code', d.driver_code,
                                                'name', d.name,
                                                'photo_url', d.photo_url,
                                                'employment_type', d.employment_type,
                                                'license_type', d.license_type
                                            ) ELSE NULL END AS driver
                                        FROM rentals r
                                        LEFT JOIN drivers d ON d.id = r.driver_id
                                        WHERE r.vehicle_id = v.id AND r.status IN ('active', 'overdue')
                                        ORDER BY r.id DESC
                                        LIMIT 1
                                    ) ar_out
                                ) AS active_rental,
                                COALESCE((
                                    SELECT json_agg(al_out ORDER BY al_out.created_at DESC)
                                    FROM (
                                        SELECT a.id, a.vehicle_id, a.type, a.severity, a.message,
                                            a.metadata, a.resolved_at, a.created_at
                                        FROM vehicle_alerts a
                                        WHERE a.vehicle_id = v.id AND a.resolved_at IS NULL
                                    ) al_out
                                ), '[]'::json) AS alerts
                            FROM vehicles v
                            WHERE v.deleted_at IS NULL
                            ORDER BY v.plate_number
                        ) v_out
                    ), '[]'::json),
                    'alerts', COALESCE((
                        SELECT json_agg(al_list ORDER BY al_list.created_at DESC)
                        FROM (
                            SELECT a.id, a.vehicle_id, a.type, a.severity, a.message,
                                a.metadata, a.resolved_at, a.created_at,
                                json_build_object(
                                    'id', v.id,
                                    'plate_number', v.plate_number,
                                    'brand', v.brand,
                                    'model', v.model
                                ) AS vehicle
                            FROM vehicle_alerts a
                            JOIN vehicles v ON v.id = a.vehicle_id
                            WHERE a.resolved_at IS NULL
                        ) al_list
                    ), '[]'::json),
                    'incidents', COALESCE((
                        SELECT json_agg(inc_list)
                        FROM (
                            SELECT i.id, i.incident_code, i.vehicle_id, i.rental_id, i.type,
                                i.severity, i.status, i.latitude::float8 AS latitude,
                                i.longitude::float8 AS longitude, i.description, i.evidence_photos,
                                i.insurance_claim_number, i.created_at,
                                json_build_object(
                                    'id', v.id,
                                    'plate_number', v.plate_number,
                                    'brand', v.brand,
                                    'model', v.model,
                                    'status', v.status
                                ) AS vehicle,
                                CASE WHEN r.id IS NOT NULL THEN json_build_object(
                                    'id', r.id,
                                    'rental_code', r.rental_code,
                                    'customer_name', r.customer_name,
                                    'status', r.status
                                ) ELSE NULL END AS rental,
                                CASE WHEN u.id IS NOT NULL THEN json_build_object(
                                    'id', u.id,
                                    'name', u.name,
                                    'role', u.role
                                ) ELSE NULL END AS assigned_officer
                            FROM vehicle_incidents i
                            JOIN vehicles v ON v.id = i.vehicle_id
                            LEFT JOIN rentals r ON r.id = i.rental_id
                            LEFT JOIN users u ON u.id = i.assigned_officer_id
                            ORDER BY i.created_at DESC
                            LIMIT 50
                        ) inc_list
                    ), '[]'::json)
                ) AS payload
            ");

            $payload = json_decode($row->payload, true);
            $payload['vehicles'] = array_map(
                fn (array $v) => VehicleController::maskImeiOnPayload($v, $canViewImei),
                $payload['vehicles'] ?? []
            );
            $payload['system_health'] = self::collectSystemHealth($startedAt);

            return response()->json($payload);
        }

        $vehicles = Vehicle::with([
            'activeRental:id,rental_code,vehicle_id,driver_id,customer_name,with_driver,driver_mode,service_package,status',
            'activeRental.driver:id,driver_code,name,photo_url,employment_type,license_type',
            'alerts' => fn ($q) => $q->whereNull('resolved_at')->latest(),
        ])->orderBy('plate_number')->get()->map(
            fn (Vehicle $v) => VehicleController::maskImeiOnPayload($v->toArray(), $canViewImei)
        );

        $alerts = VehicleAlert::with('vehicle:id,plate_number,brand,model')
            ->whereNull('resolved_at')
            ->latest()
            ->get();

        $incidents = VehicleIncident::with([
            'vehicle:id,plate_number,brand,model,status',
            'rental:id,rental_code,customer_name,status',
            'assignedOfficer:id,name,role',
        ])->latest()->limit(50)->get();

        return response()->json([
            'vehicles' => $vehicles,
            'alerts' => $alerts,
            'incidents' => $incidents,
            'system_health' => self::collectSystemHealth($startedAt),
        ]);
    }

    private function bootstrapPgsql(
        bool $canViewGeofences,
        bool $canViewImei,
        bool $canViewFinance,
        bool $canViewSensitive,
        bool $canViewFinancial,
        float $startedAt,
    ): JsonResponse {
        $row = DB::selectOne("
            SELECT json_build_object(
                'vehicles', COALESCE((
                    SELECT json_agg(row_to_json(v_out))
                    FROM (
                        SELECT v.id, v.plate_number, v.brand, v.model, v.year, v.transmission,
                            v.color, v.chassis_number, v.engine_number, v.stnk_expiry_date,
                            v.last_odometer, v.daily_rate::float8 AS daily_rate, v.device_imei,
                            v.backup_device_imei, v.status,
                            v.last_latitude::float8 AS last_latitude,
                            v.last_longitude::float8 AS last_longitude,
                            v.last_speed_kmh::float8 AS last_speed_kmh,
                            v.last_seen_at, v.engine_cut_off_active, v.engine_cut_off_mode,
                            row_to_json(rp) AS rate_plan,
                            (
                                SELECT row_to_json(ar_out)
                                FROM (
                                    SELECT r.id, r.rental_code, r.vehicle_id, r.driver_id,
                                        r.customer_name, r.with_driver, r.driver_mode,
                                        r.service_package, r.status,
                                        CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                            'id', d.id,
                                            'driver_code', d.driver_code,
                                            'name', d.name,
                                            'photo_url', d.photo_url,
                                            'employment_type', d.employment_type,
                                            'license_type', d.license_type
                                        ) ELSE NULL END AS driver
                                    FROM rentals r
                                    LEFT JOIN drivers d ON d.id = r.driver_id
                                    WHERE r.vehicle_id = v.id AND r.status IN ('active', 'overdue')
                                    ORDER BY r.id DESC
                                    LIMIT 1
                                ) ar_out
                            ) AS active_rental,
                            COALESCE((
                                SELECT json_agg(al_out ORDER BY al_out.created_at DESC)
                                FROM (
                                    SELECT a.id, a.vehicle_id, a.type, a.severity, a.message,
                                        a.metadata, a.resolved_at, a.created_at
                                    FROM vehicle_alerts a
                                    WHERE a.vehicle_id = v.id AND a.resolved_at IS NULL
                                ) al_out
                            ), '[]'::json) AS alerts
                        FROM vehicles v
                        LEFT JOIN vehicle_rate_plans rp ON rp.vehicle_id = v.id
                        WHERE v.deleted_at IS NULL
                        ORDER BY v.plate_number
                    ) v_out
                ), '[]'::json),
                'alerts', COALESCE((
                    SELECT json_agg(al_list ORDER BY al_list.created_at DESC)
                    FROM (
                        SELECT a.id, a.vehicle_id, a.type, a.severity, a.message,
                            a.metadata, a.resolved_at, a.created_at,
                            json_build_object(
                                'id', v.id,
                                'plate_number', v.plate_number,
                                'brand', v.brand,
                                'model', v.model
                            ) AS vehicle
                        FROM vehicle_alerts a
                        JOIN vehicles v ON v.id = a.vehicle_id
                        WHERE a.resolved_at IS NULL
                    ) al_list
                ), '[]'::json),
                'incidents', COALESCE((
                    SELECT json_agg(inc_list)
                    FROM (
                        SELECT i.id, i.incident_code, i.vehicle_id, i.rental_id, i.type,
                            i.severity, i.status, i.latitude::float8 AS latitude,
                            i.longitude::float8 AS longitude, i.description, i.evidence_photos,
                            i.insurance_claim_number, i.created_at,
                            json_build_object(
                                'id', v.id,
                                'plate_number', v.plate_number,
                                'brand', v.brand,
                                'model', v.model,
                                'status', v.status
                            ) AS vehicle,
                            CASE WHEN r.id IS NOT NULL THEN json_build_object(
                                'id', r.id,
                                'rental_code', r.rental_code,
                                'customer_name', r.customer_name,
                                'status', r.status
                            ) ELSE NULL END AS rental,
                            CASE WHEN u.id IS NOT NULL THEN json_build_object(
                                'id', u.id,
                                'name', u.name,
                                'role', u.role
                            ) ELSE NULL END AS assigned_officer
                        FROM vehicle_incidents i
                        JOIN vehicles v ON v.id = i.vehicle_id
                        LEFT JOIN rentals r ON r.id = i.rental_id
                        LEFT JOIN users u ON u.id = i.assigned_officer_id
                        ORDER BY i.created_at DESC
                        LIMIT 50
                    ) inc_list
                ), '[]'::json),
                'rentals', COALESCE((
                    SELECT json_agg(rnt_out)
                    FROM (
                        SELECT r.id, r.rental_code, r.vehicle_id, r.pickup_garage_id, r.driver_id,
                            r.return_garage_id, r.customer_name, r.customer_phone_masked,
                            r.customer_phone_encrypted, r.identity_card_number_encrypted,
                            r.start_date, r.end_date, r.actual_return_date, r.grace_until,
                            r.delay_reason, r.status, r.total_amount::float8 AS total_amount,
                            r.deposit_amount::float8 AS deposit_amount, r.deposit_status,
                            COALESCE(r.deposit_applied_amount, 0)::float8 AS deposit_applied_amount,
                            COALESCE(r.deposit_refunded_amount, 0)::float8 AS deposit_refunded_amount,
                            COALESCE(r.deposit_forfeited_amount, 0)::float8 AS deposit_forfeited_amount,
                            r.deposit_reconciled_at,
                            r.with_driver, r.driver_mode, r.service_package, r.duration_unit,
                            r.duration_value, r.billing_cycle, r.corporate_reference, r.route_notes,
                            r.receipt_print_count, r.created_at,
                            row_to_json(v) AS vehicle,
                            row_to_json(pg) AS pickup_garage,
                            row_to_json(rg) AS return_garage,
                            CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                'id', d.id,
                                'driver_code', d.driver_code,
                                'name', d.name,
                                'photo_url', d.photo_url,
                                'employment_type', d.employment_type,
                                'license_type', d.license_type,
                                'status', d.status
                            ) ELSE NULL END AS driver,
                            COALESCE((SELECT json_agg(li) FROM rental_line_items li WHERE li.rental_id = r.id), '[]'::json) AS line_items,
                            COALESCE((SELECT json_agg(inv) FROM rental_invoices inv WHERE inv.rental_id = r.id), '[]'::json) AS invoices,
                            COALESCE((SELECT json_agg(dm) FROM deposit_movements dm WHERE dm.rental_id = r.id), '[]'::json) AS deposit_movements
                        FROM rentals r
                        JOIN vehicles v ON v.id = r.vehicle_id
                        LEFT JOIN garages pg ON pg.id = r.pickup_garage_id
                        LEFT JOIN garages rg ON rg.id = r.return_garage_id
                        LEFT JOIN drivers d ON d.id = r.driver_id
                        ORDER BY r.created_at DESC
                        LIMIT 100
                    ) rnt_out
                ), '[]'::json),
                'geofences', CASE WHEN ? THEN COALESCE((SELECT json_agg(g) FROM geofences g), '[]'::json) ELSE '[]'::json END,
                'report', CASE WHEN ? THEN json_build_object(
                    'summary', (
                        SELECT json_build_object(
                            'total_income', COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0)::float8,
                            'total_expense', COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0)::float8,
                            'net_profit', (
                                COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0) -
                                COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0)
                            )::float8,
                            'pending_receivables', COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status IN ('pending', 'partial') THEN amount ELSE 0 END), 0)::float8,
                            'pending_payables', COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status != 'rejected' AND payment_status IN ('pending', 'partial') THEN amount ELSE 0 END), 0)::float8
                        )
                        FROM financial_transactions
                        WHERE COALESCE(is_escrow, false) = false
                    ),
                    'by_category', COALESCE((
                        SELECT json_agg(bc)
                        FROM (
                            SELECT type, category, SUM(amount)::float8 AS total_amount, COUNT(*)::int AS tx_count
                            FROM financial_transactions
                            WHERE COALESCE(is_escrow, false) = false AND approval_status = 'approved' AND payment_status = 'paid'
                            GROUP BY type, category
                            ORDER BY SUM(amount) DESC
                        ) bc
                    ), '[]'::json),
                    'per_vehicle', COALESCE((
                        SELECT json_agg(pv)
                        FROM (
                            SELECT v.id AS vehicle_id, v.plate_number, v.brand, v.model,
                                COALESCE(SUM(CASE WHEN COALESCE(ft.is_escrow, false) = false AND ft.type = 'income' AND ft.approval_status = 'approved' AND ft.payment_status = 'paid' THEN ft.amount ELSE 0 END), 0)::float8 AS total_income,
                                COALESCE(SUM(CASE WHEN COALESCE(ft.is_escrow, false) = false AND ft.type = 'expense' AND ft.approval_status = 'approved' AND ft.payment_status = 'paid' THEN ft.amount ELSE 0 END), 0)::float8 AS total_expense,
                                (
                                    COALESCE(SUM(CASE WHEN COALESCE(ft.is_escrow, false) = false AND ft.type = 'income' AND ft.approval_status = 'approved' AND ft.payment_status = 'paid' THEN ft.amount ELSE 0 END), 0) -
                                    COALESCE(SUM(CASE WHEN COALESCE(ft.is_escrow, false) = false AND ft.type = 'expense' AND ft.approval_status = 'approved' AND ft.payment_status = 'paid' THEN ft.amount ELSE 0 END), 0)
                                )::float8 AS net_profit
                            FROM vehicles v
                            LEFT JOIN financial_transactions ft ON ft.vehicle_id = v.id
                            WHERE v.deleted_at IS NULL OR ft.id IS NOT NULL
                            GROUP BY v.id, v.plate_number, v.brand, v.model
                        ) pv
                    ), '[]'::json)
                ) ELSE NULL END,
                'transactions', CASE WHEN ? THEN COALESCE((
                    SELECT json_agg(tx_out)
                    FROM (
                        SELECT id, transaction_code, type, category, amount::float8 AS amount,
                            bank_account_info_encrypted, vehicle_id, rental_id, work_order_id,
                            payment_status, idempotency_key, approval_status,
                            COALESCE(is_escrow, false) AS is_escrow, notes,
                            voided_at, void_reason, transaction_date, created_at
                        FROM financial_transactions
                        ORDER BY transaction_date DESC
                        LIMIT 100
                    ) tx_out
                ), '[]'::json) ELSE '[]'::json END
            ) AS payload
        ", [$canViewGeofences, $canViewFinance, $canViewFinance]);

        $payload = json_decode($row->payload, true);

        $payload['vehicles'] = array_map(
            fn (array $v) => VehicleController::maskImeiOnPayload($v, $canViewImei),
            $payload['vehicles'] ?? []
        );

        // Apply Laravel field-level decryption & role-based masking in memory (0 extra SQL queries)
        $payload['rentals'] = array_map(function (array $r) use ($canViewSensitive, $canViewFinancial) {
            $phoneEnc = $r['customer_phone_encrypted'] ?? null;
            $ktpEnc = $r['identity_card_number_encrypted'] ?? null;
            unset($r['customer_phone_encrypted'], $r['identity_card_number_encrypted']);

            $r['customer_phone'] = $canViewSensitive
                ? self::safeDecrypt($phoneEnc, $r['customer_phone_masked'] ?? '')
                : ($r['customer_phone_masked'] ?? '');

            $ktpPlain = self::safeDecrypt($ktpEnc, '');
            $r['identity_card_number'] = $canViewSensitive
                ? $ktpPlain
                : DataMasker::maskIdentity($ktpPlain);

            if (! $canViewFinancial) {
                $r['total_amount'] = null;
                $r['deposit_amount'] = null;
                $r['deposit_status'] = null;
            }

            return $r;
        }, $payload['rentals'] ?? []);

        $payload['transactions'] = array_map(function (array $tx) use ($canViewFinance) {
            $bankEnc = $tx['bank_account_info_encrypted'] ?? null;
            unset($tx['bank_account_info_encrypted']);
            $tx['bank_account_info'] = $canViewFinance ? self::safeDecrypt($bankEnc, null) : null;

            return $tx;
        }, $payload['transactions'] ?? []);

        $payload['system_health'] = self::collectSystemHealth($startedAt);

        return response()->json($payload);
    }

    /**
     * @return array{server_time: string, server_processing_ms: float, server_uptime_seconds: int|null, server_uptime_label: string|null}
     */
    private static function collectSystemHealth(float $startedAt): array
    {
        $uptimeSeconds = null;
        $uptimeLabel = null;

        if (@is_readable('/proc/uptime')) {
            $raw = @file_get_contents('/proc/uptime');
            if ($raw !== false) {
                $parts = explode(' ', trim($raw));
                if (isset($parts[0]) && is_numeric($parts[0])) {
                    $uptimeSeconds = max(0, (int) floor((float) $parts[0]));
                    $days = intdiv($uptimeSeconds, 86400);
                    $hours = intdiv($uptimeSeconds % 86400, 3600);
                    $minutes = intdiv($uptimeSeconds % 3600, 60);

                    if ($days > 0) {
                        $uptimeLabel = "{$days}h {$hours}j";
                    } elseif ($hours > 0) {
                        $uptimeLabel = "{$hours}j {$minutes}m";
                    } else {
                        $uptimeLabel = "{$minutes}m";
                    }
                }
            }
        }

        return [
            'server_time' => now()->toIso8601String(),
            'server_processing_ms' => round((microtime(true) - $startedAt) * 1000, 1),
            'server_uptime_seconds' => $uptimeSeconds,
            'server_uptime_label' => $uptimeLabel,
        ];
    }

    private static function safeDecrypt(?string $encrypted, ?string $fallback): ?string
    {
        if (! $encrypted) {
            return $fallback;
        }

        try {
            return Crypt::decryptString($encrypted);
        } catch (\Throwable) {
            return $fallback ?? $encrypted;
        }
    }
}
