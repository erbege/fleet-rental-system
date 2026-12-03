<?php

namespace Tests\Feature;

use App\Models\FinancialTransaction;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class FinanceExportTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $role): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create([
            'role' => $role,
            'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    public function test_profit_loss_date_filter_and_csv_exports(): void
    {
        $finance = $this->makeUser('finance');
        $staff = $this->makeUser('garage_staff');

        $vehicle = Vehicle::create([
            'plate_number' => 'B 7777 EXP',
            'brand' => 'Toyota',
            'model' => 'Innova Zenix',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 700000,
            'device_imei' => '888000111222333',
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);

        FinancialTransaction::create([
            'transaction_code' => 'TRX-JAN-01',
            'type' => 'income',
            'category' => 'rental_fee',
            'amount' => 1500000,
            'vehicle_id' => $vehicle->id,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'notes' => 'Sewa Januari',
            'transaction_date' => '2026-01-15 10:00:00',
            'created_by' => $finance->id,
        ]);

        FinancialTransaction::create([
            'transaction_code' => 'TRX-FEB-01',
            'type' => 'expense',
            'category' => 'maintenance',
            'amount' => 350000,
            'vehicle_id' => $vehicle->id,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'notes' => '=SUM(A1:A2) formula test',
            'transaction_date' => '2026-02-10 10:00:00',
            'created_by' => $finance->id,
        ]);

        // Unauthorized role cannot export
        $this->actingAs($staff, 'sanctum')
            ->get('/api/v1/finance/export')
            ->assertForbidden();

        // Period filter for January only includes Jan income
        $this->actingAs($finance, 'sanctum')
            ->getJson('/api/v1/finance/reports/profit-loss?start_date=2026-01-01&end_date=2026-01-31')
            ->assertOk()
            ->assertJsonPath('summary.total_income', 1500000)
            ->assertJsonPath('summary.total_expense', 0)
            ->assertJsonPath('summary.net_profit', 1500000);

        // Export transactions CSV checks BOM, date range, and formula injection sanitization
        $trxRes = $this->actingAs($finance, 'sanctum')
            ->get('/api/v1/finance/export?scope=transactions&start_date=2026-02-01&end_date=2026-02-28')
            ->assertOk();

        $trxCsv = $trxRes->streamedContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF", $trxCsv);
        $this->assertStringContainsString('TRX-FEB-01', $trxCsv);
        $this->assertStringNotContainsString('TRX-JAN-01', $trxCsv);
        $this->assertStringContainsString("'=SUM(A1:A2) formula test", $trxCsv);

        // Export profit_loss CSV checks headers and summary values
        $plRes = $this->actingAs($finance, 'sanctum')
            ->get('/api/v1/finance/export?scope=profit_loss')
            ->assertOk();

        $plCsv = $plRes->streamedContent();
        $this->assertStringContainsString('LAPORAN LABA / RUGI ARMADA', $plCsv);
        $this->assertStringContainsString('B 7777 EXP', $plCsv);
        $this->assertStringContainsString('1150000', $plCsv);
    }

    public function test_vehicle_audit_detail_returns_unit_metrics_breakdown_and_6_month_roi(): void
    {
        $finance = $this->makeUser('finance');
        $frontOffice = $this->makeUser('front_office');

        $vehicle = Vehicle::create([
            'plate_number' => 'B 1188 RFS',
            'brand' => 'Toyota',
            'model' => 'Alphard 2.5G',
            'year' => 2025,
            'transmission' => 'automatic',
            'chassis_number' => 'MHF12345678901234',
            'last_odometer' => 4000,
            'daily_rate' => 2500000,
            'device_imei' => '777000111222333',
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);

        FinancialTransaction::create([
            'transaction_code' => 'TRX-ALP-INC',
            'type' => 'income',
            'category' => 'rental_fee',
            'amount' => 10000000,
            'vehicle_id' => $vehicle->id,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'notes' => 'Sewa 4 Hari - Lepas Kunci',
            'transaction_date' => now()->subDays(2),
            'created_by' => $finance->id,
        ]);

        FinancialTransaction::create([
            'transaction_code' => 'TRX-ALP-EXP',
            'type' => 'expense',
            'category' => 'maintenance',
            'amount' => 1000000,
            'vehicle_id' => $vehicle->id,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'notes' => 'Servis Berkala',
            'transaction_date' => now()->subDay(),
            'created_by' => $finance->id,
        ]);

        // front_office without finance.view permission gets 403
        $this->actingAs($frontOffice, 'sanctum')
            ->getJson("/api/v1/finance/vehicles/{$vehicle->id}/audit")
            ->assertForbidden();

        // finance gets full unit audit metrics, expense breakdown, recent history & 6-month trend
        $res = $this->actingAs($finance, 'sanctum')
            ->getJson("/api/v1/finance/vehicles/{$vehicle->id}/audit")
            ->assertOk()
            ->assertJsonPath('vehicle.chassis_number', 'MHF12345678901234')
            ->assertJsonPath('summary.total_income', 10000000)
            ->assertJsonPath('summary.total_expense', 1000000)
            ->assertJsonPath('summary.net_profit', 9000000)
            ->assertJsonPath('summary.roi_margin_pct', 90)
            ->assertJsonPath('summary.expense_ratio_pct', 10)
            ->assertJsonPath('summary.cost_per_km', 250)
            ->assertJsonCount(1, 'expense_breakdown')
            ->assertJsonCount(2, 'recent_history')
            ->assertJsonCount(6, 'monthly_roi');

        $this->assertDatabaseHas('security_audit_logs', [
            'vehicle_id' => $vehicle->id,
            'action' => 'FINANCE_UNIT_AUDIT_VIEWED',
        ]);
    }
}
