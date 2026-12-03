<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

class PermissionCatalog
{
    public const PERMISSIONS = [
        // Fleet & GPS / Anti-Theft
        'vehicles.manage',
        'vehicles.transition',
        'vehicles.cutoff',
        'vehicles.view_imei',
        'geofences.manage',
        'alerts.resolve',
        'incidents.manage',

        // Master Ops, Drivers, Rate Plans, Wallets & Payroll
        'master_ops.view',
        'drivers.manage',
        'rate_plans.manage',
        'wallets.view',
        'wallets.manage',
        'trip_advances.manage',
        'trip_advances.settle',
        'payouts.view',
        'payouts.generate_per_trip',
        'payouts.manage',

        // Rentals & Front Office POS
        'rentals.create',
        'rentals.create_postpaid',
        'rentals.complete',
        'rentals.view_pii',
        'rentals.view_financial',
        'rentals.print_receipt',

        // Reports & Insights
        'reports.view',
        'reports.export',

        // Finance & Accounting
        'finance.view',
        'finance.create',
        'finance.request_adjustment',
        'finance.verify',
        'finance.approve_adjustment',
        'finance.void',
        'finance.export',
        'finance.reconcile_deposit',

        // Administration & Audit
        'audit.view',
        'settings.manage',
        'users.manage',
        'roles.manage',
    ];

    public const DEFAULT_ROLE_PERMISSIONS = [
        User::ROLE_OWNER => self::PERMISSIONS,
        User::ROLE_FLEET_MANAGER => [
            'vehicles.manage',
            'vehicles.transition',
            'vehicles.cutoff',
            'vehicles.view_imei',
            'geofences.manage',
            'alerts.resolve',
            'incidents.manage',
            'master_ops.view',
            'drivers.manage',
            'rate_plans.manage',
            'wallets.view',
            'trip_advances.manage',
            'trip_advances.settle',
            'payouts.view',
            'payouts.generate_per_trip',
            'rentals.create',
            'rentals.create_postpaid',
            'rentals.complete',
            'rentals.view_financial',
            'rentals.print_receipt',
            'finance.reconcile_deposit',
            'reports.view',
        ],
        User::ROLE_FINANCE => [
            'master_ops.view',
            'rate_plans.manage',
            'wallets.view',
            'wallets.manage',
            'trip_advances.manage',
            'trip_advances.settle',
            'payouts.view',
            'payouts.generate_per_trip',
            'payouts.manage',
            'rentals.create',
            'rentals.create_postpaid',
            'rentals.complete',
            'rentals.view_pii',
            'rentals.view_financial',
            'rentals.print_receipt',
            'finance.view',
            'finance.create',
            'finance.request_adjustment',
            'finance.verify',
            'finance.export',
            'finance.reconcile_deposit',
            'reports.view',
            'reports.export',
        ],
        User::ROLE_FRONT_OFFICE => [
            'wallets.view',
            'trip_advances.manage',
            'rentals.create',
            'rentals.create_postpaid',
            'rentals.view_financial',
            'rentals.print_receipt',
        ],
        User::ROLE_GARAGE_STAFF => [
            'vehicles.transition',
            'incidents.manage',
        ],
        User::ROLE_FIELD_OFFICER => [
            'vehicles.transition',
            'alerts.resolve',
            'incidents.manage',
        ],
    ];

    public static function ensurePermissionsExist(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        foreach (self::PERMISSIONS as $perm) {
            Permission::firstOrCreate(['name' => $perm, 'guard_name' => 'web']);
        }
    }

    public static function syncExistingCoreRoles(bool $overwriteCoreRoles = false): void
    {
        self::ensurePermissionsExist();

        foreach (self::DEFAULT_ROLE_PERMISSIONS as $roleName => $perms) {
            $role = Role::where('name', $roleName)->where('guard_name', 'web')->first();
            if ($role && ($overwriteCoreRoles || ! $role->permissions()->exists())) {
                $role->syncPermissions($perms);
            }
        }

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Cache::forget('admin_roles_bundle');
    }

    public static function syncDefaults(bool $overwriteCoreRoles = false): void
    {
        self::ensurePermissionsExist();

        foreach (self::DEFAULT_ROLE_PERMISSIONS as $roleName => $perms) {
            $role = Role::firstOrCreate(['name' => $roleName, 'guard_name' => 'web']);
            if ($overwriteCoreRoles || ! $role->permissions()->exists()) {
                $role->syncPermissions($perms);
            }
        }

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Cache::forget('admin_roles_bundle');
    }

    public static function syncRoleIfCore(Role $role): void
    {
        if (! array_key_exists($role->name, self::DEFAULT_ROLE_PERMISSIONS)) {
            return;
        }

        if ($role->permissions()->exists()) {
            return;
        }

        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        foreach (self::PERMISSIONS as $perm) {
            Permission::firstOrCreate(['name' => $perm, 'guard_name' => 'web']);
        }

        $role->syncPermissions(self::DEFAULT_ROLE_PERMISSIONS[$role->name]);
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
    }
}
