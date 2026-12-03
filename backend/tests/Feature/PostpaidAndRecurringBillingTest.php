<?php

namespace Tests\Feature;

use App\Models\CompanySetting;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use App\Support\PermissionCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class PostpaidAndRecurringBillingTest extends TestCase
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
            'postpaid_requires_deposit' => true,
            'default_invoice_due_days' => 7,
        ]);
    }

    private function makeUser(string $role = 'owner'): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(['role' => $role]);
        $user->assignRole($role);

        return $user;
    }

    private function makeVehicle(array $overrides = []): Vehicle
    {
        $vehicle = Vehicle::create(array_merge([
            'plate_number' => 'B '.rand(1000, 9999).' PP',
            'brand' => 'Toyota',
            'model' => 'Innova Zenix',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 1000000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ], $overrides));

        VehicleRatePlan::create([
            'vehicle_id' => $vehicle->id,
            'daily_rate' => $vehicle->daily_rate,
            'driver_daily_fee' => 200000,
            'all_in_daily_surcharge' => 300000,
        ]);

        return $vehicle;
    }

    public function test_postpaid_guardrail_and_return_consolidation_with_pay_now(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        // Guardrail: postpaid_requires_deposit = true rejects < 500,000
        $failRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Siti Postpaid',
            'customer_phone' => '081211112222',
            'identity_card_number' => '3174010101900001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'billing_cycle' => 'postpaid',
            'deposit_amount' => 100000,
        ]);
        $failRes->assertStatus(422);

        // Valid postpaid rental with deposit = 500,000
        $createRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Siti Postpaid',
            'customer_phone' => '081211112222',
            'identity_card_number' => '3174010101900001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'billing_cycle' => 'postpaid',
            'deposit_amount' => 500000,
            'total_amount' => 2000000,
            'use_rate_plan' => false,
        ]);
        $createRes->assertStatus(201);
        $rentalId = $createRes->json('data.id');
        $invoice = RentalInvoice::where('rental_id', $rentalId)->firstOrFail();

        $this->assertEquals('postpaid_final', $invoice->invoice_type);
        $this->assertEquals('draft', $invoice->status);
        $this->assertEquals(2000000.0, (float) $invoice->total_amount);

        // P&L before return: zero realized rental income, 2,000,000 pending receivable
        $pnlBefore = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss');
        $pnlBefore->assertStatus(200);
        $this->assertEquals(0.0, (float) $pnlBefore->json('summary.total_income'));
        $this->assertEquals(2000000.0, (float) $pnlBefore->json('summary.pending_receivables'));

        // Print receipt shows unpaid postpaid badge
        $receiptRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/print-receipt");
        $receiptRes->assertStatus(200);
        $this->assertStringContainsString('BELUM LUNAS', $receiptRes->json('receipt.payment_summary.payment_badge'));

        // Return to garage with late_fee = 250,000 and immediate settlement_mode = pay_now + deposit refund
        $completeRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/complete", [
            'late_fee' => 250000,
            'settlement_mode' => 'pay_now',
            'payment_method' => 'transfer',
            'payment_reference' => 'TRF-PP-001',
            'deposit_action' => 'refunded',
        ]);
        $completeRes->assertStatus(200);

        $invoice->refresh();
        $this->assertEquals('paid', $invoice->status);
        $this->assertEquals(2250000.0, (float) $invoice->total_amount);
        $this->assertEquals(2250000.0, (float) $invoice->paid_amount);

        // Verify all linked transactions sum cleanly without double-counting
        $paidIncome = FinancialTransaction::where('rental_id', $rentalId)
            ->where('is_escrow', false)
            ->where('payment_status', 'paid')
            ->sum('amount');
        $pendingIncome = FinancialTransaction::where('rental_id', $rentalId)
            ->where('is_escrow', false)
            ->where('payment_status', 'pending')
            ->sum('amount');

        $this->assertEquals(2250000.0, (float) $paidIncome);
        $this->assertEquals(0.0, (float) $pendingIncome);

        $pnlAfter = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss');
        $this->assertEquals(2250000.0, (float) $pnlAfter->json('summary.total_income'));
        $this->assertEquals(0.0, (float) $pnlAfter->json('summary.pending_receivables'));
    }

    public function test_postpaid_partial_payment_and_deposit_offset_settlement(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        $createRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Andi Parsial',
            'customer_phone' => '081233334444',
            'identity_card_number' => '3174010101900002',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'billing_cycle' => 'postpaid',
            'deposit_amount' => 600000,
            'total_amount' => 1000000,
            'use_rate_plan' => false,
        ]);
        $createRes->assertStatus(201);
        $rentalId = $createRes->json('data.id');

        // Complete holding deposit for inspection and leaving postpaid invoice issued
        $completeRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/complete", [
            'damage_fee' => 200000,
            'settlement_mode' => 'keep_receivable',
            'deposit_action' => 'hold_for_inspection',
        ]);
        $completeRes->assertStatus(200);

        $invoice = RentalInvoice::where('rental_id', $rentalId)->firstOrFail();
        $this->assertEquals('issued', $invoice->status);
        $this->assertEquals(1200000.0, (float) $invoice->total_amount);

        // Customer pays 700,000 partially
        $partialRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/invoices/{$invoice->id}/pay", [
            'amount' => 700000,
            'payment_method' => 'qris',
            'reference_number' => 'QR-700',
        ]);
        $partialRes->assertStatus(200);
        $invoice->refresh();
        $this->assertEquals('partial', $invoice->status);
        $this->assertEquals(700000.0, (float) $invoice->paid_amount);

        // Zero-sum transaction ledger check: 700k paid + 500k pending = 1,200k
        $paidSum = (float) FinancialTransaction::where('invoice_id', $invoice->id)->where('payment_status', 'paid')->sum('amount');
        $pendingSum = (float) FinancialTransaction::where('invoice_id', $invoice->id)->where('payment_status', 'pending')->sum('amount');
        $this->assertEquals(700000.0, $paidSum);
        $this->assertEquals(500000.0, $pendingSum);

        // Remaining 500,000 covered by deposit (500k apply + 100k refund)
        $recRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/reconcile-deposit", [
            'apply_amount' => 500000,
            'refund_amount' => 100000,
            'forfeit_amount' => 0,
            'apply_category' => 'rental_fee',
            'payment_method' => 'transfer',
        ]);
        $recRes->assertStatus(200);

        $invoice->refresh();
        $this->assertEquals('paid', $invoice->status);
        $this->assertEquals(1200000.0, (float) $invoice->paid_amount);
        $this->assertEquals(
            0.0,
            (float) FinancialTransaction::where('rental_id', $rentalId)->where('is_escrow', false)->where('payment_status', 'pending')->sum('amount')
        );
    }

    public function test_yearly_contract_auto_monthly_billing_prevents_double_counting_and_is_idempotent(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        // Anchor on Jan 31 to test month-end no-overflow behavior (Feb 28/29 -> Mar 31)
        $start = '2027-01-31T08:00:00+07:00';
        $createRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'PT Korporat Nusantara',
            'customer_phone' => '081199988877',
            'identity_card_number' => '3174010101900003',
            'start_date' => $start,
            'duration_unit' => 'yearly',
            'duration_value' => 1,
            'service_package' => 'shuttle_project',
            'billing_cycle' => 'monthly_invoice',
            'auto_monthly_billing' => true,
            'monthly_billing_timing' => 'advance',
            'total_amount' => 10000000, // 833333.33 x 11 + final remainder
            'use_rate_plan' => false,
            'booking_mode' => 'immediate',
        ]);
        $createRes->assertStatus(201);
        $rentalId = $createRes->json('data.id');
        $rental = Rental::findOrFail($rentalId);

        $this->assertTrue($rental->auto_monthly_billing);
        $this->assertEquals(12, $rental->billing_total_periods);
        $this->assertEquals(1, $rental->billing_issued_periods);
        $this->assertEquals(1, RentalInvoice::where('rental_id', $rentalId)->count());

        // Pending receivables at creation must be ONLY month #1 (833,333.33), NOT 10,000,000!
        $pendingAtStart = (float) FinancialTransaction::where('rental_id', $rentalId)->where('payment_status', 'pending')->sum('amount');
        $this->assertEquals(833333.33, $pendingAtStart);

        // Simulate Feb 28: Period #2 is due (because Jan 31 + 1 month no overflow = Feb 28)
        $this->artisan('rentals:process-billing', ['--as-of' => '2027-02-28 09:00:00'])
            ->assertExitCode(0);

        $this->assertEquals(2, RentalInvoice::where('rental_id', $rentalId)->count());

        // Idempotency: re-running same timestamp must NOT create Period #2 twice
        $this->artisan('rentals:process-billing', ['--as-of' => '2027-02-28 18:00:00'])
            ->assertExitCode(0);
        $this->assertEquals(2, RentalInvoice::where('rental_id', $rentalId)->count());

        // Manual endpoint triggers Period #3
        $manualRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/generate-next-invoice");
        $manualRes->assertStatus(201);
        $this->assertEquals(3, $manualRes->json('data.period_sequence'));

        // Fast-forward past contract end to issue remaining periods 4..12
        $this->artisan('rentals:process-billing', ['--as-of' => '2028-02-01 00:00:00'])
            ->assertExitCode(0);

        $rental->refresh();
        $this->assertEquals(12, $rental->billing_issued_periods);
        $this->assertNull($rental->next_billing_at);

        $allInvoices = RentalInvoice::where('rental_id', $rentalId)->orderBy('period_sequence')->get();
        $this->assertCount(12, $allInvoices);

        // Exact sum invariant across 12 periods with remainder handled on final period
        $this->assertEquals(10000000.0, round((float) $allInvoices->sum('total_amount'), 2));
        $this->assertEquals(
            10000000.0,
            round((float) FinancialTransaction::where('rental_id', $rentalId)->where('is_escrow', false)->sum('amount'), 2)
        );
    }

    public function test_yearly_arrears_early_completion_emits_prorata_and_stops_schedule(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        $createRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'PT Arrears Jaya',
            'customer_phone' => '081177766655',
            'identity_card_number' => '3174010101900004',
            'start_date' => now()->subDays(15)->toIso8601String(),
            'duration_unit' => 'yearly',
            'duration_value' => 1,
            'billing_cycle' => 'monthly_invoice',
            'auto_monthly_billing' => true,
            'monthly_billing_timing' => 'arrears',
            'total_amount' => 12000000, // 1,000,000 / month
            'use_rate_plan' => false,
            'booking_mode' => 'immediate',
        ]);
        $createRes->assertStatus(201);
        $rentalId = $createRes->json('data.id');

        // Arrears emits 0 invoices at start
        $this->assertEquals(0, RentalInvoice::where('rental_id', $rentalId)->count());

        // Early completion after ~15 days emits closing pro-rata invoice (~500k) and clears next_billing_at
        $completeRes = $this->actingAs($owner, 'sanctum')->postJson("/api/v1/rentals/{$rentalId}/complete", [
            'settlement_mode' => 'keep_receivable',
        ]);
        $completeRes->assertStatus(200);

        $rental = Rental::findOrFail($rentalId);
        $this->assertNull($rental->next_billing_at);

        $proRataInvoice = RentalInvoice::where('rental_id', $rentalId)->first();
        $this->assertNotNull($proRataInvoice);
        $this->assertGreaterThan(400000, (float) $proRataInvoice->total_amount);
        $this->assertLessThan(600000, (float) $proRataInvoice->total_amount);
    }

    public function test_demo_seeder_is_idempotent_and_process_billing_endpoint_simulates_cron(): void
    {
        $owner = $this->makeUser('owner');
        $this->makeVehicle(['plate_number' => 'B 1111 DM']);
        $this->makeVehicle(['plate_number' => 'B 2222 DM']);
        $this->makeVehicle(['plate_number' => 'B 3333 DM']);
        $this->makeVehicle(['plate_number' => 'B 4444 DM']);
        $this->makeVehicle(['plate_number' => 'B 5555 DM']);

        $this->seed(\Database\Seeders\BillingAndReportsDemoSeeder::class);
        $this->seed(\Database\Seeders\BillingAndReportsDemoSeeder::class);

        $this->assertEquals(1, Rental::where('rental_code', 'RNT-DEMO-YR01')->count());
        $yr1 = Rental::where('rental_code', 'RNT-DEMO-YR01')->firstOrFail();
        $this->assertEquals(3, $yr1->billing_issued_periods);

        // Trigger simulation endpoint as of today -> Period #4 should be emitted immediately
        $simRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals/process-billing', [
            'as_of' => now()->toIso8601String(),
        ]);
        $simRes->assertStatus(200);
        $this->assertEquals(1, $simRes->json('summary.invoices_issued'));
        $this->assertDatabaseHas('security_audit_logs', ['action' => 'RECURRING_BILLING_SIMULATED']);

        $yr1->refresh();
        $this->assertEquals(4, $yr1->billing_issued_periods);
    }
}
