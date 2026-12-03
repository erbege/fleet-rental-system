<?php

use App\Support\PermissionCatalog;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    public function up(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        PermissionCatalog::syncExistingCoreRoles(overwriteCoreRoles: true);

        // Clean up superseded placeholder permission if present
        Permission::where('name', 'vehicles.create')
            ->where('guard_name', 'web')
            ->delete();

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Cache::forget('admin_roles_bundle');
    }

    public function down(): void
    {
        // Keep seeded permissions intact on rollback
    }
};
