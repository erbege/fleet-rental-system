<?php

namespace Tests\Feature;

use App\Models\FinancialTransaction;
use App\Models\Garage;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase2CrudTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $role, array $overrides = []): User
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        $user = User::factory()->create(array_merge(['role' => $role, 'is_active' => true], $overrides));
        $user->assignRole($role);

        return $user;
    }

    private function makeVehicle(): Vehicle
    {
        return Vehicle::create([
            'plate_number' => 'B ' . rand(1000, 9999) . ' P2',
            'brand' => 'Honda',
            'model' => 'HR-V RS',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 600000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_IN_GARAGE,
            'last_speed_kmh' => 0,
        ]);
    }

    public function test_work_order_edit_and_cancel_workflow(): void
    {
        $garageStaff = $this->makeUser('garage_staff');
        $vehicle = $this->makeVehicle();

        $wo = MaintenanceWorkOrder::create([
            'work_order_code' => 'WO-P2-001',
            'vehicle_id' => $vehicle->id,
            'type' => 'routine_service',
            'title' => 'Ganti Oli',
            'vendor_name' => 'Bengkel A',
            'estimated_cost' => 450000,
            'status' => 'open',
            'created_by' => $garageStaff->id,
        ]);

        // Edit open WO succeeds
        $this->actingAs($garageStaff, 'sanctum')
            ->patchJson("/api/v1/garage/work-orders/{$wo->id}", [
                'title' => 'Ganti Oli & Filter',
                'vendor_name' => 'Bengkel Resmi Honda',
                'estimated_cost' => 650000,
            ])
            ->assertOk()
            ->assertJsonPath('data.title', 'Ganti Oli & Filter')
            ->assertJsonPath('data.vendor_name', 'Bengkel Resmi Honda');

        // Start WO -> editing is blocked (422)
        $this->actingAs($garageStaff, 'sanctum')
            ->patchJson("/api/v1/garage/work-orders/{$wo->id}/status", ['status' => 'in_progress'])
            ->assertOk();

        $this->actingAs($garageStaff, 'sanctum')
            ->patchJson("/api/v1/garage/work-orders/{$wo->id}", ['title' => 'Harus Ditolak'])
            ->assertStatus(422);

        // Cancel open WO succeeds
        $wo2 = MaintenanceWorkOrder::create([
            'work_order_code' => 'WO-P2-002',
            'vehicle_id' => $vehicle->id,
            'type' => 'repair',
            'title' => 'Salah Input WO',
            'estimated_cost' => 100000,
            'status' => 'open',
            'created_by' => $garageStaff->id,
        ]);

        $this->actingAs($garageStaff, 'sanctum')
            ->patchJson("/api/v1/garage/work-orders/{$wo2->id}/status", [
                'status' => 'cancelled',
                'notes' => 'Duplikat WO',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');
    }

    public function test_user_update_deactivation_login_block_and_last_owner_guard(): void
    {
        $owner = $this->makeUser('owner', ['email' => 'owner1@fleet.test']);
        $staff = $this->makeUser('finance', ['email' => 'fin@fleet.test']);
        $staffToken = $staff->createToken('web')->plainTextToken;

        // Owner cannot deactivate or delete self
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/admin/users/{$owner->id}", ['is_active' => false])
            ->assertStatus(422);
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/users/{$owner->id}")
            ->assertStatus(422);

        // Owner updates staff profile, resets password, and deactivates staff
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/admin/users/{$staff->id}", [
                'name' => 'Staff Finance Updated',
                'password' => 'newpass123',
                'is_active' => false,
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Staff Finance Updated')
            ->assertJsonPath('data.is_active', false);

        // Staff tokens were revoked
        $this->assertDatabaseCount('personal_access_tokens', 0);

        // Disabled user blocked at login (403)
        $this->postJson('/api/v1/auth/login', [
            'email' => 'fin@fleet.test',
            'password' => 'newpass123',
        ])->assertStatus(403);

        // Soft-delete staff succeeds cleanly
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/users/{$staff->id}")
            ->assertOk();
        $this->assertSoftDeleted('users', ['id' => $staff->id]);

        unset($staffToken);
    }

    public function test_garage_update_and_delete_guards(): void
    {
        $owner = $this->makeUser('owner');
        $g1 = Garage::create([
            'code' => 'GAR-1',
            'name' => 'Garasi Pusat',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'is_primary' => true,
            'is_active' => true,
        ]);
        $g2 = Garage::create([
            'code' => 'GAR-2',
            'name' => 'Garasi Selatan',
            'latitude' => -6.3,
            'longitude' => 106.8,
            'is_primary' => false,
            'is_active' => true,
        ]);

        // Primary garage cannot be deleted while another exists
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/garages/{$g1->id}")
            ->assertStatus(422);

        // Edit g2 and make it primary
        $this->actingAs($owner, 'sanctum')
            ->patchJson("/api/v1/admin/garages/{$g2->id}", [
                'name' => 'Garasi Selatan Baru',
                'is_primary' => true,
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Garasi Selatan Baru')
            ->assertJsonPath('data.is_primary', true);

        $this->assertFalse($g1->fresh()->is_primary);

        // Block deleting g1 if active rental uses it
        $v = $this->makeVehicle();
        Rental::create([
            'rental_code' => 'RNT-GAR-BLK',
            'vehicle_id' => $v->id,
            'pickup_garage_id' => $g1->id,
            'return_garage_id' => $g1->id,
            'customer_name' => 'Andi',
            'customer_phone_masked' => '0812****1111',
            'customer_phone_encrypted' => '081233331111',
            'identity_card_number_encrypted' => '3174000011112222',
            'start_date' => now(),
            'end_date' => now()->addDay(),
            'status' => 'active',
        ]);

        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/garages/{$g1->id}")
            ->assertStatus(422);

        Rental::where('rental_code', 'RNT-GAR-BLK')->update(['status' => 'completed']);

        // Now soft-delete g1 succeeds and historical rental still resolves pickupGarage
        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/v1/admin/garages/{$g1->id}")
            ->assertOk();
        $this->assertSoftDeleted('garages', ['id' => $g1->id]);
        $this->assertEquals('Garasi Pusat', Rental::first()->pickupGarage->name);
    }

    public function test_finance_transaction_void_excludes_from_profit_loss(): void
    {
        $owner = $this->makeUser('owner');
        $finance = $this->makeUser('finance');

        $trx = FinancialTransaction::create([
            'transaction_code' => 'TRX-VOID-1',
            'type' => 'expense',
            'category' => 'maintenance',
            'amount' => 750000,
            'payment_status' => 'paid',
            'approval_status' => 'approved',
            'notes' => 'Salah catat biaya',
            'transaction_date' => now(),
            'created_by' => $finance->id,
        ]);

        // Finance role cannot void directly (owner-only segregation of duties)
        $this->actingAs($finance, 'sanctum')
            ->postJson("/api/v1/finance/transactions/{$trx->id}/void", ['reason' => 'Duplikat'])
            ->assertStatus(403);

        // Owner voids transaction cleanly
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/finance/transactions/{$trx->id}/void", ['reason' => 'Input ganda kas'])
            ->assertOk()
            ->assertJsonPath('data.approval_status', 'rejected')
            ->assertJsonPath('data.void_reason', 'Input ganda kas');

        // Excluded from Profit & Loss summary
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/finance/reports/profit-loss')
            ->assertOk()
            ->assertJsonPath('summary.total_expense', 0);

        // Cannot void twice
        $this->actingAs($owner, 'sanctum')
            ->postJson("/api/v1/finance/transactions/{$trx->id}/void", ['reason' => 'Void lagi'])
            ->assertStatus(422);
    }
}
