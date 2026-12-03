<?php

namespace Tests\Feature;

use App\Models\CompanySetting;
use App\Models\DepositMovement;
use App\Models\FinancialTransaction;
use App\Models\RentalInvoice;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase3DepositReconciliationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        CompanySetting::query()->delete();
        CompanySetting::create([
            'company_name' => 'PT Fleet Rental Indonesia',
            'currency' => 'IDR',
            'default_deposit_amount' => 500000,
            'min_turnaround_hours' => 3,
            'booking_grace_hours' => 2,
            'require_booking_deposit' => true,
            'forfeit_deposit_on_cancel' => true,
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
            'plate_number' => 'B '.rand(1000, 9999).' P3',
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

    public function test_checkout_hold_for_inspection_and_split_partial_refund_reconciliation(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        $rentRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Budi Hartono',
            'customer_phone' => '081288887777',
            'identity_card_number' => '3174000000000101',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'driver_mode' => 'self_drive',
            'service_package' => 'standard',
            'billing_cycle' => 'prepaid',
            'deposit_amount' => 500000,
        ])->assertCreated();

        $rentalId = $rentRes->json('data.id');

        // Return unit with hold_for_inspection and overtime Rp 150,000
        $completeRes = $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/complete", [
                'late_fee' => 150000,
                'deposit_action' => 'hold_for_inspection',
                'notes' => 'Unit kembali telat 2 jam, tunggu cek goresan bumper',
            ]);

        $completeRes->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.deposit_status', 'held');

        // Reconciliation queue shows awaiting count = 1, open invoice 150k, held = 500k
        $queueRes = $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/finance/deposits/reconciliation?filter=awaiting');

        $queueRes->assertOk()
            ->assertJsonPath('summary.awaiting_reconciliation_count', 1)
            ->assertJsonPath('summary.total_escrow_held', 500000)
            ->assertJsonPath('items.0.rental_id', $rentalId)
            ->assertJsonPath('items.0.open_invoice_balance', 150000)
            ->assertJsonPath('items.0.needs_attention', true);

        // Zero-sum guard: sum != 500,000 must fail with 422
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/reconcile-deposit", [
                'apply_amount' => 100000,
                'refund_amount' => 100000,
            ])
            ->assertStatus(422);

        // Proper split settlement: 200,000 applied (150k overtime + 50k cleaning), 300,000 refunded
        $reconcileRes = $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/reconcile-deposit", [
                'apply_amount' => 200000,
                'refund_amount' => 300000,
                'forfeit_amount' => 0,
                'apply_category' => 'cleaning_fee',
                'payment_method' => 'transfer',
                'reference_number' => 'TRF-BCA-9988',
                'notes' => 'Potong overtime 150rb + salon 50rb, refund 300rb',
            ]);

        $reconcileRes->assertOk()
            ->assertJsonPath('data.deposit_status', 'partial_refund')
            ->assertJsonPath('data.deposit_applied_amount', 200000)
            ->assertJsonPath('data.deposit_refunded_amount', 300000)
            ->assertJsonPath('data.deposit_forfeited_amount', 0);

        $this->assertNotNull($reconcileRes->json('data.deposit_reconciled_at'));
        $this->assertCount(3, DepositMovement::where('rental_id', $rentalId)->get());
        $this->assertEquals(0, RentalInvoice::where('rental_id', $rentalId)->where('status', 'issued')->count());

        // P&L shows 1,000,000 base rental + 150,000 late_fee + 50,000 cleaning_fee = 1,200,000
        $pnlRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss')->assertOk();
        $this->assertEquals(1200000.0, (float) $pnlRes->json('summary.total_income'));
        $this->assertEquals(0.0, (float) $pnlRes->json('summary.total_expense'));

        // Re-reconciling already settled deposit must be blocked (422)
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/reconcile-deposit", [
                'refund_amount' => 500000,
            ])
            ->assertStatus(422);

        // Queue awaiting should now be empty
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/finance/deposits/reconciliation?filter=awaiting')
            ->assertOk()
            ->assertJsonPath('summary.awaiting_reconciliation_count', 0)
            ->assertJsonCount(0, 'items');
    }

    public function test_direct_complete_with_damage_fee_and_applied_deposit_does_not_double_count_pnl(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        $rentRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Rina Wijaya',
            'customer_phone' => '081312341234',
            'identity_card_number' => '3174000000000102',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'driver_mode' => 'self_drive',
            'service_package' => 'standard',
            'billing_cycle' => 'prepaid',
            'deposit_amount' => 500000,
        ])->assertCreated();

        $rentalId = $rentRes->json('data.id');

        // Directly complete with damage_fee 200k + deposit_action = applied -> smart split 200k applied / 300k refunded
        $completeRes = $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/complete", [
                'damage_fee' => 200000,
                'deposit_action' => 'applied',
                'notes' => 'Baret velg kanan Rp 200.000 dipotong langsung dari deposit',
            ]);

        $completeRes->assertOk()
            ->assertJsonPath('data.deposit_status', 'partial_refund')
            ->assertJsonPath('data.deposit_applied_amount', 200000)
            ->assertJsonPath('data.deposit_refunded_amount', 300000);

        // Strictly NO double counting of damage_compensation in P&L (1,000,000 + 200,000 = 1,200,000)
        $this->assertEquals(1, FinancialTransaction::where('rental_id', $rentalId)->where('category', 'damage_compensation')->count());
        $pnlRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss')->assertOk();
        $this->assertEquals(1200000.0, (float) $pnlRes->json('summary.total_income'));
    }

    public function test_reconcile_rejects_reserved_booking_and_handles_full_refund(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['daily_rate' => 1000000]);

        // Future reserved booking
        $reservedRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Future Customer',
            'customer_phone' => '081244445555',
            'identity_card_number' => '3174000000000103',
            'start_date' => now()->addDays(4)->toIso8601String(),
            'end_date' => now()->addDays(5)->toIso8601String(),
            'deposit_amount' => 500000,
        ])->assertCreated();

        $reservedId = $reservedRes->json('data.id');

        // Reconcile endpoint must reject 'reserved' contract
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$reservedId}/reconcile-deposit", [
                'refund_amount' => 500000,
            ])
            ->assertStatus(422);

        // Immediate walk-in rental completed cleanly and refunded via reconcile-deposit
        $walkinRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Walkin Customer',
            'customer_phone' => '081266667777',
            'identity_card_number' => '3174000000000104',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'deposit_amount' => 500000,
        ])->assertCreated();

        $walkinId = $walkinRes->json('data.id');

        // Default complete with deposit holds for inspection
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$walkinId}/complete", [])
            ->assertOk()
            ->assertJsonPath('data.deposit_status', 'held');

        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$walkinId}/reconcile-deposit", [
                'refund_amount' => 500000,
                'payment_method' => 'cash',
                'notes' => 'Unit mulus, refund tunai 100%',
            ])
            ->assertOk()
            ->assertJsonPath('data.deposit_status', 'refunded')
            ->assertJsonPath('data.deposit_refunded_amount', 500000);
    }
}
