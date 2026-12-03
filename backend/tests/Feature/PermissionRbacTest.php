<?php

namespace Tests\Feature;

use App\Models\Driver;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use App\Support\PermissionCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class PermissionRbacTest extends TestCase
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

    public function test_custom_role_receives_exact_assigned_spatie_permissions(): void
    {
        $owner = $this->makeUser('owner');
        PermissionCatalog::syncDefaults();

        // Owner creates a custom role via Admin endpoint & assigns partial permissions
        $roleRes = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/v1/admin/roles', [
                'name' => 'regional_auditor',
                'permissions' => ['audit.view', 'finance.view', 'vehicles.manage'],
            ])
            ->assertCreated();

        $customRoleId = $roleRes->json('data.id');

        $auditorUser = User::factory()->create([
            'email' => 'auditor@fleet.test',
            'role' => 'regional_auditor',
            'is_active' => true,
        ]);
        $auditorUser->assignRole('regional_auditor');

        // Granted endpoints succeed
        $this->actingAs($auditorUser, 'sanctum')
            ->getJson('/api/v1/activity-logs')
            ->assertOk();

        $this->actingAs($auditorUser, 'sanctum')
            ->getJson('/api/v1/finance/reports/profit-loss')
            ->assertOk();

        $vehRes = $this->actingAs($auditorUser, 'sanctum')
            ->postJson('/api/v1/vehicles', [
                'plate_number' => 'B 5555 CUS',
                'brand' => 'Honda',
                'model' => 'WR-V',
                'year' => 2025,
                'transmission' => 'automatic',
                'daily_rate' => 450000,
                'device_imei' => '555666777888999',
            ])
            ->assertCreated();
        $vehicleId = $vehRes->json('data.id');

        // PII on Rental remains masked unless rentals.view_pii is also granted
        $rental = Rental::create([
            'rental_code' => 'RNT-CUS-01',
            'vehicle_id' => $vehicleId,
            'customer_name' => 'Andi Pratama',
            'customer_phone_masked' => '0812****8899',
            'customer_phone_encrypted' => '081299998899',
            'identity_card_number_encrypted' => '3174010101900001',
            'start_date' => now(),
            'end_date' => now()->addDay(),
            'status' => 'active',
            'total_amount' => 450000,
            'deposit_amount' => 500000,
            'deposit_status' => 'held',
        ]);

        $this->actingAs($auditorUser, 'sanctum')
            ->getJson("/api/v1/rentals/{$rental->id}")
            ->assertOk()
            ->assertJsonPath('data.customer_phone', '0812****8899');

        // Ungranted permissions return 403 Forbidden
        $this->actingAs($auditorUser, 'sanctum')
            ->postJson('/api/v1/finance/transactions', [
                'type' => 'expense',
                'category' => 'maintenance',
                'amount' => 100000,
            ])
            ->assertForbidden();

        $this->actingAs($auditorUser, 'sanctum')
            ->postJson("/api/v1/vehicles/{$vehicleId}/engine-cutoff", [
                'mode' => 'arm_standby',
                'reason' => 'Testing unauthorized cutoff',
            ])
            ->assertForbidden();

        $this->actingAs($auditorUser, 'sanctum')
            ->getJson('/api/v1/admin/users')
            ->assertForbidden();

        // Dynamically revoke 'audit.view' from custom role and confirm immediate 403
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/admin/roles/{$customRoleId}/permissions", [
                'permissions' => ['finance.view'],
            ])
            ->assertOk();

        $this->actingAs($auditorUser->fresh(), 'sanctum')
            ->getJson('/api/v1/activity-logs')
            ->assertForbidden();
    }

    public function test_owner_always_retains_super_admin_access_and_cannot_be_locked_out(): void
    {
        $owner = $this->makeUser('owner');
        $ownerRole = Role::findByName('owner', 'web');

        // Owner role permissions cannot be stripped via API
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/admin/roles/{$ownerRole->id}/permissions", [
                'permissions' => ['finance.view'],
            ])
            ->assertStatus(422);

        // Even if permissions were manually cleared at DB level, Gate::before + User bypass keep Owner unrestricted
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        $ownerRole->syncPermissions([]);
        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        $freshOwner = $owner->fresh();
        $this->assertTrue($freshOwner->checkPermissionTo('vehicles.view_imei'));

        $this->actingAs($freshOwner, 'sanctum')
            ->getJson('/api/v1/activity-logs')
            ->assertOk();

        $this->actingAs($freshOwner, 'sanctum')
            ->getJson('/api/v1/admin/roles')
            ->assertOk();

        $meRes = $this->actingAs($freshOwner, 'sanctum')
            ->getJson('/api/v1/auth/me')
            ->assertOk();

        $this->assertCount(count(PermissionCatalog::PERMISSIONS), $meRes->json('permissions'));
    }
}
