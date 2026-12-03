<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class AuditLogTest extends TestCase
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

    public function test_activity_logs_support_search_channel_date_filter_and_pagination(): void
    {
        $owner = $this->makeUser('owner', ['name' => 'Owner Utama', 'email' => 'owner@fleet.test']);
        $manager = $this->makeUser('fleet_manager', ['name' => 'Manajer Operasional']);

        // Non-owner cannot access audit trail
        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/activity-logs')
            ->assertForbidden();

        for ($i = 1; $i <= 8; $i++) {
            AuditLogger::log(
                action: "SECURITY_CHECK_{$i}",
                reason: "Security event alpha number {$i}",
                userId: $owner->id,
            );
        }

        activity('operations')
            ->causedBy($manager)
            ->event('VEHICLE_CREATED')
            ->log('Created special Fortuner B 8888 TEST');

        $expectedTotal = (int) \Illuminate\Support\Facades\DB::table('activity_log')->count();
        $expectedLastPage = (int) ceil($expectedTotal / 5);

        // Pagination check: per_page=5 returns 5 rows and accurate pagination meta
        $page1 = $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/activity-logs?per_page=5&page=1')
            ->assertOk()
            ->assertJsonCount(5, 'data')
            ->assertJsonPath('meta.total', $expectedTotal)
            ->assertJsonPath('meta.last_page', $expectedLastPage)
            ->assertJsonPath('meta.current_page', 1);

        $this->assertContains('security', $page1->json('channels'));
        $this->assertContains('operations', $page1->json('channels'));

        // Page 2 returns 5 rows cleanly
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/activity-logs?per_page=5&page=2')
            ->assertOk()
            ->assertJsonCount(5, 'data')
            ->assertJsonPath('meta.current_page', 2);

        // Channel filter (operations has 1 record)
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/activity-logs?channel=operations')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.event', 'VEHICLE_CREATED')
            ->assertJsonPath('data.0.causer.name', 'Manajer Operasional');

        // Channel filter (security has 8 records)
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/activity-logs?channel=security&per_page=10')
            ->assertOk()
            ->assertJsonCount(8, 'data')
            ->assertJsonPath('meta.total', 8);

        // Search q matches description or causer name
        $this->actingAs($owner, 'sanctum')
            ->getJson('/api/v1/activity-logs?q=Fortuner')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.event', 'VEHICLE_CREATED');

        // Date filter (today includes all logs, future excludes all)
        $today = now()->toDateString();
        $tomorrow = now()->addDay()->toDateString();

        $this->actingAs($owner, 'sanctum')
            ->getJson("/api/v1/activity-logs?date_from={$today}&date_to={$today}")
            ->assertOk()
            ->assertJsonPath('meta.total', $expectedTotal);

        $this->actingAs($owner, 'sanctum')
            ->getJson("/api/v1/activity-logs?date_from={$tomorrow}")
            ->assertOk()
            ->assertJsonCount(0, 'data')
            ->assertJsonPath('meta.total', 0);
    }
}
