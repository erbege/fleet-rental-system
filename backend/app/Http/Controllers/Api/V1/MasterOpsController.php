<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\DriverResource;
use App\Http\Resources\RentalResource;
use App\Models\Driver;
use App\Models\DriverPayout;
use App\Models\DriverTripAdvance;
use App\Models\OperationalWallet;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use App\Services\DataMasker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

class MasterOpsController extends Controller
{
    /**
     * Consolidated initial payload for MasterOpsView (Drivers, Rate Plans, Wallets, Advances, Payouts, Rentals).
     * On PostgreSQL/Supabase this runs in ONE SQL round-trip via json_build_object().
     */
    public function bootstrap(Request $request): JsonResponse
    {
        $user = $request->user();
        $user->loadMissing('roles');
        $canViewFinancial = $user->checkPermissionTo('finance.view');

        if (DB::getDriverName() === 'pgsql') {
            return $this->bootstrapPgsql($canViewFinancial);
        }

        $drivers = Driver::query()
            ->orderByRaw("CASE WHEN employment_type = 'permanent' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get();

        $ratePlans = Vehicle::with('ratePlan')
            ->orderBy('plate_number')
            ->get(['id', 'plate_number', 'brand', 'model', 'year', 'daily_rate', 'status']);

        $wallets = OperationalWallet::with([
            'vehicle:id,plate_number,brand,model',
            'topups' => fn ($q) => $q->latest()->limit(5),
        ])->orderBy('type')->orderBy('wallet_code')->get();

        $advances = DriverTripAdvance::with([
            'rental:id,rental_code,vehicle_id,customer_name,status,driver_mode,service_package,start_date,end_date',
            'rental.vehicle:id,plate_number,brand,model',
            'driver:id,driver_code,name,employment_type,pay_cycle',
            'cashWallet:id,wallet_code,name,type,current_balance',
            'etollWallet:id,wallet_code,name,type,current_balance',
            'fuelWallet:id,wallet_code,name,type,current_balance',
            'expenses' => fn ($q) => $q->with('wallet:id,wallet_code,name,type')->latest('incurred_at'),
        ])->latest()->get();

        $payouts = DriverPayout::with([
            'driver:id,driver_code,name,employment_type,pay_cycle,base_salary,trip_rate_daily,trip_rate_hourly,overtime_rate_per_hour',
            'rental:id,rental_code,vehicle_id,start_date,end_date,duration_unit,duration_value,status',
            'rental.vehicle:id,plate_number,brand,model',
        ])->latest()->get();

        $rentals = Rental::with(['vehicle', 'driver'])
            ->whereNotNull('driver_id')
            ->latest()
            ->get();

        return response()->json([
            'drivers' => DriverResource::collection($drivers),
            'rate_plans' => $ratePlans,
            'wallets' => $wallets,
            'advances' => $advances,
            'payouts' => $payouts,
            'rentals' => RentalResource::collection($rentals),
        ]);
    }

    private function bootstrapPgsql(bool $canViewFinancial): JsonResponse
    {
        $row = DB::selectOne("
            SELECT json_build_object(
                'drivers', COALESCE((
                    SELECT json_agg(d_out)
                    FROM (
                        SELECT d.id, d.driver_code, d.name, d.photo_url, d.phone_masked,
                            d.phone_encrypted, d.license_number_encrypted, d.license_type,
                            d.employment_type, d.pay_cycle, d.base_salary::float8 AS base_salary,
                            d.trip_rate_daily::float8 AS trip_rate_daily,
                            d.trip_rate_hourly::float8 AS trip_rate_hourly,
                            d.overtime_rate_per_hour::float8 AS overtime_rate_per_hour,
                            d.bank_account_info_encrypted, d.status, d.created_at
                        FROM drivers d
                        WHERE d.deleted_at IS NULL
                        ORDER BY CASE WHEN d.employment_type = 'permanent' THEN 0 ELSE 1 END, d.name ASC
                    ) d_out
                ), '[]'::json),
                'rate_plans', COALESCE((
                    SELECT json_agg(rp_out)
                    FROM (
                        SELECT v.id, v.plate_number, v.brand, v.model, v.year,
                            v.daily_rate::float8 AS daily_rate, v.status,
                            row_to_json(rp) AS rate_plan
                        FROM vehicles v
                        LEFT JOIN vehicle_rate_plans rp ON rp.vehicle_id = v.id
                        WHERE v.deleted_at IS NULL
                        ORDER BY v.plate_number ASC
                    ) rp_out
                ), '[]'::json),
                'wallets', COALESCE((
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
                ), '[]'::json),
                'advances', COALESCE((
                    SELECT json_agg(adv_out)
                    FROM (
                        SELECT a.id, a.advance_code, a.rental_id, a.driver_id,
                            a.cash_wallet_id, a.etoll_wallet_id, a.fuel_wallet_id,
                            a.estimated_distance_km, a.route_summary,
                            a.cash_advance_amount::float8 AS cash_advance_amount,
                            a.etoll_allocated_amount::float8 AS etoll_allocated_amount,
                            a.fuel_allocated_amount::float8 AS fuel_allocated_amount,
                            a.total_cash_spent::float8 AS total_cash_spent,
                            a.total_etoll_spent::float8 AS total_etoll_spent,
                            a.total_fuel_spent::float8 AS total_fuel_spent,
                            a.cash_returned_amount::float8 AS cash_returned_amount,
                            a.cash_reimbursed_amount::float8 AS cash_reimbursed_amount,
                            a.status, a.settled_at, a.notes, a.created_at,
                            CASE WHEN r.id IS NOT NULL THEN json_build_object(
                                'id', r.id,
                                'rental_code', r.rental_code,
                                'vehicle_id', r.vehicle_id,
                                'customer_name', r.customer_name,
                                'status', r.status,
                                'driver_mode', r.driver_mode,
                                'service_package', r.service_package,
                                'start_date', r.start_date,
                                'end_date', r.end_date,
                                'vehicle', CASE WHEN v.id IS NOT NULL THEN json_build_object(
                                    'id', v.id,
                                    'plate_number', v.plate_number,
                                    'brand', v.brand,
                                    'model', v.model
                                ) ELSE NULL END
                            ) ELSE NULL END AS rental,
                            CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                'id', d.id,
                                'driver_code', d.driver_code,
                                'name', d.name,
                                'employment_type', d.employment_type,
                                'pay_cycle', d.pay_cycle
                            ) ELSE NULL END AS driver,
                            CASE WHEN cw.id IS NOT NULL THEN json_build_object(
                                'id', cw.id, 'wallet_code', cw.wallet_code, 'name', cw.name,
                                'type', cw.type, 'current_balance', cw.current_balance::float8
                            ) ELSE NULL END AS cash_wallet,
                            CASE WHEN ew.id IS NOT NULL THEN json_build_object(
                                'id', ew.id, 'wallet_code', ew.wallet_code, 'name', ew.name,
                                'type', ew.type, 'current_balance', ew.current_balance::float8
                            ) ELSE NULL END AS etoll_wallet,
                            CASE WHEN fw.id IS NOT NULL THEN json_build_object(
                                'id', fw.id, 'wallet_code', fw.wallet_code, 'name', fw.name,
                                'type', fw.type, 'current_balance', fw.current_balance::float8
                            ) ELSE NULL END AS fuel_wallet,
                            COALESCE((
                                SELECT json_agg(exp_out)
                                FROM (
                                    SELECT e.id, e.trip_advance_id, e.rental_id, e.driver_id,
                                        e.category, e.payment_instrument, e.wallet_id,
                                        e.amount::float8 AS amount, e.receipt_reference,
                                        e.notes, e.incurred_at,
                                        CASE WHEN w2.id IS NOT NULL THEN json_build_object(
                                            'id', w2.id,
                                            'wallet_code', w2.wallet_code,
                                            'name', w2.name,
                                            'type', w2.type
                                        ) ELSE NULL END AS wallet
                                    FROM driver_trip_expenses e
                                    LEFT JOIN operational_wallets w2 ON w2.id = e.wallet_id
                                    WHERE e.trip_advance_id = a.id
                                    ORDER BY e.incurred_at DESC
                                ) exp_out
                            ), '[]'::json) AS expenses
                        FROM driver_trip_advances a
                        LEFT JOIN rentals r ON r.id = a.rental_id
                        LEFT JOIN vehicles v ON v.id = r.vehicle_id
                        LEFT JOIN drivers d ON d.id = a.driver_id
                        LEFT JOIN operational_wallets cw ON cw.id = a.cash_wallet_id
                        LEFT JOIN operational_wallets ew ON ew.id = a.etoll_wallet_id
                        LEFT JOIN operational_wallets fw ON fw.id = a.fuel_wallet_id
                        ORDER BY a.created_at DESC
                    ) adv_out
                ), '[]'::json),
                'payouts', COALESCE((
                    SELECT json_agg(p_out)
                    FROM (
                        SELECT p.id, p.payout_code, p.driver_id, p.rental_id, p.payout_type,
                            p.period_start, p.period_end,
                            p.base_amount::float8 AS base_amount,
                            p.overtime_hours::float8 AS overtime_hours,
                            p.overtime_amount::float8 AS overtime_amount,
                            p.bonus_amount::float8 AS bonus_amount,
                            p.reimbursement_amount::float8 AS reimbursement_amount,
                            p.deductions_amount::float8 AS deductions_amount,
                            p.net_payout::float8 AS net_payout,
                            p.status, p.paid_at, p.notes, p.created_at,
                            CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                'id', d.id,
                                'driver_code', d.driver_code,
                                'name', d.name,
                                'employment_type', d.employment_type,
                                'pay_cycle', d.pay_cycle,
                                'base_salary', d.base_salary::float8,
                                'trip_rate_daily', d.trip_rate_daily::float8,
                                'trip_rate_hourly', d.trip_rate_hourly::float8,
                                'overtime_rate_per_hour', d.overtime_rate_per_hour::float8
                            ) ELSE NULL END AS driver,
                            CASE WHEN r.id IS NOT NULL THEN json_build_object(
                                'id', r.id,
                                'rental_code', r.rental_code,
                                'vehicle_id', r.vehicle_id,
                                'start_date', r.start_date,
                                'end_date', r.end_date,
                                'duration_unit', r.duration_unit,
                                'duration_value', r.duration_value,
                                'status', r.status,
                                'vehicle', CASE WHEN v.id IS NOT NULL THEN json_build_object(
                                    'id', v.id,
                                    'plate_number', v.plate_number,
                                    'brand', v.brand,
                                    'model', v.model
                                ) ELSE NULL END
                            ) ELSE NULL END AS rental
                        FROM driver_payouts p
                        LEFT JOIN drivers d ON d.id = p.driver_id
                        LEFT JOIN rentals r ON r.id = p.rental_id
                        LEFT JOIN vehicles v ON v.id = r.vehicle_id
                        ORDER BY p.created_at DESC
                    ) p_out
                ), '[]'::json),
                'rentals', COALESCE((
                    SELECT json_agg(r_out)
                    FROM (
                        SELECT r.id, r.rental_code, r.vehicle_id, r.driver_id, r.status,
                            CASE WHEN v.id IS NOT NULL THEN json_build_object(
                                'id', v.id,
                                'plate_number', v.plate_number,
                                'brand', v.brand,
                                'model', v.model
                            ) ELSE NULL END AS vehicle,
                            CASE WHEN d.id IS NOT NULL THEN json_build_object(
                                'id', d.id,
                                'driver_code', d.driver_code,
                                'name', d.name,
                                'employment_type', d.employment_type,
                                'license_type', d.license_type,
                                'status', d.status
                            ) ELSE NULL END AS driver
                        FROM rentals r
                        LEFT JOIN vehicles v ON v.id = r.vehicle_id
                        LEFT JOIN drivers d ON d.id = r.driver_id
                        WHERE r.driver_id IS NOT NULL
                        ORDER BY r.created_at DESC
                    ) r_out
                ), '[]'::json)
            ) AS payload
        ");

        $payload = json_decode($row->payload, true);
        $payload['drivers'] = array_map(function (array $d) use ($canViewFinancial): array {
            $licenseRaw = $this->decryptSafe($d['license_number_encrypted'] ?? null);
            $phoneRaw = $canViewFinancial
                ? $this->decryptSafe($d['phone_encrypted'] ?? null, $d['phone_masked'] ?? null)
                : null;
            $bankRaw = $canViewFinancial
                ? $this->decryptSafe($d['bank_account_info_encrypted'] ?? null)
                : null;

            return [
                'id' => $d['id'],
                'driver_code' => $d['driver_code'],
                'name' => $d['name'],
                'photo_url' => $d['photo_url'],
                'phone' => $canViewFinancial ? ($phoneRaw ?? $d['phone_masked']) : $d['phone_masked'],
                'license_number' => $licenseRaw !== null
                    ? ($canViewFinancial ? $licenseRaw : DataMasker::maskIdentity($licenseRaw))
                    : '********',
                'license_type' => $d['license_type'],
                'employment_type' => $d['employment_type'],
                'pay_cycle' => $d['pay_cycle'],
                'base_salary' => $canViewFinancial ? (float) $d['base_salary'] : null,
                'trip_rate_daily' => (float) $d['trip_rate_daily'],
                'trip_rate_hourly' => (float) $d['trip_rate_hourly'],
                'overtime_rate_per_hour' => (float) $d['overtime_rate_per_hour'],
                'bank_account_info' => $canViewFinancial ? $bankRaw : null,
                'status' => $d['status'],
                'created_at' => $d['created_at'],
            ];
        }, $payload['drivers'] ?? []);

        return response()->json($payload);
    }

    private function decryptSafe(?string $cipher, ?string $fallback = null): ?string
    {
        if (! $cipher) {
            return $fallback;
        }
        try {
            return Crypt::decryptString($cipher);
        } catch (\Throwable) {
            if (self::looksLikeEncryptedPayload($cipher)) {
                return $fallback;
            }

            return $cipher;
        }
    }

    private static function looksLikeEncryptedPayload(string $value): bool
    {
        if (! str_starts_with($value, 'eyJ')) {
            return false;
        }

        $decoded = json_decode((string) base64_decode($value, true), true);

        return is_array($decoded)
            && isset($decoded['iv'], $decoded['value'], $decoded['mac']);
    }
}
