<?php

namespace Tests\Feature;

use App\Models\Driver;
use App\Models\DriverTripAdvance;
use App\Models\Geofence;
use App\Models\OperationalWallet;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase3CrudTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $role): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(['role' => $role, 'is_active' => true]);
        $user->assignRole($role);

        return $user;
    }

    public function test_geofence_update_toggle_and_delete(): void
    {
        $manager = $this->makeUser('fleet_manager');
        $fence = Geofence::create([
            'name' => 'Jabodetabek',
            'center_lat' => -6.2088,
            'center_lng' => 106.8456,
            'radius_meters' => 15000,
            'is_active' => true,
        ]);

        $this->actingAs($manager, 'sanctum')
            ->patchJson("/api/v1/geofences/{$fence->id}", [
                'name' => 'Jabodetabek Extended',
                'radius_meters' => 25000,
                'is_active' => false,
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Jabodetabek Extended')
            ->assertJsonPath('data.radius_meters', 25000)
            ->assertJsonPath('data.is_active', false);

        $this->actingAs($manager, 'sanctum')
            ->deleteJson("/api/v1/geofences/{$fence->id}")
            ->assertOk();

        $this->assertDatabaseMissing('geofences', ['id' => $fence->id]);
    }

    public function test_operational_wallet_edit_deactivate_and_topup_guard(): void
    {
        $finance = $this->makeUser('finance');
        $vehicle = Vehicle::create([
            'plate_number' => 'B 3333 WLT',
            'brand' => 'Toyota',
            'model' => 'Avanza',
            'year' => 2024,
            'transmission' => 'automatic',
            'daily_rate' => 500000,
            'device_imei' => '999000111222333',
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);
        $driver = Driver::create([
            'driver_code' => 'DRV-W1',
            'name' => 'Dedi',
            'phone_masked' => '0812****3333',
            'phone_encrypted' => '081244443333',
            'license_number_encrypted' => 'SIM-W1',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 4000000,
            'status' => 'available',
        ]);
        $rental = Rental::create([
            'rental_code' => 'RNT-WLT-1',
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver->id,
            'customer_name' => 'Citra',
            'customer_phone_masked' => '0812****9999',
            'customer_phone_encrypted' => '081200009999',
            'identity_card_number_encrypted' => '3174000099990001',
            'start_date' => now(),
            'end_date' => now()->addDay(),
            'status' => 'active',
        ]);

        $wallet = OperationalWallet::create([
            'wallet_code' => 'ETOLL-01',
            'type' => 'e_toll_card',
            'name' => 'Mandiri e-Money 01',
            'card_or_account_number' => '6032-9988',
            'current_balance' => 200000,
            'is_active' => true,
        ]);

        // Edit wallet name & vehicle assignment
        $this->actingAs($finance, 'sanctum')
            ->patchJson("/api/v1/wallets/{$wallet->id}", [
                'name' => 'Mandiri e-Money Unit Avanza',
                'vehicle_id' => $vehicle->id,
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Mandiri e-Money Unit Avanza')
            ->assertJsonPath('data.vehicle_id', $vehicle->id);

        // Block deactivation while referenced in active trip advance
        $advance = DriverTripAdvance::create([
            'advance_code' => 'ADV-WLT-1',
            'rental_id' => $rental->id,
            'driver_id' => $driver->id,
            'etoll_wallet_id' => $wallet->id,
            'etoll_allocated_amount' => 100000,
            'status' => 'issued',
        ]);

        $this->actingAs($finance, 'sanctum')
            ->patchJson("/api/v1/wallets/{$wallet->id}", ['is_active' => false])
            ->assertStatus(422);

        $advance->update(['status' => 'settled', 'settled_at' => now()]);

        // Deactivate succeeds, and top-up on inactive wallet is blocked (422)
        $this->actingAs($finance, 'sanctum')
            ->patchJson("/api/v1/wallets/{$wallet->id}", ['is_active' => false])
            ->assertOk()
            ->assertJsonPath('data.is_active', false);

        $this->actingAs($finance, 'sanctum')
            ->postJson("/api/v1/wallets/{$wallet->id}/topup", ['amount' => 100000])
            ->assertStatus(422);
    }

    public function test_role_delete_guards_core_and_assigned_roles(): void
    {
        $owner = $this->makeUser('owner');
        $coreFleet = Role::firstOrCreate(['name' => 'fleet_manager', 'guard_name' => 'web']);

        // Cannot delete core system role
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/roles/{$coreFleet->id}")
            ->assertStatus(422);

        // Create custom role and assign a user
        $custom = Role::create(['name' => 'dispatcher', 'guard_name' => 'web']);
        $user = $this->makeUser('dispatcher');

        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/roles/{$custom->id}")
            ->assertStatus(422);

        // Remove user from custom role -> delete succeeds
        $user->syncRoles([]);
        $user->update(['role' => 'garage_staff']);

        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/roles/{$custom->id}")
            ->assertOk();

        $this->assertDatabaseMissing('roles', ['id' => $custom->id]);
    }
}
