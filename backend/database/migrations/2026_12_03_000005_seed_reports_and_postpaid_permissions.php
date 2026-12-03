<?php

use App\Models\User;
use App\Support\PermissionCatalog;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    public function up(): void
    {
        PermissionCatalog::ensurePermissionsExist();

        $grantsByRole = [
            User::ROLE_OWNER => ['rentals.create_postpaid', 'reports.view', 'reports.export'],
            User::ROLE_FLEET_MANAGER => ['rentals.create_postpaid', 'reports.view'],
            User::ROLE_FINANCE => ['rentals.create_postpaid', 'reports.view', 'reports.export'],
            User::ROLE_FRONT_OFFICE => ['rentals.create_postpaid'],
        ];

        foreach ($grantsByRole as $roleName => $perms) {
            $role = Role::where('name', $roleName)->where('guard_name', 'web')->first();
            if (! $role) {
                continue;
            }
            foreach ($perms as $permName) {
                $perm = Permission::where('name', $permName)->where('guard_name', 'web')->first();
                if ($perm && ! $role->hasPermissionTo($perm)) {
                    $role->givePermissionTo($perm);
                }
            }
        }

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Cache::forget('admin_roles_bundle');
    }

    public function down(): void
    {
        // Keep seeded permissions intact on rollback
    }
};
