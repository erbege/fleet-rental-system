<?php

namespace Tests\Feature;

use App\Models\DepositMovement;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class Phase1ScheduledDepositSchemaTest extends TestCase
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

    public function test_company_settings_persists_booking_and_deposit_policies(): void
    {
        $owner = $this->makeUser('owner');

        $this->actingAs($owner, 'sanctum')
            ->putJson('/api/v1/admin/settings', [
                'company_name' => 'AutoFleet Premium',
                'default_deposit_amount' => 750000,
                'min_turnaround_hours' => 4,
                'booking_grace_hours' => 3,
                'require_booking_deposit' => true,
                'forfeit_deposit_on_cancel' => false,
            ])
            ->assertOk()
            ->assertJsonPath('company.min_turnaround_hours', 4)
            ->assertJsonPath('company.booking_grace_hours', 3)
            ->assertJsonPath('company.require_booking_deposit', true)
            ->assertJsonPath('company.forfeit_deposit_on_cancel', false);
    }

    public function test_rentals_supports_reserved_status_and_deposit_escrow_movements(): void
    {
        $finance = $this->makeUser('finance');
        $this->assertTrue($finance->checkPermissionTo('finance.reconcile_deposit'));

        $vehicle = Vehicle::create([
            'plate_number' => 'B 9090 RES',
            'brand' => 'Toyota',
            'model' => 'Alphard',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 2500000,
            'device_imei' => '444555666777888',
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);

        $rental = Rental::create([
            'rental_code' => 'RNT-RES-001',
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Bapak Andi',
            'customer_phone_masked' => '0812****1111',
            'customer_phone_encrypted' => '081200001111',
            'identity_card_number_encrypted' => '3174000011112222',
            'start_date' => now()->addDays(3),
            'end_date' => now()->addDays(6),
            'status' => 'reserved',
            'total_amount' => 7500000,
            'deposit_amount' => 500000,
            'deposit_status' => 'partial_refund',
            'deposit_applied_amount' => 200000,
            'deposit_refunded_amount' => 300000,
            'deposit_reconciled_at' => now(),
            'deposit_reconciled_by' => $finance->id,
            'created_by' => $finance->id,
        ]);

        $escrowTx = FinancialTransaction::create([
            'transaction_code' => 'TRX-ESC-001',
            'type' => 'income',
            'category' => 'security_deposit',
            'amount' => 500000,
            'vehicle_id' => $vehicle->id,
            'rental_id' => $rental->id,
            'payment_status' => 'paid',
            'is_escrow' => true,
            'approval_status' => 'approved',
            'transaction_date' => now(),
            'created_by' => $finance->id,
        ]);

        DepositMovement::create([
            'rental_id' => $rental->id,
            'movement_type' => 'received',
            'amount' => 500000,
            'payment_method' => 'bank_transfer',
            'reference_number' => 'BCA-889900',
            'financial_transaction_id' => $escrowTx->id,
            'created_by' => $finance->id,
        ]);

        $fresh = $rental->fresh()->load('depositMovements');
        $this->assertSame('reserved', $fresh->status);
        $this->assertSame('partial_refund', $fresh->deposit_status);
        $this->assertCount(1, $fresh->depositMovements);
        $this->assertTrue($escrowTx->fresh()->is_escrow);
    }
}
