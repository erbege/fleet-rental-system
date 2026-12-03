<?php

namespace Tests\Feature;

use App\Models\CompanySetting;
use App\Models\FinancialTransaction;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleRatePlan;
use App\Support\PermissionCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class ReportsAnalyticsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        PermissionCatalog::syncDefaults(overwriteCoreRoles: true);

        CompanySetting::query()->delete();
        CompanySetting::create([
            'company_name' => 'PT Fleet Rental Indonesia',
            'currency' => 'IDR',
            'default_deposit_amount' => 500000,
            'min_turnaround_hours' => 3,
            'booking_grace_hours' => 2,
            'require_booking_deposit' => true,
            'forfeit_deposit_on_cancel' => true,
            'allow_retail_postpaid' => true,
            'postpaid_requires_deposit' => false,
            'default_invoice_due_days' => 7,
        ]);
    }

    private function makeUser(string $role): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(['role' => $role]);
        $user->assignRole($role);

        return $user;
    }

    private function makeVehicle(string $plate = 'B 9001 RPT'): Vehicle
    {
        $vehicle = Vehicle::create([
            'plate_number' => $plate,
            'brand' => 'Toyota',
            'model' => 'Avanza Veloz',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 500000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);

        VehicleRatePlan::create([
            'vehicle_id' => $vehicle->id,
            'daily_rate' => 500000,
        ]);

        return $vehicle;
    }

    public function test_reports_rbac_and_four_analytical_endpoints(): void
    {
        $owner = $this->makeUser('owner');
        $frontOffice = $this->makeUser('front_office');
        $fleetMgr = $this->makeUser('fleet_manager');

        // Front office is forbidden from viewing / exporting reports
        $this->actingAs($frontOffice, 'sanctum')->getJson('/api/v1/reports/executive')->assertStatus(403);
        // Fleet manager can view reports but cannot export
        $this->actingAs($fleetMgr, 'sanctum')->getJson('/api/v1/reports/executive')->assertStatus(200);
        $this->actingAs($fleetMgr, 'sanctum')->get('/api/v1/reports/export?section=executive')->assertStatus(403);

        $v1 = $this->makeVehicle('B 1001 RPT');
        $v2 = $this->makeVehicle('B 2002 RPT');

        // 1. Prepaid rental completed -> realized income 1,000,000
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $v1->id,
            'customer_name' => '=CMD|C:\\calc!A0', // CSV injection payload test
            'customer_phone' => '081200001111',
            'identity_card_number' => '3174010101901111',
            'start_date' => now()->subDays(2)->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'billing_cycle' => 'prepaid',
            'total_amount' => 1000000,
            'use_rate_plan' => false,
            'booking_mode' => 'immediate',
        ])->assertStatus(201);

        // 2. Postpaid active rental -> draft pipeline 1,500,000 + escrow deposit 500,000
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $v2->id,
            'customer_name' => 'PT Postpaid Test',
            'customer_phone' => '081200002222',
            'identity_card_number' => '3174010101902222',
            'start_date' => now()->subDays(1)->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 3,
            'billing_cycle' => 'postpaid',
            'total_amount' => 1500000,
            'deposit_amount' => 500000,
            'use_rate_plan' => false,
            'booking_mode' => 'immediate',
        ])->assertStatus(201);

        // 3. Yearly recurring contract on v3 -> active annual MRR 1,000,000/mo + overdue invoice aging check
        $v3 = $this->makeVehicle('B 3003 RPT');
        $yrRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $v3->id,
            'customer_name' => 'PT Tahunan Abadi',
            'customer_phone' => '081200003333',
            'identity_card_number' => '3174010101903333',
            'start_date' => now()->subDays(20)->toIso8601String(),
            'duration_unit' => 'yearly',
            'duration_value' => 1,
            'billing_cycle' => 'monthly_invoice',
            'auto_monthly_billing' => true,
            'monthly_billing_timing' => 'advance',
            'total_amount' => 12000000,
            'use_rate_plan' => false,
            'booking_mode' => 'immediate',
        ]);
        $yrRes->assertStatus(201);
        $yrRentalId = $yrRes->json('data.id');
        // Force Period #1 due_date to 12 days ago for aging bucket verification (days_8_30)
        RentalInvoice::where('rental_id', $yrRentalId)->update([
            'due_date' => now()->subDays(12),
            'status' => 'overdue',
        ]);

        // Maintenance cost & telemetry alert for v1
        FinancialTransaction::create([
            'transaction_code' => 'TRX-MNT-RPT1',
            'type' => 'expense',
            'category' => 'maintenance',
            'amount' => 600000,
            'vehicle_id' => $v1->id,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'transaction_date' => now(),
            'created_by' => $owner->id,
        ]);

        MaintenanceWorkOrder::create([
            'work_order_code' => 'WO-RPT-1',
            'vehicle_id' => $v1->id,
            'type' => 'routine_service',
            'title' => 'Servis Rutin',
            'estimated_cost' => 600000,
            'actual_cost' => 600000,
            'status' => 'completed',
            'created_by' => $owner->id,
            'started_at' => now()->subDays(3),
            'completed_at' => now()->subDays(2),
        ]);

        VehicleAlert::create([
            'vehicle_id' => $v1->id,
            'type' => 'overspeed',
            'severity' => 'warning',
            'message' => 'Kecepatan > 110 km/h',
        ]);

        // Assert Executive KPIs
        $execRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/reports/executive');
        $execRes->assertStatus(200);
        $this->assertEquals(1000000.0, (float) $execRes->json('kpis.realized_income'));
        $this->assertEquals(600000.0, (float) $execRes->json('kpis.realized_expense'));
        $this->assertEquals(400000.0, (float) $execRes->json('kpis.net_profit'));
        $this->assertEquals(1500000.0, (float) $execRes->json('kpis.postpaid_draft_pipeline'));
        $this->assertEquals(1000000.0, (float) $execRes->json('kpis.outstanding_receivables'));
        $this->assertEquals(500000.0, (float) $execRes->json('kpis.escrow_held_balance'));
        $this->assertEquals(1000000.0, (float) $execRes->json('kpis.active_annual_mrr'));

        // Assert Fleet Utilization
        $utilRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/reports/fleet-utilization');
        $utilRes->assertStatus(200);
        $this->assertEquals(3, $utilRes->json('summary.vehicle_count'));
        $v1Row = collect($utilRes->json('vehicles'))->firstWhere('vehicle_id', $v1->id);
        $this->assertNotNull($v1Row);
        $this->assertEquals('high_cost', $v1Row['health_status']); // 600k / 1M = 60% cost ratio > 40%

        // Assert Receivables & Escrow (8-30 days overdue bucket has 1,000,000)
        $arRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/reports/receivables-escrow');
        $arRes->assertStatus(200);
        $this->assertEquals(1, $arRes->json('ar_aging.days_8_30.count'));
        $this->assertEquals(1000000.0, (float) $arRes->json('ar_aging.days_8_30.amount'));
        $this->assertCount(1, $arRes->json('recurring_schedule_upcoming'));

        // Assert Operations & Risk
        $opsRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/reports/operations-risk');
        $opsRes->assertStatus(200);
        $this->assertCount(1, $opsRes->json('telemetry_alerts'));

        // Assert CSV export with formula injection prefixing + audit log
        $exportRes = $this->actingAs($owner, 'sanctum')->get('/api/v1/reports/export?section=utilization');
        $exportRes->assertStatus(200);
        $csv = $exportRes->streamedContent();
        $this->assertStringContainsString('LAPORAN UTILISASI & ROI ARMADA', $csv);
        $this->assertDatabaseHas('security_audit_logs', ['action' => 'REPORT_EXPORTED']);

        // Assert AR Aging CSV sanitizes formula injection in customer_name
        RentalInvoice::whereHas('rental', fn ($q) => $q->where('vehicle_id', $v1->id))->update(['status' => 'issued', 'paid_amount' => 0]);
        $arCsvRes = $this->actingAs($owner, 'sanctum')->get('/api/v1/reports/export?section=ar_aging');
        $arCsv = $arCsvRes->streamedContent();
        $this->assertStringContainsString("'=CMD", $arCsv);
    }
}
