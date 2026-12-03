<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class SecurityHardeningTest extends TestCase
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

    private function makeVehicle(): Vehicle
    {
        return Vehicle::create([
            'plate_number' => 'B ' . rand(1000, 9999) . ' SEC',
            'brand' => 'Toyota',
            'model' => 'Avanza',
            'year' => 2025,
            'transmission' => 'automatic',
            'daily_rate' => 500000,
            'device_imei' => '111222333444555',
            'backup_device_imei' => '999888777666555',
            'status' => Vehicle::STATUS_AVAILABLE,
            'last_speed_kmh' => 0,
        ]);
    }

    public function test_logout_sets_sanctum_revocation_cache_marker(): void
    {
        $owner = $this->makeUser('owner');
        $newToken = $owner->createToken('test-device');
        $tokenId = $newToken->accessToken->id;

        $this->withHeader('Authorization', 'Bearer ' . $newToken->plainTextToken)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        $this->assertTrue(Cache::has("sanctum_revoked_{$tokenId}"));
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $tokenId]);
    }

    public function test_svg_uploads_are_rejected_and_raster_uploads_have_nosniff_header(): void
    {
        Storage::fake('public');
        $owner = $this->makeUser('owner');

        $svgFile = UploadedFile::fake()->create('xss.svg', 2, 'image/svg+xml');
        $this->actingAs($owner, 'sanctum')
            ->postJson('/api/v1/uploads/image', [
                'file' => $svgFile,
                'folder' => 'misc',
            ])
            ->assertStatus(422);

        $pngFile = UploadedFile::fake()->image('evidence.png', 100, 100);
        $uploadRes = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/v1/uploads/image', [
                'file' => $pngFile,
                'folder' => 'inspections',
            ])
            ->assertCreated();

        $url = $uploadRes->json('url');
        $this->get($url)
            ->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff');
    }

    public function test_vehicle_state_and_alert_resolve_require_authorized_roles(): void
    {
        $frontOffice = $this->makeUser('front_office');
        $finance = $this->makeUser('finance');
        $manager = $this->makeUser('fleet_manager');
        $vehicle = $this->makeVehicle();
        $alert = VehicleAlert::create([
            'vehicle_id' => $vehicle->id,
            'type' => 'tamper',
            'severity' => 'critical',
            'message' => 'GPS power cut detected',
        ]);

        // front_office and finance cannot force status, checkpoint, or resolve security alert
        $this->actingAs($frontOffice, 'sanctum')
            ->postJson("/api/v1/vehicles/{$vehicle->id}/status", ['new_status' => 'in_garage'])
            ->assertForbidden();

        $this->actingAs($finance, 'sanctum')
            ->postJson("/api/v1/vehicles/{$vehicle->id}/checkpoints", ['notes' => 'Test'])
            ->assertForbidden();

        $this->actingAs($finance, 'sanctum')
            ->postJson("/api/v1/alerts/{$alert->id}/resolve")
            ->assertForbidden();

        // Authorized manager can resolve alert cleanly
        $this->actingAs($manager, 'sanctum')
            ->postJson("/api/v1/alerts/{$alert->id}/resolve")
            ->assertOk();

        $this->assertNotNull($alert->fresh()->resolved_at);
    }

    public function test_offline_sync_enforces_per_entity_rbac(): void
    {
        $frontOffice = $this->makeUser('front_office');
        $garage = $this->makeUser('garage_staff');
        $finance = $this->makeUser('finance');
        $vehicle = $this->makeVehicle();

        // front_office cannot push anything via /sync/push
        $this->actingAs($frontOffice, 'sanctum')
            ->postJson('/api/v1/sync/push', [
                'device_id' => 'fo-01',
                'synced_at' => now()->toIso8601String(),
                'mutations' => [[
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'financial_transactions',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'type' => 'expense',
                        'category' => 'maintenance',
                        'amount' => 100000,
                    ],
                ]],
            ])
            ->assertForbidden();

        // garage_staff cannot push income transactions
        $this->actingAs($garage, 'sanctum')
            ->postJson('/api/v1/sync/push', [
                'device_id' => 'tab-01',
                'synced_at' => now()->toIso8601String(),
                'mutations' => [[
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'financial_transactions',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'type' => 'income',
                        'category' => 'rental_fee',
                        'amount' => 999999,
                    ],
                ]],
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('financial_transactions', 0);

        // garage_staff pushing expense must be forced into pending_approval & pending payment
        $this->actingAs($garage, 'sanctum')
            ->postJson('/api/v1/sync/push', [
                'device_id' => 'tab-01',
                'synced_at' => now()->toIso8601String(),
                'mutations' => [[
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'financial_transactions',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'type' => 'expense',
                        'category' => 'maintenance',
                        'amount' => 75000,
                        'payment_status' => 'paid',
                    ],
                ]],
            ])
            ->assertOk();

        $this->assertDatabaseHas('financial_transactions', [
            'amount' => 75000,
            'approval_status' => 'pending_approval',
            'payment_status' => 'pending',
        ]);

        // finance cannot sync vehicle_status_logs
        $this->actingAs($finance, 'sanctum')
            ->postJson('/api/v1/sync/push', [
                'device_id' => 'fin-01',
                'synced_at' => now()->toIso8601String(),
                'mutations' => [[
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'vehicle_status_logs',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'vehicle_id' => $vehicle->id,
                        'new_status' => Vehicle::STATUS_IN_GARAGE,
                    ],
                ]],
            ])
            ->assertForbidden();

        $this->assertSame(Vehicle::STATUS_AVAILABLE, $vehicle->fresh()->status);

        // finance CAN sync approved financial_transactions
        $this->actingAs($finance, 'sanctum')
            ->postJson('/api/v1/sync/push', [
                'device_id' => 'fin-01',
                'synced_at' => now()->toIso8601String(),
                'mutations' => [[
                    'offline_sync_id' => (string) Str::uuid(),
                    'entity' => 'financial_transactions',
                    'action' => 'CREATE',
                    'client_timestamp' => now()->toIso8601String(),
                    'data' => [
                        'type' => 'expense',
                        'category' => 'maintenance',
                        'amount' => 150000,
                    ],
                ]],
            ])
            ->assertOk();

        $this->assertDatabaseHas('financial_transactions', [
            'amount' => 150000,
            'approval_status' => 'approved',
            'payment_status' => 'paid',
        ]);
    }

    public function test_gps_ingest_requires_secret_when_configured(): void
    {
        $vehicle = $this->makeVehicle();
        Config::set('services.gps.ingest_secret', 'gps-secret-999');

        $payload = [
            'device_imei' => $vehicle->device_imei,
            'latitude' => -6.2088,
            'longitude' => 106.8456,
            'speed_kmh' => 45,
        ];

        $this->postJson('/api/v1/telemetry/gps', $payload)->assertUnauthorized();

        $this->withHeader('X-GPS-Secret', 'wrong-secret')
            ->postJson('/api/v1/telemetry/gps', $payload)
            ->assertUnauthorized();

        $this->withHeader('X-GPS-Secret', 'gps-secret-999')
            ->postJson('/api/v1/telemetry/gps', $payload)
            ->assertCreated();
    }

    public function test_covert_and_primary_gps_imeis_are_masked_for_non_fleet_managers(): void
    {
        $frontOffice = $this->makeUser('front_office');
        $manager = $this->makeUser('fleet_manager');
        $vehicle = $this->makeVehicle();

        $this->actingAs($frontOffice, 'sanctum')
            ->getJson("/api/v1/vehicles/{$vehicle->id}")
            ->assertOk()
            ->assertJsonPath('data.device_imei', null)
            ->assertJsonPath('data.backup_device_imei', null);

        $this->actingAs($frontOffice, 'sanctum')
            ->getJson('/api/v1/dashboard/bootstrap')
            ->assertOk()
            ->assertJsonPath('vehicles.0.device_imei', null)
            ->assertJsonPath('vehicles.0.backup_device_imei', null);

        $this->actingAs($manager, 'sanctum')
            ->getJson("/api/v1/vehicles/{$vehicle->id}")
            ->assertOk()
            ->assertJsonPath('data.device_imei', '111222333444555')
            ->assertJsonPath('data.backup_device_imei', '999888777666555');
    }
}
