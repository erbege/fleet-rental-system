<?php

namespace Tests\Feature;

use App\Models\Driver;
use App\Models\Garage;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class ArchivedRestoreTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $role, array $overrides = []): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(array_merge([
            'role' => $role,
            'is_active' => true,
        ], $overrides));
        $user->assignRole($role);

        return $user;
    }

    private function makeVehicle(array $overrides = []): Vehicle
    {
        return Vehicle::create(array_merge([
            'plate_number' => 'B ' . rand(1000, 9999) . ' ARC',
            'brand' => 'Toyota',
            'model' => 'Zenix',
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
            'driver_code' => 'DRV-ARC-' . rand(100, 999),
            'name' => 'Hendra Wijaya',
            'phone_masked' => '0812****4455',
            'phone_encrypted' => '081233334455',
            'license_number_encrypted' => '998877665544',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 4500000,
            'status' => 'available',
        ], $overrides));
    }

    public function test_vehicle_archived_list_restore_and_non_trashed_guard(): void
    {
        $manager = $this->makeUser('fleet_manager');
        $activeVehicle = $this->makeVehicle(['plate_number' => 'B 1001 ACT']);
        $archivedVehicle = $this->makeVehicle([
            'plate_number' => 'B 1002 ARC',
            'status' => Vehicle::STATUS_RENTED,
        ]);
        $archivedVehicle->delete();

        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/vehicles/archived')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $archivedVehicle->id)
            ->assertJsonPath('data.0.plate_number', 'B 1002 ARC');

        // Guard: restoring an active (non-trashed) vehicle returns 422
        $this->actingAs($manager, 'sanctum')
            ->postJson("/api/v1/vehicles/{$activeVehicle->id}/restore")
            ->assertStatus(422);

        // Restore trashed vehicle resets stale 'rented' status to 'available'
        $this->actingAs($manager, 'sanctum')
            ->postJson("/api/v1/vehicles/{$archivedVehicle->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.id', $archivedVehicle->id)
            ->assertJsonPath('data.status', Vehicle::STATUS_AVAILABLE);

        $this->assertNotSoftDeleted('vehicles', ['id' => $archivedVehicle->id]);
    }

    public function test_driver_archived_list_restore_and_non_trashed_guard(): void
    {
        $manager = $this->makeUser('fleet_manager');
        $activeDriver = $this->makeDriver(['driver_code' => 'DRV-ACT1']);
        $archivedDriver = $this->makeDriver(['driver_code' => 'DRV-ARC1']);

        $this->actingAs($manager, 'sanctum')
            ->deleteJson("/api/v1/drivers/{$archivedDriver->id}", ['reason' => 'Resign sementara'])
            ->assertOk();

        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/drivers/archived')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $archivedDriver->id)
            ->assertJsonPath('data.0.driver_code', 'DRV-ARC1');

        $this->assertNotNull(
            $this->actingAs($manager, 'sanctum')
                ->getJson('/api/v1/drivers/archived')
                ->json('data.0.deleted_at')
        );

        // Guard: restoring an active driver fails with 422
        $this->actingAs($manager, 'sanctum')
            ->postJson("/api/v1/drivers/{$activeDriver->id}/restore")
            ->assertStatus(422);

        // Restore sets status back to available
        $this->actingAs($manager, 'sanctum')
            ->postJson("/api/v1/drivers/{$archivedDriver->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.status', 'available');

        $this->assertNotSoftDeleted('drivers', ['id' => $archivedDriver->id]);
    }

    public function test_garage_archived_list_and_primary_uniqueness_on_restore(): void
    {
        $owner = $this->makeUser('owner');
        $currentPrimary = Garage::create([
            'code' => 'GAR-MAIN',
            'name' => 'Garasi Utama Baru',
            'latitude' => -6.2088,
            'longitude' => 106.8456,
            'is_primary' => true,
            'is_active' => true,
        ]);
        $archivedWasPrimary = Garage::create([
            'code' => 'GAR-OLD',
            'name' => 'Garasi Lama',
            'latitude' => -6.3000,
            'longitude' => 106.9000,
            'is_primary' => true,
            'is_active' => false,
        ]);
        $archivedWasPrimary->delete();

        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/admin/garages/archived')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.code', 'GAR-OLD');

        // Guard: non-trashed garage returns 422
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/admin/garages/{$currentPrimary->id}/restore")
            ->assertStatus(422);

        // Restore must preserve current primary garage exclusivity and mark restored active
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/admin/garages/{$archivedWasPrimary->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.is_active', true)
            ->assertJsonPath('data.is_primary', false);

        $this->assertTrue((bool) $currentPrimary->fresh()->is_primary);
        $this->assertNotSoftDeleted('garages', ['id' => $archivedWasPrimary->id]);
    }

    public function test_user_archived_list_restore_and_rbac_guard(): void
    {
        $owner = $this->makeUser('owner');
        $manager = $this->makeUser('fleet_manager');
        $targetUser = $this->makeUser('finance', ['email' => 'archived.fin@fleet.test']);

        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/users/{$targetUser->id}")
            ->assertOk();

        // Non-owner cannot list or restore archived users
        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/admin/users/archived')
            ->assertForbidden();

        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/admin/users/archived')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.email', 'archived.fin@fleet.test');

        // Guard: non-trashed owner returns 422
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/admin/users/{$owner->id}/restore")
            ->assertStatus(422);

        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/admin/users/{$targetUser->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.email', 'archived.fin@fleet.test')
            ->assertJsonPath('data.is_active', true);

        $this->assertNotSoftDeleted('users', ['id' => $targetUser->id]);
    }
}
