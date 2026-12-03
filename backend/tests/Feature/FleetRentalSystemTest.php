<?php

namespace Tests\Feature;

use App\Events\VehicleLocationUpdated;
use App\Models\FinancialTransaction;
use App\Models\Geofence;
use App\Models\MaintenanceWorkOrder;
use App\Models\RentalVehicleAssignment;
use App\Models\SecurityAuditLog;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleIncident;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class FleetRentalSystemTest extends TestCase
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
            'plate_number' => 'B ' . rand(1000, 9999) . ' TST',
            'brand' => 'Toyota',
            'model' => 'Avanza',
            'year' => 2024,
            'transmission' => 'automatic',
            'daily_rate' => 500000,
            'device_imei' => (string) rand(100000000000000, 999999999999999),
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ], $overrides));
    }

    public function test_rental_prevents_double_booking_and_follows_state_machine(): void
    {
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);
        $vehicle = $this->makeVehicle();

        $payload = [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Budi Santoso',
            'customer_phone' => '081234567890',
            'identity_card_number' => '3271012345670002',
            'start_date' => now()->toIso8601String(),
            'end_date' => now()->addDays(2)->toIso8601String(),
            'total_amount' => 1000000,
            'deposit_amount' => 500000,
        ];

        $res1 = $this->actingAs($manager)->postJson('/api/v1/rentals', $payload);
        $res1->assertCreated();
        $this->assertEquals(Vehicle::STATUS_RENTED, $vehicle->fresh()->status);

        // Attempt double booking on same vehicle
        $res2 = $this->actingAs($manager)->postJson('/api/v1/rentals', $payload);
        $res2->assertStatus(409);

        // Complete rental -> vehicle moves to in_garage
        $rentalId = $res1->json('data.id');
        $complete = $this->actingAs($manager)->postJson("/api/v1/rentals/{$rentalId}/complete", [
            'deposit_action' => 'refunded',
        ]);
        $complete->assertOk();
        $this->assertEquals(Vehicle::STATUS_IN_GARAGE, $vehicle->fresh()->status);

        // Invalid transition: in_garage -> rented directly must fail
        $badTransition = $this->actingAs($manager)->postJson("/api/v1/vehicles/{$vehicle->id}/status", [
            'new_status' => Vehicle::STATUS_RENTED,
        ]);
        $badTransition->assertStatus(422);
    }

    public function test_pii_is_encrypted_at_rest_and_masked_for_garage_staff(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $garage = $this->makeUser(User::ROLE_GARAGE_STAFF);
        $vehicle = $this->makeVehicle();

        $res = $this->actingAs($owner)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Siti Aminah',
            'customer_phone' => '081298765890',
            'identity_card_number' => '3271012345670002',
            'start_date' => now()->toIso8601String(),
            'end_date' => now()->addDay()->toIso8601String(),
            'total_amount' => 750000,
        ]);
        $res->assertCreated();
        $rentalId = $res->json('data.id');

        // Verify raw DB column is encrypted, not plaintext
        $rawRow = DB::table('rentals')->where('id', $rentalId)->first();
        $this->assertNotEquals('081298765890', $rawRow->customer_phone_encrypted);
        $this->assertNotEquals('3271012345670002', $rawRow->identity_card_number_encrypted);

        // Garage staff sees masked phone, masked KTP, and null total_amount
        $garageView = $this->actingAs($garage)->getJson("/api/v1/rentals/{$rentalId}");
        $garageView->assertOk();
        $this->assertEquals('0812*****890', $garageView->json('data.customer_phone'));
        $this->assertEquals('3271********0002', $garageView->json('data.identity_card_number'));
        $this->assertNull($garageView->json('data.total_amount'));

        // Owner sees decrypted PII and total_amount
        $ownerView = $this->actingAs($owner)->getJson("/api/v1/rentals/{$rentalId}");
        $ownerView->assertOk();
        $this->assertEquals('081298765890', $ownerView->json('data.customer_phone'));
        $this->assertEquals('3271012345670002', $ownerView->json('data.identity_card_number'));
        $this->assertEquals(750000, $ownerView->json('data.total_amount'));
    }

    public function test_engine_cutoff_failsafe_and_gps_telemetry_alerts(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $vehicle = $this->makeVehicle([
            'device_imei' => '999000111222333',
            'last_speed_kmh' => 65.0,
        ]);

        Geofence::create([
            'name' => 'Jakarta Zone',
            'center_lat' => -6.2088,
            'center_lng' => 106.8456,
            'radius_meters' => 10000,
            'is_active' => true,
        ]);

        // Immediate cut-off at 65 km/h must be blocked by fail-safe
        $blocked = $this->actingAs($owner)->postJson("/api/v1/vehicles/{$vehicle->id}/engine-cutoff", [
            'mode' => 'immediate',
            'reason' => 'Emergency test while moving',
        ]);
        $blocked->assertStatus(422);
        $this->assertFalse($vehicle->fresh()->engine_cut_off_active);

        // Arm standby while moving -> armed but not yet active
        $armed = $this->actingAs($owner)->postJson("/api/v1/vehicles/{$vehicle->id}/engine-cutoff", [
            'mode' => 'arm_standby',
            'reason' => 'Suspected theft, arm standby',
        ]);
        $armed->assertOk();
        $this->assertFalse($armed->json('executed_immediately'));

        // GPS telemetry arrives: outside geofence + power_cut + speed drops to 2 km/h -> triggers alerts AND activates cut-off!
        Event::fake([VehicleLocationUpdated::class]);
        $gps = $this->postJson('/api/v1/telemetry/gps', [
            'device_imei' => '999000111222333',
            'latitude' => -6.9175, // Bandung (outside Jakarta 10km geofence)
            'longitude' => 107.6191,
            'speed_kmh' => 2.0,
            'power_cut' => true,
        ]);
        $gps->assertCreated();
        Event::assertDispatched(VehicleLocationUpdated::class);
        $this->assertEquals(2, $gps->json('alerts_triggered'));
        $this->assertTrue($gps->json('engine_cut_off_active'));
        $this->assertTrue($vehicle->fresh()->engine_cut_off_active);

        // Audit logs & Spatie activity logs recorded
        $this->assertGreaterThanOrEqual(2, SecurityAuditLog::where('vehicle_id', $vehicle->id)->count());
        $this->assertGreaterThanOrEqual(2, Activity::where('log_name', 'security')->count());
    }

    public function test_finance_idempotency_and_profit_loss_per_vehicle(): void
    {
        $finance = $this->makeUser(User::ROLE_FINANCE);
        $vehicle = $this->makeVehicle();
        $idemKey = 'IDEM-' . Str::uuid();

        $this->actingAs($finance)->postJson('/api/v1/finance/transactions', [
            'type' => 'income',
            'category' => 'rental_fee',
            'amount' => 1500000,
            'vehicle_id' => $vehicle->id,
            'idempotency_key' => $idemKey,
        ])->assertCreated();

        // Duplicate request with same idempotency_key must deduplicate
        $dup = $this->actingAs($finance)->postJson('/api/v1/finance/transactions', [
            'type' => 'income',
            'category' => 'rental_fee',
            'amount' => 1500000,
            'vehicle_id' => $vehicle->id,
            'idempotency_key' => $idemKey,
        ]);
        $dup->assertOk();
        $this->assertTrue($dup->json('deduplicated'));
        $this->assertEquals(1, FinancialTransaction::where('idempotency_key', $idemKey)->count());

        // Add expense
        $this->actingAs($finance)->postJson('/api/v1/finance/transactions', [
            'type' => 'expense',
            'category' => 'maintenance',
            'amount' => 300000,
            'vehicle_id' => $vehicle->id,
        ])->assertCreated();

        $report = $this->actingAs($finance)->getJson('/api/v1/finance/reports/profit-loss');
        $report->assertOk();
        $this->assertEquals(1500000, $report->json('summary.total_income'));
        $this->assertEquals(300000, $report->json('summary.total_expense'));
        $this->assertEquals(1200000, $report->json('summary.net_profit'));
    }

    public function test_offline_batch_sync_deduplicates_and_detects_server_conflict(): void
    {
        $garage = $this->makeUser(User::ROLE_GARAGE_STAFF);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_RENTED]);

        $syncId1 = (string) Str::uuid();
        $syncId2 = (string) Str::uuid();

        $payload = [
            'device_id' => 'MOB-DEV-98124',
            'synced_at' => now()->toIso8601String(),
            'mutations' => [
                [
                    'offline_sync_id' => $syncId1,
                    'entity' => 'vehicle_status_logs',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->subMinutes(15)->toIso8601String(),
                    'data' => [
                        'vehicle_id' => $vehicle->id,
                        'previous_status' => 'rented',
                        'new_status' => 'in_garage',
                        'notes' => 'Check-in offline di basement',
                    ],
                ],
                [
                    'offline_sync_id' => $syncId2,
                    'entity' => 'financial_transactions',
                    'action' => 'CREATE',
                    'idempotency_key' => 'IDEM-OFFLINE-001',
                    'client_timestamp' => now()->subMinutes(10)->toIso8601String(),
                    'data' => [
                        'type' => 'expense',
                        'category' => 'maintenance',
                        'amount' => 50000,
                        'vehicle_id' => $vehicle->id,
                        'notes' => 'Cuci mobil pasca-sewa',
                    ],
                ],
            ],
        ];

        $res = $this->actingAs($garage)->postJson('/api/v1/sync/push', $payload);
        $res->assertOk();
        $this->assertEquals('SUCCESS', $res->json('results.0.status'));
        $this->assertEquals('SUCCESS', $res->json('results.1.status'));
        $this->assertEquals(Vehicle::STATUS_IN_GARAGE, $vehicle->fresh()->status);

        // New conflicting offline mutation claiming vehicle is still 'rented' must return CONFLICT
        $conflictRes = $this->actingAs($garage)->postJson('/api/v1/sync/push', [
            'device_id' => 'MOB-DEV-98124',
            'synced_at' => now()->toIso8601String(),
            'mutations' => [
                [
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'vehicle_status_logs',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'vehicle_id' => $vehicle->id,
                        'previous_status' => 'rented',
                        'new_status' => 'available',
                    ],
                ],
            ],
        ]);
        $conflictRes->assertOk();
        $this->assertEquals('CONFLICT', $conflictRes->json('results.0.status'));
        $this->assertEquals('in_garage', $conflictRes->json('results.0.server_status'));
    }

    public function test_telemetry_detects_low_battery_and_unexpected_prolonged_stop(): void
    {
        $vehicle = $this->makeVehicle([
            'device_imei' => '888777666555444',
            'status' => Vehicle::STATUS_RENTED,
        ]);

        // 1. Moving packet 50 mins ago
        $this->postJson('/api/v1/telemetry/gps', [
            'device_imei' => '888777666555444',
            'latitude' => -6.2000,
            'longitude' => 106.8200,
            'speed_kmh' => 45.0,
            'ignition' => true,
            'battery_voltage' => 13.5,
            'recorded_at' => now()->subMinutes(50)->toIso8601String(),
        ])->assertCreated();

        // 2. Stationary packet 40 mins ago
        $this->postJson('/api/v1/telemetry/gps', [
            'device_imei' => '888777666555444',
            'latitude' => -6.2100,
            'longitude' => 106.8300,
            'speed_kmh' => 0.0,
            'ignition' => false,
            'battery_voltage' => 12.5,
            'recorded_at' => now()->subMinutes(40)->toIso8601String(),
        ])->assertCreated();

        // 3. Still stationary now (40 mins >= 30 mins) + ignition ON with low battery 11.6V
        $res = $this->postJson('/api/v1/telemetry/gps', [
            'device_imei' => '888777666555444',
            'latitude' => -6.2100,
            'longitude' => 106.8300,
            'speed_kmh' => 0.0,
            'ignition' => true,
            'battery_voltage' => 11.6,
            'recorded_at' => now()->toIso8601String(),
        ]);
        $res->assertCreated();
        $this->assertEquals(2, $res->json('alerts_triggered'));

        $this->assertTrue(VehicleAlert::where('vehicle_id', $vehicle->id)->where('type', 'low_battery')->exists());
        $this->assertTrue(VehicleAlert::where('vehicle_id', $vehicle->id)->where('type', 'unexpected_stop')->exists());
    }

    public function test_incident_reporting_and_status_dispatch_with_audit_logs(): void
    {
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);
        $officer = $this->makeUser(User::ROLE_FIELD_OFFICER);
        $vehicle = $this->makeVehicle([
            'status' => Vehicle::STATUS_RENTED,
            'last_latitude' => -6.2500,
            'last_longitude' => 106.8500,
        ]);

        $create = $this->actingAs($manager)->postJson('/api/v1/incidents', [
            'vehicle_id' => $vehicle->id,
            'type' => 'accident',
            'severity' => 'high',
            'description' => 'Kecelakaan ringan di simpang Kuningan, bumper depan penyok.',
        ]);
        $create->assertCreated();
        $incidentId = $create->json('data.id');

        $update = $this->actingAs($manager)->patchJson("/api/v1/incidents/{$incidentId}", [
            'status' => 'rescue_dispatched',
            'assigned_officer_id' => $officer->id,
            'notes' => 'Petugas lapangan dikirim ke lokasi',
        ]);
        $update->assertOk();
        $this->assertEquals('rescue_dispatched', $update->json('data.status'));
        $this->assertEquals($officer->id, $update->json('data.assigned_officer_id'));

        $this->assertTrue(SecurityAuditLog::where('action', 'INCIDENT_REPORTED')->exists());
        $this->assertTrue(SecurityAuditLog::where('action', 'INCIDENT_UPDATED')->exists());
    }

    public function test_atomic_vehicle_swap_preserves_assignment_history_and_updates_incident(): void
    {
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);
        $brokenCar = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE]);
        $replacementCar = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE]);

        $rentalRes = $this->actingAs($manager)->postJson('/api/v1/rentals', [
            'vehicle_id' => $brokenCar->id,
            'customer_name' => 'Andi Wijaya',
            'customer_phone' => '081234567890',
            'identity_card_number' => '3271012345670002',
            'start_date' => now()->toIso8601String(),
            'end_date' => now()->addDays(2)->toIso8601String(),
            'total_amount' => 1000000,
        ])->assertCreated();

        $rentalId = $rentalRes->json('data.id');

        $incidentRes = $this->actingAs($manager)->postJson('/api/v1/incidents', [
            'vehicle_id' => $brokenCar->id,
            'type' => 'breakdown',
            'severity' => 'high',
            'description' => 'Alternator rusak di tol, perlu unit pengganti.',
        ])->assertCreated();

        $incidentId = $incidentRes->json('data.id');

        $swapRes = $this->actingAs($manager)->postJson("/api/v1/rentals/{$rentalId}/swap-vehicle", [
            'replacement_vehicle_id' => $replacementCar->id,
            'incident_id' => $incidentId,
            'reason' => 'Unit mogok, diganti unit tersedia',
        ]);
        $swapRes->assertOk();

        $this->assertEquals(Vehicle::STATUS_IN_GARAGE, $brokenCar->fresh()->status);
        $this->assertEquals(Vehicle::STATUS_RENTED, $replacementCar->fresh()->status);
        $this->assertEquals($replacementCar->id, $swapRes->json('data.vehicle_id'));
        $this->assertEquals('vehicle_swapped', VehicleIncident::find($incidentId)->status);
        $this->assertEquals(2, RentalVehicleAssignment::where('rental_id', $rentalId)->count());
        $this->assertEquals(1, RentalVehicleAssignment::where('rental_id', $rentalId)->whereNotNull('assigned_to')->count());
    }

    public function test_grace_period_holds_overdue_rental_for_incident_delay(): void
    {
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE]);

        $rentalRes = $this->actingAs($manager)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Budi Hartono',
            'customer_phone' => '081299998888',
            'identity_card_number' => '3271012345670009',
            'start_date' => now()->subDays(2)->toIso8601String(),
            'end_date' => now()->subHours(1)->toIso8601String(),
            'total_amount' => 1000000,
        ])->assertCreated();

        $rentalId = $rentalRes->json('data.id');
        \App\Models\Rental::whereKey($rentalId)->update(['status' => 'overdue']);

        $graceUntil = now()->addHours(6)->toIso8601String();
        $graceRes = $this->actingAs($manager)->postJson("/api/v1/rentals/{$rentalId}/grace-period", [
            'grace_until' => $graceUntil,
            'delay_reason' => 'Toleransi keterlambatan akibat ban pecah & evakuasi',
        ]);
        $graceRes->assertOk();
        $this->assertEquals('active', $graceRes->json('data.status'));
        $this->assertNotNull($graceRes->json('data.grace_until'));
        $this->assertTrue(SecurityAuditLog::where('action', 'RENTAL_GRACE_PERIOD_APPLIED')->exists());
    }

    public function test_inspection_needs_repair_creates_work_order_and_gatekeeper_blocks_release(): void
    {
        $garage = $this->makeUser(User::ROLE_GARAGE_STAFF);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_IN_GARAGE]);

        $inspectRes = $this->actingAs($garage)->postJson('/api/v1/garage/inspections', [
            'vehicle_id' => $vehicle->id,
            'type' => 'post_rental',
            'odometer' => 15200,
            'fuel_level_percent' => 90,
            'exterior_ok' => true,
            'interior_ok' => true,
            'tires_ok' => false,
            'lights_ok' => true,
            'result' => 'needs_repair',
            'notes' => 'Kampas rem tipis, perlu diganti sebelum disewakan kembali',
            'work_order_title' => 'Ganti Kampas Rem Depan',
            'estimated_cost' => 650000,
        ]);

        $inspectRes->assertCreated();
        $workOrderId = $inspectRes->json('work_order.id');
        $this->assertNotNull($workOrderId);
        $this->assertEquals(15200, $vehicle->fresh()->last_odometer);

        // Gatekeeper must block transition in_garage -> available while Work Order is open
        $this->actingAs($garage)->postJson("/api/v1/vehicles/{$vehicle->id}/status", [
            'new_status' => Vehicle::STATUS_AVAILABLE,
        ])->assertStatus(422);

        // Complete work order, then release passes
        $this->actingAs($garage)->patchJson("/api/v1/garage/work-orders/{$workOrderId}/status", [
            'status' => 'completed',
            'actual_cost' => 620000,
            'vendor_name' => 'Bengkel Jaya',
        ])->assertOk();

        $this->actingAs($garage)->postJson("/api/v1/vehicles/{$vehicle->id}/status", [
            'new_status' => Vehicle::STATUS_AVAILABLE,
            'notes' => 'Perbaikan rem selesai',
        ])->assertOk();

        $this->assertEquals(Vehicle::STATUS_AVAILABLE, $vehicle->fresh()->status);
    }

    public function test_completed_work_order_creates_pending_expense_until_finance_verifies(): void
    {
        $garage = $this->makeUser(User::ROLE_GARAGE_STAFF);
        $finance = $this->makeUser(User::ROLE_FINANCE);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_IN_GARAGE]);

        $woRes = $this->actingAs($garage)->postJson('/api/v1/garage/work-orders', [
            'vehicle_id' => $vehicle->id,
            'type' => 'routine_service',
            'title' => 'Servis Berkala 20.000 km',
            'vendor_name' => 'Auto2000',
            'estimated_cost' => 900000,
        ])->assertCreated();

        $woId = $woRes->json('data.id');

        $completeRes = $this->actingAs($garage)->patchJson("/api/v1/garage/work-orders/{$woId}/status", [
            'status' => 'completed',
            'actual_cost' => 850000,
        ])->assertOk();

        $trxId = $completeRes->json('pending_transaction_id');
        $this->assertNotNull($trxId);

        $trx = FinancialTransaction::find($trxId);
        $this->assertEquals('pending_approval', $trx->approval_status);
        $this->assertEquals('pending', $trx->payment_status);

        // Before Finance verification, P&L expense must still be 0
        $plBefore = $this->actingAs($finance)->getJson('/api/v1/finance/reports/profit-loss')->assertOk();
        $this->assertEquals(0, $plBefore->json('summary.total_expense'));

        // Garage staff cannot verify financial transaction
        $this->actingAs($garage)->postJson("/api/v1/finance/transactions/{$trxId}/verify", [])->assertStatus(403);

        // Finance verifies expense -> approved & paid -> appears in P&L
        $this->actingAs($finance)->postJson("/api/v1/finance/transactions/{$trxId}/verify", [
            'bank_account_info' => 'BCA 1234567890',
            'reason' => 'Struk bengkel terverifikasi',
        ])->assertOk();

        $plAfter = $this->actingAs($finance)->getJson('/api/v1/finance/reports/profit-loss')->assertOk();
        $this->assertEquals(850000, $plAfter->json('summary.total_expense'));
    }

    public function test_profile_password_update_and_owner_only_settings_users_roles(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);

        // User can update own profile & password
        $this->actingAs($manager)->putJson('/api/v1/auth/profile', [
            'name' => 'Manager Updated',
            'email' => $manager->email,
        ])->assertOk();

        $this->actingAs($manager)->putJson('/api/v1/auth/password', [
            'current_password' => 'password',
            'password' => 'newpassword123',
            'password_confirmation' => 'newpassword123',
        ])->assertOk();

        // Non-owner cannot manage global settings, users, or roles
        $this->actingAs($manager)->putJson('/api/v1/admin/settings', [
            'company_name' => 'Unauthorized',
        ])->assertStatus(403);
        $this->actingAs($manager)->getJson('/api/v1/admin/users')->assertStatus(403);
        $this->actingAs($manager)->getJson('/api/v1/admin/roles')->assertStatus(403);

        // Owner can update settings, add multiple garages, create user & role
        $this->actingAs($owner)->putJson('/api/v1/admin/settings', [
            'company_name' => 'PT Rental Maju Jaya',
            'company_phone' => '021-5551234',
            'default_deposit_amount' => 750000,
        ])->assertOk();

        $this->actingAs($owner)->postJson('/api/v1/admin/garages', [
            'code' => 'GAR-01',
            'name' => 'Garasi Pusat',
            'latitude' => -6.2088,
            'longitude' => 106.8456,
            'is_primary' => true,
        ])->assertCreated();

        $this->actingAs($owner)->postJson('/api/v1/admin/garages', [
            'code' => 'GAR-02',
            'name' => 'Garasi Barat',
            'latitude' => -6.1800,
            'longitude' => 106.7500,
            'is_primary' => false,
        ])->assertCreated();

        $roleRes = $this->actingAs($owner)->postJson('/api/v1/admin/roles', [
            'name' => 'front_office',
        ])->assertCreated();
        $this->assertEquals('front_office', $roleRes->json('data.name'));

        $userRes = $this->actingAs($owner)->postJson('/api/v1/admin/users', [
            'name' => 'Kasir Front Office',
            'email' => 'kasir@fleet.local',
            'password' => 'password123',
            'role' => 'front_office',
        ])->assertCreated();
        $this->assertEquals('front_office', $userRes->json('data.role'));
    }

    public function test_front_office_creates_rental_and_prints_masked_receipt_with_reprint_audit(): void
    {
        $frontOffice = $this->makeUser(User::ROLE_FRONT_OFFICE);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE]);

        // Front office cannot access finance or cut-off
        $this->actingAs($frontOffice)->getJson('/api/v1/finance/reports/profit-loss')->assertStatus(403);
        $this->actingAs($frontOffice)->postJson("/api/v1/vehicles/{$vehicle->id}/engine-cutoff", [
            'mode' => 'arm_standby',
            'reason' => 'Unauthorized test',
        ])->assertStatus(403);

        // Create rental
        $rentalRes = $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'customer_name' => 'Dewi Lestari',
            'customer_phone' => '081234567890',
            'identity_card_number' => '3271012345670002',
            'start_date' => now()->toIso8601String(),
            'end_date' => now()->addDays(2)->toIso8601String(),
            'total_amount' => 1000000,
            'deposit_amount' => 500000,
        ])->assertCreated();

        $rentalId = $rentalRes->json('data.id');

        // First receipt print -> is_reprint = false, PII masked on paper
        $print1 = $this->actingAs($frontOffice)->postJson("/api/v1/rentals/{$rentalId}/print-receipt", [
            'printer_format' => 'thermal_80',
        ])->assertOk();

        $this->assertFalse($print1->json('receipt.is_reprint'));
        $this->assertEquals(1, $print1->json('receipt.print_count'));
        $this->assertEquals('0812*****890', $print1->json('receipt.customer_phone_masked'));
        $this->assertEquals('3271********0002', $print1->json('receipt.identity_card_masked'));
        $this->assertTrue(SecurityAuditLog::where('action', 'RECEIPT_PRINTED')->exists());

        // Second print -> is_reprint = true
        $print2 = $this->actingAs($frontOffice)->postJson("/api/v1/rentals/{$rentalId}/print-receipt", [
            'printer_format' => 'dot_matrix',
        ])->assertOk();

        $this->assertTrue($print2->json('receipt.is_reprint'));
        $this->assertEquals(2, $print2->json('receipt.print_count'));
        $this->assertTrue(SecurityAuditLog::where('action', 'RECEIPT_REPRINTED')->exists());
    }

    public function test_drivers_masking_rate_plans_and_idempotent_wallet_topup(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $manager = $this->makeUser(User::ROLE_FLEET_MANAGER);
        $garage = $this->makeUser(User::ROLE_GARAGE_STAFF);
        $vehicle = $this->makeVehicle(['daily_rate' => 500000]);

        // Manager creates a freelance and permanent driver
        $this->actingAs($manager)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-FL-1',
            'name' => 'Joko Freelance',
            'phone' => '081234567890',
            'license_number' => '910112345678',
            'license_type' => 'SIM A',
            'employment_type' => 'freelance',
            'pay_cycle' => 'per_trip',
            'trip_rate_daily' => 200000,
            'bank_account_info' => 'BCA 99887766',
        ])->assertCreated();

        $this->actingAs($manager)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-PM-1',
            'name' => 'Andi Tetap',
            'phone' => '081311112222',
            'license_number' => '920212345678',
            'license_type' => 'SIM B1',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 5000000,
            'bank_account_info' => 'Mandiri 11223344',
        ])->assertCreated();

        // Permanent driver is prioritized first; garage staff sees masked PII & null salary/bank
        $garageList = $this->actingAs($garage)->getJson('/api/v1/drivers')->assertOk();
        $this->assertEquals('DRV-PM-1', $garageList->json('data.0.driver_code'));
        $this->assertNull($garageList->json('data.0.base_salary'));
        $this->assertNull($garageList->json('data.0.bank_account_info'));
        $this->assertEquals('0813*****222', $garageList->json('data.0.phone'));

        // Owner sees unmasked salary & bank
        $ownerList = $this->actingAs($owner)->getJson('/api/v1/drivers')->assertOk();
        $this->assertEquals(5000000, $ownerList->json('data.0.base_salary'));
        $this->assertEquals('Mandiri 11223344', $ownerList->json('data.0.bank_account_info'));

        // Upsert vehicle rate plan
        $this->actingAs($manager)->putJson("/api/v1/vehicles/{$vehicle->id}/rate-plan", [
            'hourly_rate' => 75000,
            'half_day_rate' => 350000,
            'daily_rate' => 600000,
            'weekly_rate' => 3600000,
            'monthly_rate' => 13000000,
            'yearly_rate' => 130000000,
            'overtime_rate_per_hour' => 60000,
            'driver_daily_surcharge' => 200000,
            'all_in_daily_surcharge' => 350000,
            'min_duration_hours' => 6,
        ])->assertOk();
        $this->assertEquals(600000, (float) $vehicle->fresh()->daily_rate);

        // Create e-Toll wallet & idempotent top-up
        $walletRes = $this->actingAs($owner)->postJson('/api/v1/wallets', [
            'wallet_code' => 'ETOLL-TEST-1',
            'type' => 'e_toll_card',
            'name' => 'e-Money Test',
            'vehicle_id' => $vehicle->id,
            'current_balance' => 100000,
        ])->assertCreated();
        $walletId = $walletRes->json('data.id');

        $idem = 'TOPUP-' . Str::uuid();
        $this->actingAs($owner)->postJson("/api/v1/wallets/{$walletId}/topup", [
            'amount' => 250000,
            'idempotency_key' => $idem,
        ])->assertCreated();

        // Duplicate top-up with same idempotency_key must deduplicate
        $dup = $this->actingAs($owner)->postJson("/api/v1/wallets/{$walletId}/topup", [
            'amount' => 250000,
            'idempotency_key' => $idem,
        ])->assertOk();
        $this->assertTrue($dup->json('deduplicated'));
        $this->assertEquals(350000, (float) $dup->json('data.current_balance'));
    }

    public function test_multi_service_quote_driver_lifecycle_line_items_and_invoice_payment(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $frontOffice = $this->makeUser(User::ROLE_FRONT_OFFICE);
        $finance = $this->makeUser(User::ROLE_FINANCE);
        $vehicle1 = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE, 'daily_rate' => 600000]);
        $vehicle2 = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE, 'daily_rate' => 500000]);

        $this->actingAs($owner)->putJson("/api/v1/vehicles/{$vehicle1->id}/rate-plan", [
            'hourly_rate' => 75000,
            'half_day_rate' => 400000,
            'daily_rate' => 600000,
            'weekly_rate' => 3600000,
            'monthly_rate' => 13200000,
            'yearly_rate' => 132000000,
            'overtime_rate_per_hour' => 60000,
            'driver_daily_surcharge' => 200000,
            'all_in_daily_surcharge' => 300000,
            'min_duration_hours' => 6,
        ])->assertOk();

        $driverRes = $this->actingAs($owner)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-MS-1',
            'name' => 'Supir Tetap Multi',
            'phone' => '081277778888',
            'license_number' => '910199990001',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 5000000,
        ])->assertCreated();
        $driverId = $driverRes->json('data.id');

        // 1. Quote calculation for 2-day All-In Full Service
        $quoteRes = $this->actingAs($frontOffice)->postJson('/api/v1/rentals/calculate-quote', [
            'vehicle_id' => $vehicle1->id,
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'driver_mode' => 'self_drive',
            'service_package' => 'all_in', // should auto-enforce with_driver
        ])->assertOk();

        $this->assertEquals('with_driver', $quoteRes->json('quote.driver_mode'));
        // Base 2*600k (1.2M) + Driver 2*200k (400k) + All-In 2*300k (600k) = 2.2M
        $this->assertEquals(2200000, $quoteRes->json('quote.total_amount'));
        $this->assertCount(3, $quoteRes->json('quote.line_items'));

        // 2. Front Office creates All-In rental with assigned driver using rate plan
        $rental1 = $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle1->id,
            'driver_id' => $driverId,
            'customer_name' => 'Wisata Keluarga Jaya',
            'customer_phone' => '081299900011',
            'identity_card_number' => '3271019999880001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'driver_mode' => 'with_driver',
            'service_package' => 'all_in',
            'billing_cycle' => 'prepaid',
            'use_rate_plan' => true,
            'deposit_amount' => 500000,
        ])->assertCreated();

        $rental1Id = $rental1->json('data.id');
        $this->assertEquals(2200000, $rental1->json('data.total_amount'));
        $this->assertEquals('on_duty', $rental1->json('data.driver.status'));
        $this->assertCount(3, $rental1->json('data.line_items'));
        $this->assertEquals('paid', $rental1->json('data.invoices.0.status'));

        // Assigning the same on_duty driver to another rental must be rejected with 409
        $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle2->id,
            'driver_id' => $driverId,
            'customer_name' => 'Test Double Booking',
            'customer_phone' => '081200001111',
            'identity_card_number' => '3271010000110002',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'driver_mode' => 'with_driver',
            'service_package' => 'standard',
            'use_rate_plan' => true,
        ])->assertStatus(409);

        // Receipt includes line_items, driver summary, and invoice
        $receiptRes = $this->actingAs($frontOffice)->postJson("/api/v1/rentals/{$rental1Id}/print-receipt", [
            'printer_format' => 'thermal_80',
        ])->assertOk();
        $this->assertCount(3, $receiptRes->json('receipt.line_items'));
        $this->assertEquals('DRV-MS-1', $receiptRes->json('receipt.driver.driver_code'));
        $this->assertNotEmpty($receiptRes->json('receipt.invoice.invoice_number'));

        // Completing rental releases driver back to available
        $this->actingAs($owner)->postJson("/api/v1/rentals/{$rental1Id}/complete", [
            'deposit_action' => 'refunded',
        ])->assertOk();
        $this->assertEquals('available', \App\Models\Driver::find($driverId)->status);

        // 3. Corporate PO monthly shuttle rental starts with issued invoice -> settled via payInvoice
        $corpRes = $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle2->id,
            'customer_name' => 'PT Tambang Sejahtera',
            'customer_phone' => '081188889999',
            'identity_card_number' => '3171099988880005',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'monthly',
            'duration_value' => 1,
            'driver_mode' => 'self_drive',
            'service_package' => 'shuttle_project',
            'billing_cycle' => 'corporate_po',
            'corporate_reference' => 'PO-CORP-778',
            'use_rate_plan' => true,
        ])->assertCreated();

        $invoiceId = $corpRes->json('data.invoices.0.id');
        $this->assertEquals('issued', $corpRes->json('data.invoices.0.status'));

        $payRes = $this->actingAs($finance)->postJson("/api/v1/invoices/{$invoiceId}/pay", [
            'notes' => 'Transfer corporate BCA verified',
        ])->assertOk();
        $this->assertEquals('paid', $payRes->json('data.status'));
    }

    public function test_trip_advance_multi_instrument_settlement_and_driver_payout_workflows(): void
    {
        $owner = $this->makeUser(User::ROLE_OWNER);
        $finance = $this->makeUser(User::ROLE_FINANCE);
        $frontOffice = $this->makeUser(User::ROLE_FRONT_OFFICE);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE, 'daily_rate' => 600000]);

        // Create operational wallets: cash box, e-Toll, MyPertamina
        $cashWallet = $this->actingAs($owner)->postJson('/api/v1/wallets', [
            'wallet_code' => 'CASH-TEST-01',
            'type' => 'cash_box',
            'name' => 'Kas Operasional Test',
            'current_balance' => 2000000,
        ])->assertCreated()->json('data');

        $etollWallet = $this->actingAs($owner)->postJson('/api/v1/wallets', [
            'wallet_code' => 'ETOLL-TEST-02',
            'type' => 'e_toll_card',
            'name' => 'e-Money Test',
            'vehicle_id' => $vehicle->id,
            'current_balance' => 500000,
        ])->assertCreated()->json('data');

        $fuelWallet = $this->actingAs($owner)->postJson('/api/v1/wallets', [
            'wallet_code' => 'MP-TEST-01',
            'type' => 'mypertamina',
            'name' => 'MyPertamina Test',
            'current_balance' => 1000000,
        ])->assertCreated()->json('data');

        // Create permanent and freelance drivers
        $permDriver = $this->actingAs($owner)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-PERM-T3',
            'name' => 'Pak Slamet Tetap',
            'phone' => '081212340001',
            'license_number' => '910011220001',
            'license_type' => 'SIM B1',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 5000000,
            'overtime_rate_per_hour' => 40000,
        ])->assertCreated()->json('data');

        $freelanceDriver = $this->actingAs($owner)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-FL-T3',
            'name' => 'Mas Rian Freelance',
            'phone' => '081212340002',
            'license_number' => '910011220002',
            'license_type' => 'SIM A',
            'employment_type' => 'freelance',
            'pay_cycle' => 'per_trip',
            'trip_rate_daily' => 225000,
            'overtime_rate_per_hour' => 35000,
        ])->assertCreated()->json('data');

        // Start a 2-day rental with freelance driver
        $rental = $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'driver_id' => $freelanceDriver['id'],
            'customer_name' => 'PT Uji Jalan',
            'customer_phone' => '081255556666',
            'identity_card_number' => '3271055566660001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'driver_mode' => 'with_driver',
            'service_package' => 'tour',
            'use_rate_plan' => true,
        ])->assertCreated()->json('data');

        // Issue trip advance: Rp 500.000 cash + e-Toll + MyPertamina
        $adv = $this->actingAs($frontOffice)->postJson('/api/v1/trip-advances', [
            'rental_id' => $rental['id'],
            'cash_wallet_id' => $cashWallet['id'],
            'etoll_wallet_id' => $etollWallet['id'],
            'fuel_wallet_id' => $fuelWallet['id'],
            'estimated_distance_km' => 280,
            'route_summary' => 'Jakarta - Puncak - Bandung',
            'cash_advance_amount' => 500000,
            'etoll_allocated_amount' => 200000,
            'fuel_allocated_amount' => 400000,
        ])->assertCreated()->json('data');

        // cash_box should be debited by 500.000 -> 1.500.000
        $this->assertEquals(1500000, (float) \App\Models\OperationalWallet::find($cashWallet['id'])->current_balance);

        // Log expenses across e-Toll (120k), MyPertamina (250k), and cash_advance meal (150k)
        $this->actingAs($frontOffice)->postJson("/api/v1/trip-advances/{$adv['id']}/expenses", [
            'category' => 'toll',
            'payment_instrument' => 'e_toll',
            'amount' => 120000,
        ])->assertCreated();

        $this->actingAs($frontOffice)->postJson("/api/v1/trip-advances/{$adv['id']}/expenses", [
            'category' => 'fuel',
            'payment_instrument' => 'mypertamina',
            'amount' => 250000,
        ])->assertCreated();

        $this->actingAs($frontOffice)->postJson("/api/v1/trip-advances/{$adv['id']}/expenses", [
            'category' => 'driver_meal',
            'payment_instrument' => 'cash_advance',
            'amount' => 150000,
        ])->assertCreated();

        // Check wallet balances deducted atomically
        $this->assertEquals(380000, (float) \App\Models\OperationalWallet::find($etollWallet['id'])->current_balance);
        $this->assertEquals(750000, (float) \App\Models\OperationalWallet::find($fuelWallet['id'])->current_balance);

        // Settle trip advance -> 350k cash returned to cash_box (1.5M + 350k = 1.85M), 520k total expenses posted to P&L
        $settled = $this->actingAs($finance)->postJson("/api/v1/trip-advances/{$adv['id']}/settle", [
            'notes' => 'Nota tol, BBM & makan diverifikasi',
        ])->assertOk()->json('data');

        $this->assertEquals('settled', $settled['status']);
        $this->assertEquals(350000, (float) $settled['cash_returned_amount']);
        $this->assertEquals(1850000, (float) \App\Models\OperationalWallet::find($cashWallet['id'])->current_balance);
        $this->assertTrue(FinancialTransaction::where('category', 'trip_operational_expense')->where('amount', 520000)->exists());

        // Complete rental, then generate & pay per_trip payout for freelance driver
        $this->actingAs($owner)->postJson("/api/v1/rentals/{$rental['id']}/complete", [])->assertOk();

        $tripPayout = $this->actingAs($finance)->postJson('/api/v1/drivers/payouts/per-trip', [
            'rental_id' => $rental['id'],
            'overtime_hours' => 2,
            'bonus_amount' => 50000,
        ])->assertCreated()->json('data');

        // 2 * 225k (450k) + 2 * 35k (70k) + 50k = 570k
        $this->assertEquals(570000, (float) $tripPayout['net_payout']);

        // Reject periodic salary on freelance driver
        $this->actingAs($finance)->postJson('/api/v1/drivers/payouts/periodic', [
            'driver_id' => $freelanceDriver['id'],
            'period_start' => now()->startOfMonth()->toIso8601String(),
            'period_end' => now()->endOfMonth()->toIso8601String(),
        ])->assertStatus(422);

        // Generate monthly salary for permanent driver + pay both payouts -> reflected in P&L
        $salaryPayout = $this->actingAs($finance)->postJson('/api/v1/drivers/payouts/periodic', [
            'driver_id' => $permDriver['id'],
            'period_start' => now()->startOfMonth()->toIso8601String(),
            'period_end' => now()->endOfMonth()->toIso8601String(),
            'overtime_hours' => 5,
        ])->assertCreated()->json('data');
        $this->assertEquals(5200000, (float) $salaryPayout['net_payout']);

        $this->actingAs($finance)->postJson("/api/v1/drivers/payouts/{$tripPayout['id']}/pay", [])->assertOk();
        $this->actingAs($finance)->postJson("/api/v1/drivers/payouts/{$salaryPayout['id']}/pay", [])->assertOk();

        $this->assertTrue(FinancialTransaction::where('category', 'driver_trip_fee')->where('amount', 570000)->exists());
        $this->assertTrue(FinancialTransaction::where('category', 'driver_payroll')->where('amount', 5200000)->exists());

        // Verify Finance P&L includes realized expenses + by_category breakdown + pending receivables separation
        $corporatePending = $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE, 'daily_rate' => 500000])->id,
            'customer_name' => 'PT Pending Piutang',
            'customer_phone' => '081233339999',
            'identity_card_number' => '3171033399990001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 2,
            'driver_mode' => 'self_drive',
            'service_package' => 'standard',
            'billing_cycle' => 'corporate_po',
            'use_rate_plan' => true,
        ])->assertCreated()->json('data');

        $plReport = $this->actingAs($finance)->getJson('/api/v1/finance/reports/profit-loss')->assertOk();
        $this->assertEquals((float) $corporatePending['total_amount'], (float) $plReport->json('summary.pending_receivables'));
        $categories = collect($plReport->json('by_category'))->pluck('category')->all();
        $this->assertContains('trip_operational_expense', $categories);
        $this->assertContains('driver_trip_fee', $categories);
        $this->assertContains('driver_payroll', $categories);
    }

    public function test_image_upload_driver_photo_and_telemetry_inspector_active_driver(): void
    {
        Storage::fake('public');

        $owner = $this->makeUser(User::ROLE_OWNER);
        $frontOffice = $this->makeUser(User::ROLE_FRONT_OFFICE);
        $vehicle = $this->makeVehicle(['status' => Vehicle::STATUS_AVAILABLE, 'daily_rate' => 600000]);

        // Upload driver photo via multipart/form-data endpoint
        $file = UploadedFile::fake()->image('supir-budi.jpg', 300, 300);
        $uploadRes = $this->actingAs($owner)->post('/api/v1/uploads/image', [
            'file' => $file,
            'folder' => 'drivers',
        ]);
        $uploadRes->assertCreated();
        $photoUrl = $uploadRes->json('url');
        $this->assertStringStartsWith('/api/v1/uploads/drivers/', $photoUrl);

        // Verify uploaded file can be retrieved over GET /api/v1/uploads/...
        $this->get($photoUrl)->assertOk();

        // Register driver with uploaded photo
        $driver = $this->actingAs($owner)->postJson('/api/v1/drivers', [
            'driver_code' => 'DRV-PHOTO-1',
            'name' => 'Pak Agus Berfoto',
            'photo_url' => $photoUrl,
            'phone' => '081288887777',
            'license_number' => '910188887777',
            'license_type' => 'SIM A',
            'employment_type' => 'permanent',
            'pay_cycle' => 'monthly',
            'base_salary' => 5000000,
        ])->assertCreated()->json('data');

        // Start active rental with this driver
        $this->actingAs($frontOffice)->postJson('/api/v1/rentals', [
            'vehicle_id' => $vehicle->id,
            'driver_id' => $driver['id'],
            'customer_name' => 'Klien Telemetry',
            'customer_phone' => '081299990000',
            'identity_card_number' => '3271099990000001',
            'start_date' => now()->toIso8601String(),
            'duration_unit' => 'daily',
            'duration_value' => 1,
            'driver_mode' => 'with_driver',
            'service_package' => 'standard',
            'use_rate_plan' => true,
        ])->assertCreated();

        // Live telemetry feed includes active_rental.driver.name and photo_url
        $liveRes = $this->actingAs($owner)->getJson('/api/v1/telemetry/live')->assertOk();
        $unitPayload = collect($liveRes->json('data'))->firstWhere('id', $vehicle->id);
        $this->assertNotNull($unitPayload['active_rental']);
        $this->assertEquals('Pak Agus Berfoto', $unitPayload['active_rental']['driver']['name']);
        $this->assertEquals($photoUrl, $unitPayload['active_rental']['driver']['photo_url']);

        // Consolidated bootstrap & tick endpoints respect RBAC cleanly
        $ownerBoot = $this->actingAs($owner)->getJson('/api/v1/dashboard/bootstrap')->assertOk();
        $this->assertNotNull($ownerBoot->json('report.summary'));
        $this->assertIsArray($ownerBoot->json('vehicles'));

        $foBoot = $this->actingAs($frontOffice)->getJson('/api/v1/dashboard/bootstrap')->assertOk();
        $this->assertNull($foBoot->json('report'));
        $this->assertCount(0, $foBoot->json('transactions'));

        $tickRes = $this->actingAs($owner)->getJson('/api/v1/telemetry/tick')->assertOk();
        $this->assertIsArray($tickRes->json('vehicles'));
        $this->assertIsArray($tickRes->json('alerts'));
        $this->assertIsArray($tickRes->json('incidents'));
    }
}
