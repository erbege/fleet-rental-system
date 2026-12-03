<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\CompanySetting;
use App\Models\Garage;
use App\Models\PersonalAccessToken;
use App\Models\Rental;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

class AdminController extends Controller
{
    public function getSettings(): JsonResponse
    {
        if (app()->runningUnitTests()) {
            return response()->json([
                'company' => CompanySetting::first(),
                'garages' => Garage::orderByDesc('is_primary')->orderBy('name')->get(),
            ]);
        }

        $bundle = Cache::remember('company_settings_bundle', 60, function () {
            if (DB::getDriverName() === 'pgsql') {
                $row = DB::selectOne("
                    SELECT json_build_object(
                        'company', (SELECT row_to_json(c) FROM company_settings c LIMIT 1),
                        'garages', COALESCE((SELECT json_agg(g) FROM (SELECT * FROM garages WHERE deleted_at IS NULL ORDER BY is_primary DESC, name ASC) g), '[]'::json)
                    ) AS payload
                ");

                return json_decode($row->payload, true);
            }

            return [
                'company' => CompanySetting::first(),
                'garages' => Garage::orderByDesc('is_primary')->orderBy('name')->get(),
            ];
        });

        return response()->json($bundle);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'company_name' => ['required', 'string', 'max:120'],
            'company_tagline' => ['nullable', 'string', 'max:150'],
            'company_address' => ['nullable', 'string', 'max:500'],
            'company_phone' => ['nullable', 'string', 'max:40'],
            'company_email' => ['nullable', 'email', 'max:100'],
            'company_npwp' => ['nullable', 'string', 'max:50'],
            'receipt_footer_note' => ['nullable', 'string', 'max:500'],
            'default_deposit_amount' => ['nullable', 'numeric', 'min:0'],
            'min_turnaround_hours' => ['nullable', 'integer', 'min:0', 'max:72'],
            'booking_grace_hours' => ['nullable', 'integer', 'min:0', 'max:48'],
            'require_booking_deposit' => ['nullable', 'boolean'],
            'forfeit_deposit_on_cancel' => ['nullable', 'boolean'],
            'allow_retail_postpaid' => ['nullable', 'boolean'],
            'postpaid_requires_deposit' => ['nullable', 'boolean'],
            'default_invoice_due_days' => ['nullable', 'integer', 'min:0', 'max:90'],
        ]);

        $setting = CompanySetting::first();
        $before = $setting?->toArray();

        if ($setting) {
            $setting->update($validated);
        } else {
            $setting = CompanySetting::create($validated);
        }

        AuditLogger::log(
            action: 'COMPANY_SETTINGS_UPDATED',
            reason: 'Updated global company & receipt settings',
            userId: $request->user()->id,
            before: $before,
            after: $setting->fresh()->toArray(),
            request: $request,
        );

        Cache::forget('company_settings_bundle');

        return response()->json(['company' => $setting->fresh()]);
    }

    public function storeGarage(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30', 'unique:garages,code'],
            'name' => ['required', 'string', 'max:100'],
            'address' => ['nullable', 'string', 'max:500'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'is_primary' => ['boolean'],
        ]);

        return DB::transaction(function () use ($validated) {
            if (! empty($validated['is_primary'])) {
                Garage::query()->update(['is_primary' => false]);
            }
            $garage = Garage::create($validated);
            Cache::forget('company_settings_bundle');

            return response()->json(['data' => $garage], 201);
        });
    }

    public function updateGarage(Request $request, Garage $garage): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:30', Rule::unique('garages', 'code')->ignore($garage->id)],
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'address' => ['nullable', 'string', 'max:500'],
            'latitude' => ['sometimes', 'required', 'numeric', 'between:-90,90'],
            'longitude' => ['sometimes', 'required', 'numeric', 'between:-180,180'],
            'is_primary' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        return DB::transaction(function () use ($request, $garage, $validated) {
            $locked = Garage::whereKey($garage->id)->lockForUpdate()->firstOrFail();
            $before = $locked->only(['code', 'name', 'address', 'latitude', 'longitude', 'is_primary', 'is_active']);

            if (! empty($validated['is_primary'])) {
                Garage::where('id', '!=', $locked->id)->update(['is_primary' => false]);
            }

            $locked->update($validated);
            Cache::forget('company_settings_bundle');

            AuditLogger::log(
                action: 'GARAGE_UPDATED',
                reason: "Updated garage {$locked->code}",
                userId: $request->user()->id,
                before: $before,
                after: $locked->fresh()->only(['code', 'name', 'address', 'latitude', 'longitude', 'is_primary', 'is_active']),
                request: $request,
            );

            return response()->json(['data' => $locked->fresh()]);
        });
    }

    public function deleteGarage(Request $request, Garage $garage): JsonResponse
    {
        return DB::transaction(function () use ($request, $garage) {
            $locked = Garage::whereKey($garage->id)->lockForUpdate()->firstOrFail();

            if ($locked->is_primary && Garage::where('id', '!=', $locked->id)->exists()) {
                return response()->json([
                    'message' => "Garasi {$locked->name} berstatus UTAMA. Tetapkan garasi lain sebagai utama terlebih dahulu sebelum menghapus.",
                ], 422);
            }

            $hasActiveRentals = Rental::whereIn('status', ['draft', 'active', 'overdue'])
                ->where(fn ($q) => $q->where('pickup_garage_id', $locked->id)->orWhere('return_garage_id', $locked->id))
                ->exists();
            if ($hasActiveRentals) {
                return response()->json([
                    'message' => "Garasi {$locked->name} masih digunakan oleh kontrak sewa aktif.",
                ], 422);
            }

            $locked->delete();
            Cache::forget('company_settings_bundle');

            AuditLogger::log(
                action: 'GARAGE_ARCHIVED',
                reason: "Archived garage {$locked->code} ({$locked->name})",
                userId: $request->user()->id,
                before: ['code' => $locked->code, 'name' => $locked->name],
                request: $request,
            );

            return response()->json(['message' => 'Garage archived.']);
        });
    }

    public function archivedGarages(): JsonResponse
    {
        return response()->json([
            'data' => Garage::onlyTrashed()->orderByDesc('deleted_at')->get(),
        ]);
    }

    public function restoreGarage(Request $request, int $garage): JsonResponse
    {
        return DB::transaction(function () use ($request, $garage) {
            $locked = Garage::withTrashed()->whereKey($garage)->lockForUpdate()->firstOrFail();

            if (! $locked->trashed()) {
                return response()->json([
                    'message' => "Garasi {$locked->name} tidak dalam status terarsip.",
                ], 422);
            }

            $hasPrimary = Garage::where('is_primary', true)->exists();
            $locked->restore();
            $locked->update([
                'is_active' => true,
                'is_primary' => $hasPrimary ? false : $locked->is_primary,
            ]);
            Cache::forget('company_settings_bundle');

            AuditLogger::log(
                action: 'GARAGE_RESTORED',
                reason: "Restored archived garage {$locked->code} ({$locked->name})",
                userId: $request->user()->id,
                after: ['code' => $locked->code, 'name' => $locked->name],
                request: $request,
            );

            return response()->json(['data' => $locked->fresh()]);
        });
    }

    public function listUsers(): JsonResponse
    {
        if (DB::getDriverName() === 'pgsql') {
            $rows = DB::select("
                SELECT u.id, u.name, u.email, COALESCE(u.is_active, true) AS is_active, u.created_at,
                    COALESCE((
                        SELECT r.name
                        FROM model_has_roles mhr
                        JOIN roles r ON r.id = mhr.role_id
                        WHERE mhr.model_id = u.id AND mhr.model_type = ?
                        LIMIT 1
                    ), u.role) AS role
                FROM users u
                WHERE u.deleted_at IS NULL
                ORDER BY u.name ASC
            ", [User::class]);

            return response()->json([
                'data' => array_map(fn (object $r) => [
                    'id' => (int) $r->id,
                    'name' => $r->name,
                    'email' => $r->email,
                    'role' => $r->role,
                    'is_active' => (bool) $r->is_active,
                    'created_at' => $r->created_at ? \Carbon\Carbon::parse($r->created_at)->toIso8601String() : null,
                ], $rows),
            ]);
        }

        $users = User::with('roles:id,name')->orderBy('name')->get()->map(function (User $u) {
            return [
                'id' => $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'role' => $u->getRoleNames()->first() ?? $u->role,
                'is_active' => (bool) ($u->is_active ?? true),
                'created_at' => $u->created_at?->toIso8601String(),
            ];
        });

        return response()->json(['data' => $users]);
    }

    public function storeUser(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:120', 'unique:users,email'],
            'password' => ['required', 'string', 'min:8'],
            'role' => ['required', 'exists:roles,name'],
        ]);

        $user = User::create([
            'name' => $validated['name'],
            'email' => $validated['email'],
            'password' => Hash::make($validated['password']),
            'role' => $validated['role'],
        ]);
        $user->syncRoles([$validated['role']]);

        AuditLogger::log(
            action: 'ADMIN_USER_CREATED',
            reason: "Created user {$user->email} with role {$validated['role']}",
            userId: $request->user()->id,
            after: ['id' => $user->id, 'email' => $user->email, 'role' => $validated['role']],
            request: $request,
        );

        return response()->json([
            'data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $validated['role'],
                'is_active' => true,
            ],
        ], 201);
    }

    public function updateUser(Request $request, User $user): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'email' => ['sometimes', 'required', 'email', 'max:120', Rule::unique('users', 'email')->ignore($user->id)],
            'password' => ['nullable', 'string', 'min:8'],
            'role' => ['sometimes', 'required', 'exists:roles,name'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        return DB::transaction(function () use ($request, $user, $validated) {
            $locked = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $currentRole = $locked->getRoleNames()->first() ?? $locked->role;
            $nextRole = $validated['role'] ?? $currentRole;
            $nextActive = array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : (bool) ($locked->is_active ?? true);

            if ($locked->id === $request->user()->id && ! $nextActive) {
                return response()->json(['message' => 'Anda tidak dapat menonaktifkan akun Anda sendiri.'], 422);
            }

            $wasActiveOwner = $currentRole === User::ROLE_OWNER && (bool) ($locked->is_active ?? true);
            $staysActiveOwner = $nextRole === User::ROLE_OWNER && $nextActive;
            if ($wasActiveOwner && ! $staysActiveOwner) {
                $otherActiveOwners = User::where('id', '!=', $locked->id)
                    ->where('is_active', true)
                    ->where('role', User::ROLE_OWNER)
                    ->count();
                if ($otherActiveOwners === 0) {
                    return response()->json(['message' => 'Tidak dapat menonaktifkan atau mengubah role Owner aktif terakhir.'], 422);
                }
            }

            $before = ['name' => $locked->name, 'email' => $locked->email, 'role' => $currentRole, 'is_active' => (bool) ($locked->is_active ?? true)];

            $payload = [];
            if (array_key_exists('name', $validated)) $payload['name'] = $validated['name'];
            if (array_key_exists('email', $validated)) $payload['email'] = $validated['email'];
            if (! empty($validated['password'])) $payload['password'] = Hash::make($validated['password']);
            if (array_key_exists('role', $validated)) $payload['role'] = $validated['role'];
            if (array_key_exists('is_active', $validated)) $payload['is_active'] = $nextActive;

            if (! empty($payload)) {
                $locked->update($payload);
            }
            if (array_key_exists('role', $validated)) {
                $locked->syncRoles([$validated['role']]);
            }

            if (! $nextActive) {
                $locked->tokens()->delete();
            }
            PersonalAccessToken::revokeCacheForUser($locked->id);

            $fresh = $locked->fresh();
            $resolvedRole = $fresh->getRoleNames()->first() ?? $fresh->role;

            AuditLogger::log(
                action: 'ADMIN_USER_UPDATED',
                reason: "Updated user {$fresh->email}",
                userId: $request->user()->id,
                before: $before,
                after: ['name' => $fresh->name, 'email' => $fresh->email, 'role' => $resolvedRole, 'is_active' => (bool) $fresh->is_active],
                request: $request,
            );

            return response()->json([
                'data' => [
                    'id' => $fresh->id,
                    'name' => $fresh->name,
                    'email' => $fresh->email,
                    'role' => $resolvedRole,
                    'is_active' => (bool) ($fresh->is_active ?? true),
                    'created_at' => $fresh->created_at?->toIso8601String(),
                ],
            ]);
        });
    }

    public function deleteUser(Request $request, User $user): JsonResponse
    {
        return DB::transaction(function () use ($request, $user) {
            $locked = User::whereKey($user->id)->lockForUpdate()->firstOrFail();

            if ($locked->id === $request->user()->id) {
                return response()->json(['message' => 'Anda tidak dapat menghapus akun Anda sendiri.'], 422);
            }

            $currentRole = $locked->getRoleNames()->first() ?? $locked->role;
            if ($currentRole === User::ROLE_OWNER) {
                $otherActiveOwners = User::where('id', '!=', $locked->id)
                    ->where('is_active', true)
                    ->where('role', User::ROLE_OWNER)
                    ->count();
                if ($otherActiveOwners === 0) {
                    return response()->json(['message' => 'Tidak dapat mengarsipkan Owner aktif terakhir.'], 422);
                }
            }

            $locked->update(['is_active' => false]);
            $locked->tokens()->delete();
            PersonalAccessToken::revokeCacheForUser($locked->id);
            $locked->delete();

            AuditLogger::log(
                action: 'ADMIN_USER_ARCHIVED',
                reason: "Archived user {$locked->email}",
                userId: $request->user()->id,
                before: ['id' => $locked->id, 'email' => $locked->email, 'role' => $currentRole],
                request: $request,
            );

            return response()->json(['message' => 'User archived.']);
        });
    }

    public function archivedUsers(): JsonResponse
    {
        $users = User::onlyTrashed()
            ->with('roles:id,name')
            ->orderByDesc('deleted_at')
            ->get()
            ->map(function (User $u) {
                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'email' => $u->email,
                    'role' => $u->getRoleNames()->first() ?? $u->role,
                    'is_active' => (bool) ($u->is_active ?? false),
                    'deleted_at' => $u->deleted_at?->toIso8601String(),
                    'created_at' => $u->created_at?->toIso8601String(),
                ];
            });

        return response()->json(['data' => $users]);
    }

    public function restoreUser(Request $request, int $user): JsonResponse
    {
        return DB::transaction(function () use ($request, $user) {
            $locked = User::withTrashed()->whereKey($user)->lockForUpdate()->firstOrFail();

            if (! $locked->trashed()) {
                return response()->json([
                    'message' => "User {$locked->email} tidak dalam status terarsip.",
                ], 422);
            }

            $locked->restore();
            $locked->update(['is_active' => true]);
            PersonalAccessToken::revokeCacheForUser($locked->id);

            $fresh = $locked->fresh();
            $resolvedRole = $fresh->getRoleNames()->first() ?? $fresh->role;

            AuditLogger::log(
                action: 'ADMIN_USER_RESTORED',
                reason: "Restored archived user {$fresh->email}",
                userId: $request->user()->id,
                after: ['id' => $fresh->id, 'email' => $fresh->email, 'role' => $resolvedRole, 'is_active' => true],
                request: $request,
            );

            return response()->json([
                'data' => [
                    'id' => $fresh->id,
                    'name' => $fresh->name,
                    'email' => $fresh->email,
                    'role' => $resolvedRole,
                    'is_active' => true,
                    'created_at' => $fresh->created_at?->toIso8601String(),
                ],
            ]);
        });
    }

    public function updateUserRole(Request $request, User $user): JsonResponse
    {
        $validated = $request->validate([
            'role' => ['required', 'exists:roles,name'],
        ]);

        $before = ['role' => $user->getRoleNames()->first() ?? $user->role];
        $user->update(['role' => $validated['role']]);
        $user->syncRoles([$validated['role']]);
        PersonalAccessToken::revokeCacheForUser($user->id);

        AuditLogger::log(
            action: 'ADMIN_USER_ROLE_UPDATED',
            reason: "Updated role for {$user->email} to {$validated['role']}",
            userId: $request->user()->id,
            before: $before,
            after: ['role' => $validated['role']],
            request: $request,
        );

        return response()->json([
            'data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $validated['role'],
            ],
        ]);
    }

    public function listRoles(): JsonResponse
    {
        if (app()->runningUnitTests()) {
            $roles = Role::with('permissions:id,name')->orderBy('name')->get()->map(fn (Role $r) => [
                'id' => $r->id,
                'name' => $r->name,
                'permissions' => $r->permissions->pluck('name'),
            ]);

            return response()->json([
                'roles' => $roles,
                'permissions' => Permission::orderBy('name')->pluck('name'),
            ]);
        }

        $bundle = Cache::remember('admin_roles_bundle', now()->addSeconds(60), function () {
            if (DB::getDriverName() === 'pgsql') {
                $row = DB::selectOne("
                    SELECT json_build_object(
                        'roles', COALESCE((
                            SELECT json_agg(r_out)
                            FROM (
                                SELECT r.id, r.name,
                                    COALESCE((
                                        SELECT json_agg(p.name ORDER BY p.name)
                                        FROM role_has_permissions rhp
                                        JOIN permissions p ON p.id = rhp.permission_id
                                        WHERE rhp.role_id = r.id
                                    ), '[]'::json) AS permissions
                                FROM roles r
                                ORDER BY r.name ASC
                            ) r_out
                        ), '[]'::json),
                        'permissions', COALESCE((
                            SELECT json_agg(p2.name ORDER BY p2.name) FROM permissions p2
                        ), '[]'::json)
                    ) AS payload
                ");

                return json_decode($row->payload, true);
            }

            $roles = Role::with('permissions:id,name')->orderBy('name')->get()->map(fn (Role $r) => [
                'id' => $r->id,
                'name' => $r->name,
                'permissions' => $r->permissions->pluck('name'),
            ]);

            return [
                'roles' => $roles,
                'permissions' => Permission::orderBy('name')->pluck('name'),
            ];
        });

        return response()->json($bundle);
    }

    public function storeRole(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:50', 'unique:roles,name'],
            'permissions' => ['nullable', 'array'],
            'permissions.*' => ['exists:permissions,name'],
        ]);

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        $role = Role::create(['name' => $validated['name'], 'guard_name' => 'web']);
        if (! empty($validated['permissions'])) {
            $role->syncPermissions($validated['permissions']);
        }
        Cache::forget('admin_roles_bundle');

        return response()->json([
            'data' => [
                'id' => $role->id,
                'name' => $role->name,
                'permissions' => $role->permissions->pluck('name'),
            ],
        ], 201);
    }

    public function updateRolePermissions(Request $request, Role $role): JsonResponse
    {
        if ($role->name === User::ROLE_OWNER) {
            return response()->json([
                'message' => 'Role Owner memiliki akses Super Admin penuh dan tidak dapat diubah.',
            ], 422);
        }

        $validated = $request->validate([
            'permissions' => ['required', 'array'],
            'permissions.*' => ['exists:permissions,name'],
        ]);

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        $role->syncPermissions($validated['permissions']);
        Cache::forget('admin_roles_bundle');

        return response()->json([
            'data' => [
                'id' => $role->id,
                'name' => $role->name,
                'permissions' => $role->permissions->pluck('name'),
            ],
        ]);
    }

    public function deleteRole(Request $request, Role $role): JsonResponse
    {
        $coreRoles = [
            User::ROLE_OWNER,
            User::ROLE_FLEET_MANAGER,
            User::ROLE_FINANCE,
            User::ROLE_GARAGE_STAFF,
            User::ROLE_FIELD_OFFICER,
            User::ROLE_FRONT_OFFICE,
        ];

        if (in_array($role->name, $coreRoles, true)) {
            return response()->json([
                'message' => "Role bawaan sistem ({$role->name}) tidak dapat dihapus.",
            ], 422);
        }

        if ($role->users()->exists() || User::where('role', $role->name)->exists()) {
            return response()->json([
                'message' => "Role {$role->name} masih digunakan oleh user aktif. Pindahkan role user terlebih dahulu.",
            ], 422);
        }

        $roleName = $role->name;
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        $role->delete();
        Cache::forget('admin_roles_bundle');

        AuditLogger::log(
            action: 'ADMIN_ROLE_DELETED',
            reason: "Deleted custom role {$roleName}",
            userId: $request->user()->id,
            before: ['name' => $roleName],
            request: $request,
        );

        return response()->json(['message' => "Role {$roleName} deleted."]);
    }
}
