<?php

namespace Tests\Feature;

use App\Models\Driver;
use App\Models\DriverTripAdvance;
use App\Models\FinancialTransaction;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase1CrudTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $role): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(['role' => $role]);
        $user->assignRole($role);

        return $user;
    }

    private function makeVehicle(array $overrides = []): Vehicle
    {
        return Vehicle::create(array_merge([
            'plate_number' => 'B ' . rand(1000, 9999) . ' P1',
            'brand' => 'Toyota',
            'model' => 'Innova Zenix',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 650000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ], $overrides));
    }

    private function makeDriver(array $overrides = []): Driver
    {
        return Driver::create(array_merge([
            'driver_code' => 'DRV-' . rand(100, 999),
            'name' => 'Budi Santoso',
            'phone_masked' => '0812****8899',
            'phone_encrypted' => '081277778899',
            'license_number_encrypted' => '123456789012',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 4500000,
            'status' => 'available',
        ], $overrides));
    }

    public function test_vehicle_update_and_soft_delete_guards(): void
    {
        $manager = $this->makeUser('fleet_manager');
        $vehicle = $this->makeVehicle(['plate_number' => 'B 1111 AAA', 'daily_rate' => 500000]);
        VehicleRatePlan::create(['vehicle_id' => $vehicle->id, 'daily_rate' => 500000]);

        $updateRes = $this->actingAs($manager, 'sanctum')
            ->patchJson("/api/v1/vehicles/{$vehicle->id}", [
                'plate_number' => 'B 2222 BBB',
                'color' => 'Hitam Metalik',
                'daily_rate' => 750000,
            ]);

        $updateRes->assertOk()
            ->assertJsonPath('data.plate_number', 'B 2222 BBB')
            ->assertJsonPath('data.color', 'Hitam Metalik');
        $this->assertEquals(750000.0, (float) $vehicle->ratePlan()->first()->daily_rate);

        // Cannot archive when open work order exists
        $wo = MaintenanceWorkOrder::create([
            'work_order_code' => 'WO-TEST-01',
            'vehicle_id' => $vehicle->id,
            'type' => 'routine_service',
            'title' => 'Servis 10rb',
            'status' => 'open',
            'created_by' => $manager->id,
        ]);

        $this->actingAs($manager, 'sanctum')
            ->deleteJson("/api/v1/vehicles/{$vehicle->id}")
            ->assertStatus(422);

        $wo->update(['status' => 'completed']);

        // Cannot archive while rented
        $vehicle->update(['status' => Vehicle::STATUS_RENTED]);
        $this->actingAs($manager, 'sanctum')
            ->deleteJson("/api/v1/vehicles/{$vehicle->id}")
            ->assertStatus(422);

        // Available vehicle archives cleanly (SoftDeletes)
        $vehicle->update(['status' => Vehicle::STATUS_AVAILABLE]);
        $this->actingAs($manager, 'sanctum')
            ->deleteJson("/api/v1/vehicles/{$vehicle->id}", ['reason' => 'Unit dijual'])
            ->assertOk();

        $this->assertSoftDeleted('vehicles', ['id' => $vehicle->id]);

        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/vehicles')
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_driver_full_update_and_soft_delete_guards(): void
    {
        $owner = $this->makeUser('owner');
        $driver = $this->makeDriver(['driver_code' => 'DRV-501']);

        // Partial update preserves existing encrypted phone when phone omitted
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/drivers/{$driver->id}", [
                'name' => 'Budi Santoso Sr.',
                'license_type' => 'SIM B1',
                'base_salary' => 5200000,
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Budi Santoso Sr.')
            ->assertJsonPath('data.license_type', 'SIM B1')
            ->assertJsonPath('data.phone', '081277778899');

        // Block setting on_leave/inactive or deleting while on_duty
        $driver->update(['status' => 'on_duty']);
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/drivers/{$driver->id}", ['status' => 'inactive'])
            ->assertStatus(422);
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/drivers/{$driver->id}")
            ->assertStatus(422);

        $driver->update(['status' => 'available']);
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/drivers/{$driver->id}", ['reason' => 'Resign'])
            ->assertOk();

        $this->assertSoftDeleted('drivers', ['id' => $driver->id]);
        $this->assertDatabaseHas('drivers', ['id' => $driver->id, 'status' => 'inactive']);
    }

    public function test_rental_update_driver_reassignment_and_cancel_workflow(): void
    {
        $owner = $this->makeUser('owner');
        $vehicle = $this->makeVehicle();
        $driver1 = $this->makeDriver(['driver_code' => 'DRV-601']);
        $driver2 = $this->makeDriver(['driver_code' => 'DRV-602', 'name' => 'Agus Pramono']);

        // Create corporate invoiced rental with driver1
        $createRes = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/v1/rentals', [
                'vehicle_id' => $vehicle->id,
                'driver_id' => $driver1->id,
                'driver_mode' => 'with_driver',
                'billing_cycle' => 'monthly_invoice',
                'customer_name' => 'PT Maju Terus',
                'customer_phone' => '081299990000',
                'identity_card_number' => '3174010101010001',
                'start_date' => now()->toIso8601String(),
                'end_date' => now()->addDays(2)->toIso8601String(),
                'deposit_amount' => 1000000,
            ])
            ->assertCreated();

        $rentalId = $createRes->json('data.id');
        $this->assertEquals('on_duty', $driver1->fresh()->status);
        $this->assertEquals(Vehicle::STATUS_RENTED, $vehicle->fresh()->status);

        // Edit rental: reassign driver1 -> driver2, update notes
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/rentals/{$rentalId}", [
                'driver_id' => $driver2->id,
                'corporate_reference' => 'PO-CORP-99',
                'route_notes' => 'Rute Bandung PP',
            ])
            ->assertOk()
            ->assertJsonPath('data.driver_id', $driver2->id)
            ->assertJsonPath('data.corporate_reference', 'PO-CORP-99');

        $this->assertEquals('available', $driver1->fresh()->status);
        $this->assertEquals('on_duty', $driver2->fresh()->status);

        // Block cancel while open trip advance exists
        $advance = DriverTripAdvance::create([
            'advance_code' => 'ADV-BLK-1',
            'rental_id' => $rentalId,
            'driver_id' => $driver2->id,
            'cash_advance_amount' => 250000,
            'status' => 'issued',
        ]);

        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/cancel", [
                'reason' => 'Penyewa batal mendadak',
            ])
            ->assertStatus(422);

        $advance->update(['status' => 'settled', 'settled_at' => now()]);

        // Cancel rental succeeds cleanly
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/rentals/{$rentalId}/cancel", [
                'reason' => 'Penyewa batal mendadak',
                'deposit_action' => 'refunded',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.cancellation_reason', 'Penyewa batal mendadak')
            ->assertJsonPath('data.deposit_status', 'refunded');

        $this->assertEquals(Vehicle::STATUS_AVAILABLE, $vehicle->fresh()->status);
        $this->assertEquals('available', $driver2->fresh()->status);

        $invoice = RentalInvoice::where('rental_id', $rentalId)->first();
        $this->assertEquals('void', $invoice->status);

        $pendingTrx = FinancialTransaction::where('rental_id', $rentalId)->first();
        $this->assertEquals('rejected', $pendingTrx->approval_status);
    }
}
