<?php

namespace Tests\Feature;

use App\Models\CompanySetting;
use App\Models\DepositMovement;
use App\Models\Driver;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\RentalVehicleAssignment;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase2ScheduledBookingTest extends TestCase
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
            'plate_number' => 'B '.rand(1000, 9999).' P2',
            'brand' => 'Toyota',
            'model' => 'Alphard',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 1500000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ], $overrides));

        VehicleRatePlan::create([
            'vehicle_id' => $vehicle->id,
            'daily_rate' => $vehicle->daily_rate,
            'driver_daily_fee' => 250000,
            'all_in_daily_surcharge' => 350000,
        ]);

        return $vehicle;
    }

    private function makeDriver(array $overrides = []): Driver
    {
        return Driver::create(array_merge([
            'driver_code' => 'DRV-'.rand(100, 999),
            'name' => 'Agus Supriyanto',
            'phone_masked' => '0812****4455',
            'phone_encrypted' => '081233334455',
            'license_number_encrypted' => '123456789012',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 4500000,
            'status' => 'available',
        ], $overrides));
    }

    public function test_scheduled_all_in_booking_with_escrow_deposit_does_not_lock_unit_or_inflate_pnl(): void
    {
        $owner = $this->makeUser('owner');
        // Unit is currently out on an active rental ending H+1
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_RENTED]);
        $driver = $this->makeDriver(['status' => 'on_duty']);

        Rental::create([
            'rental_code' => 'RNT-LIVE-001',
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Current Customer',
            'customer_phone_masked' => '0811****0000',
            'customer_phone_encrypted' => '08110000000',
            'identity_card_number_encrypted' => '3174000000000001',
            'start_date' => now()->subDay(),
            'end_date' => now()->addDay(),
            'status' => 'active',
            'total_amount' => 3000000,
            'deposit_amount' => 0,
            'deposit_status' => 'held',
            'with_driver' => true,
            'driver_mode' => 'with_driver',
            'service_package' => 'standard',
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'billing_cycle' => 'prepaid',
            'created_by' => $owner->id,
        ]);

        $slotStart = now()->addDays(3)->startOfHour();
        $slotEnd = $slotStart->copy()->addDays(3);

        // Availability endpoint should show both vehicle & driver available for H+3 .. H+6
        $availRes = $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/rentals/availability?start_date='.urlencode($slotStart->toIso8601String()).'&end_date='.urlencode($slotEnd->toIso8601String()));

        $availRes->assertOk()
            ->assertJsonPath('slot.min_turnaround_hours', 3)
            ->assertJsonPath('slot.is_future_booking', true)
            ->assertJsonPath('vehicles.0.id', $vehicle->id)
            ->assertJsonPath('vehicles.0.available_for_slot', true)
            ->assertJsonPath('drivers.0.id', $driver->id)
            ->assertJsonPath('drivers.0.available_for_slot', true);

        // Deposit below policy minimum (500,000) must fail with 422
        $tooSmallDeposit = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Customer A',
            'customer_phone' => '081299998888',
            'identity_card_number' => '3174000000000002',
            'start_date' => $slotStart->toIso8601String(),
            'end_date' => $slotEnd->toIso8601String(),
            'service_package' => 'all_in',
            'driver_mode' => 'with_driver',
            'duration_unit' => 'daily',
            'duration_value' => 3,
            'deposit_amount' => 100000,
        ]);
        $tooSmallDeposit->assertStatus(422);

        // Valid H+3 all-in booking with Rp 500,000 deposit
        $bookRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Customer A',
            'customer_phone' => '081299998888',
            'identity_card_number' => '3174000000000002',
            'start_date' => $slotStart->toIso8601String(),
            'end_date' => $slotEnd->toIso8601String(),
            'service_package' => 'all_in',
            'driver_mode' => 'with_driver',
            'duration_unit' => 'daily',
            'duration_value' => 3,
            'deposit_amount' => 500000,
            'deposit_payment_method' => 'qris',
            'deposit_reference' => 'QRIS-ABC-123',
        ]);

        $bookRes->assertCreated()
            ->assertJsonPath('data.status', 'reserved')
            ->assertJsonPath('data.service_package', 'all_in')
            ->assertJsonPath('data.deposit_amount', 500000)
            ->assertJsonPath('data.deposit_status', 'held');

        $reservedId = $bookRes->json('data.id');

        // Live vehicle & driver remain in their live statuses; no active assignment created yet
        $this->assertEquals(Vehicle::STATUS_RENTED, $vehicle->fresh()->status);
        $this->assertEquals('on_duty', $driver->fresh()->status);
        $this->assertDatabaseCount('rental_vehicle_assignments', 0);

        // Invoice & rental_fee remain pending/issued until check-in activation
        $invoice = RentalInvoice::where('rental_id', $reservedId)->firstOrFail();
        $this->assertEquals('issued', $invoice->status);
        $this->assertEquals(0.0, (float) $invoice->paid_amount);

        $rentalFeeTx = FinancialTransaction::where('rental_id', $reservedId)->where('category', 'rental_fee')->firstOrFail();
        $this->assertEquals('pending', $rentalFeeTx->payment_status);

        // Security deposit recorded as escrow & DepositMovement created
        $escrowTx = FinancialTransaction::where('rental_id', $reservedId)->where('category', 'security_deposit')->firstOrFail();
        $this->assertTrue((bool) $escrowTx->is_escrow);
        $this->assertEquals(500000.0, (float) $escrowTx->amount);

        $movement = DepositMovement::where('rental_id', $reservedId)->firstOrFail();
        $this->assertEquals('received', $movement->movement_type);
        $this->assertEquals('qris', $movement->payment_method);
        $this->assertEquals('QRIS-ABC-123', $movement->reference_number);

        // Profit & Loss MUST exclude both escrow deposit and pending rental fee
        $pnlRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss');
        $pnlRes->assertOk();
        $this->assertEquals(0.0, (float) $pnlRes->json('summary.total_income'));
        $this->assertEquals(0.0, (float) $pnlRes->json('summary.net_profit'));
    }

    public function test_anti_overlap_respects_min_turnaround_hours_buffer(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE]);

        $start1 = now()->addDays(5)->setTime(9, 0);
        $end1 = $start1->copy()->addDays(2); // Day 7 at 09:00

        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'First Booker',
            'customer_phone' => '081200000001',
            'identity_card_number' => '3174000000000010',
            'start_date' => $start1->toIso8601String(),
            'end_date' => $end1->toIso8601String(),
            'deposit_amount' => 500000,
        ])->assertCreated();

        // Overlap within 3h turnaround window (starts at 11:00 -> only 2h gap) must return 409
        $tooCloseStart = $end1->copy()->addHours(2);
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Second Booker Too Close',
            'customer_phone' => '081200000002',
            'identity_card_number' => '3174000000000011',
            'start_date' => $tooCloseStart->toIso8601String(),
            'end_date' => $tooCloseStart->copy()->addDay()->toIso8601String(),
            'deposit_amount' => 500000,
        ])->assertStatus(409);

        // Exactly after 3h turnaround buffer (starts at 12:00) must succeed
        $okStart = $end1->copy()->addHours(3);
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Second Booker Valid',
            'customer_phone' => '081200000003',
            'identity_card_number' => '3174000000000012',
            'start_date' => $okStart->toIso8601String(),
            'end_date' => $okStart->copy()->addDay()->toIso8601String(),
            'deposit_amount' => 500000,
        ])->assertCreated();
    }

    public function test_activate_scheduled_booking_transitions_to_active_and_recognizes_revenue(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_RENTED]);
        $driver = $this->makeDriver(['status' => 'available']);

        $slotStart = now()->addDays(3)->startOfHour();
        $slotEnd = $slotStart->copy()->addDays(2);

        // Book without driver first (TBA driver on check-in)
        $bookRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Corporate Guest',
            'customer_phone' => '081255556666',
            'identity_card_number' => '3174000000000020',
            'start_date' => $slotStart->toIso8601String(),
            'end_date' => $slotEnd->toIso8601String(),
            'service_package' => 'all_in',
            'driver_mode' => 'with_driver',
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'deposit_amount' => 500000,
        ])->assertCreated();

        $rentalId = $bookRes->json('data.id');
        $expectedTotal = (float) $bookRes->json('data.total_amount');

        // Cannot activate while vehicle is still out on another rental (status = rented)
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/activate", [
                'driver_id' => $driver->id,
            ])
            ->assertStatus(409);

        // Previous unit returns -> unit becomes available
        $vehicle->update(['status' => Vehicle::STATUS_AVAILABLE]);

        // Now activate succeeds
        $actRes = $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/activate", [
                'driver_id' => $driver->id,
                'collect_payment' => true,
            ]);

        $actRes->assertOk()
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.driver_id', $driver->id);

        $this->assertEquals(Vehicle::STATUS_RENTED, $vehicle->fresh()->status);
        $this->assertEquals('on_duty', $driver->fresh()->status);
        $this->assertDatabaseHas('rental_vehicle_assignments', [
            'rental_id' => $rentalId,
            'vehicle_id' => $vehicle->id,
        ]);

        // Invoice & rental_fee now paid and reflected in Profit & Loss (escrow excluded)
        $this->assertDatabaseHas('rental_invoices', [
            'rental_id' => $rentalId,
            'status' => 'paid',
        ]);
        $this->assertDatabaseHas('financial_transactions', [
            'rental_id' => $rentalId,
            'category' => 'rental_fee',
            'payment_status' => 'paid',
        ]);

        $pnlRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss');
        $pnlRes->assertOk();
        $this->assertEquals($expectedTotal, (float) $pnlRes->json('summary.total_income'));
    }

    public function test_cancelling_reserved_booking_does_not_release_live_rented_vehicle_and_forfeits_deposit(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_RENTED]);
        $driver = $this->makeDriver(['status' => 'on_duty']);

        // Active walk-in rental holding vehicle & driver today
        Rental::create([
            'rental_code' => 'RNT-ACTIVE-TODAY',
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Live Renter',
            'customer_phone_masked' => '0812****1111',
            'customer_phone_encrypted' => '081211111111',
            'identity_card_number_encrypted' => '3174000000000030',
            'start_date' => now()->subHours(5),
            'end_date' => now()->addDay(),
            'status' => 'active',
            'total_amount' => 1500000,
            'deposit_amount' => 0,
            'deposit_status' => 'held',
            'with_driver' => true,
            'driver_mode' => 'with_driver',
            'created_by' => $owner->id,
        ]);

        // Future reserved booking on H+4
        $bookRes = $this->actingAs($owner, 'sanctum')->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Future Canceller',
            'customer_phone' => '081277776666',
            'identity_card_number' => '3174000000000031',
            'start_date' => now()->addDays(4)->toIso8601String(),
            'end_date' => now()->addDays(6)->toIso8601String(),
            'service_package' => 'all_in',
            'driver_mode' => 'with_driver',
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'deposit_amount' => 500000,
        ])->assertCreated();

        $reservedId = $bookRes->json('data.id');

        // Cancel future booking (default policy forfeit_deposit_on_cancel = true)
        $cancelRes = $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$reservedId}/cancel", [
                'reason' => 'Customer membatalkan perjalanan mendadak',
            ]);

        $cancelRes->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.deposit_status', 'forfeited')
            ->assertJsonPath('data.deposit_forfeited_amount', 500000);

        // Crucially, live vehicle & driver MUST stay rented / on_duty!
        $this->assertEquals(Vehicle::STATUS_RENTED, $vehicle->fresh()->status);
        $this->assertEquals('on_duty', $driver->fresh()->status);

        // Forfeited deposit recognized as cancellation_fee non-escrow income
        $this->assertDatabaseHas('financial_transactions', [
            'rental_id' => $reservedId,
            'category' => 'cancellation_fee',
            'payment_status' => 'paid',
            'is_escrow' => false,
            'amount' => 500000,
        ]);
        $this->assertDatabaseHas('deposit_movements', [
            'rental_id' => $reservedId,
            'movement_type' => 'forfeited',
            'amount' => 500000,
        ]);

        // P&L shows the Rp 500,000 forfeited cancellation income (and NOT the Rp 500,000 escrow receipt)
        $pnlRes = $this->actingAs($owner, 'sanctum')->getJson('/api/v1/finance/reports/profit-loss');
        $pnlRes->assertOk();
        $this->assertEquals(500000.0, (float) $pnlRes->json('summary.total_income'));
    }
}
