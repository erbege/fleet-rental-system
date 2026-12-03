<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $indexes = [
            // Foreign-key & composite indexes for frequent joins/filtering
            'CREATE INDEX IF NOT EXISTS idx_rentals_vehicle_status ON rentals (vehicle_id, status)',
            'CREATE INDEX IF NOT EXISTS idx_rentals_driver_status ON rentals (driver_id, status)',
            'CREATE INDEX IF NOT EXISTS idx_rentals_garages ON rentals (pickup_garage_id, return_garage_id)',
            'CREATE INDEX IF NOT EXISTS idx_rentals_active_vehicle ON rentals (vehicle_id, id DESC) WHERE status IN (\'active\', \'overdue\')',

            'CREATE INDEX IF NOT EXISTS idx_vehicle_alerts_unresolved ON vehicle_alerts (vehicle_id, created_at DESC) WHERE resolved_at IS NULL',

            'CREATE INDEX IF NOT EXISTS idx_fin_trx_vehicle_approved_paid ON financial_transactions (vehicle_id, type, approval_status, payment_status)',
            'CREATE INDEX IF NOT EXISTS idx_fin_trx_rental ON financial_transactions (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_fin_trx_work_order ON financial_transactions (work_order_id)',

            'CREATE INDEX IF NOT EXISTS idx_rental_line_items_rental ON rental_line_items (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_rental_invoices_rental ON rental_invoices (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_wallet_topups_wallet ON wallet_topups (wallet_id, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_operational_wallets_vehicle ON operational_wallets (vehicle_id)',
            'CREATE INDEX IF NOT EXISTS idx_trip_expenses_advance ON driver_trip_expenses (trip_advance_id, incurred_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_driver_payouts_rental ON driver_payouts (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_vehicle_incidents_created ON vehicle_incidents (created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_vehicle_incidents_rental ON vehicle_incidents (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_rental ON vehicle_inspections (rental_id)',
            'CREATE INDEX IF NOT EXISTS idx_work_orders_refs ON maintenance_work_orders (inspection_id, incident_id)',
            'CREATE INDEX IF NOT EXISTS idx_vehicle_status_logs_vehicle ON vehicle_status_logs (vehicle_id, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_security_audit_logs_vehicle ON security_audit_logs (vehicle_id, created_at DESC)',
        ];

        $driver = DB::getDriverName();
        foreach ($indexes as $sql) {
            if ($driver === 'sqlite' && str_contains($sql, ' DESC)')) {
                // Keep exact syntax valid across SQLite 3.x too
                DB::statement($sql);
            } else {
                DB::statement($sql);
            }
        }
    }

    public function down(): void
    {
        $names = [
            'idx_rentals_vehicle_status',
            'idx_rentals_driver_status',
            'idx_rentals_garages',
            'idx_rentals_active_vehicle',
            'idx_vehicle_alerts_unresolved',
            'idx_fin_trx_vehicle_approved_paid',
            'idx_fin_trx_rental',
            'idx_fin_trx_work_order',
            'idx_rental_line_items_rental',
            'idx_rental_invoices_rental',
            'idx_wallet_topups_wallet',
            'idx_operational_wallets_vehicle',
            'idx_trip_expenses_advance',
            'idx_driver_payouts_rental',
            'idx_vehicle_incidents_created',
            'idx_vehicle_incidents_rental',
            'idx_vehicle_inspections_rental',
            'idx_work_orders_refs',
            'idx_vehicle_status_logs_vehicle',
            'idx_security_audit_logs_vehicle',
        ];

        foreach ($names as $name) {
            DB::statement("DROP INDEX IF EXISTS {$name}");
        }
    }
};
