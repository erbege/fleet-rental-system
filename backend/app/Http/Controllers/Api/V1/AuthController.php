<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\PermissionCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:100'],
        ]);

        $user = User::where('email', $credentials['email'])->first();

        if (! $user || ! Hash::check($credentials['password'], $user->password)) {
            return response()->json(['message' => 'Invalid credentials.'], 401);
        }

        if (! ($user->is_active ?? true)) {
            return response()->json(['message' => 'Akun Anda sedang dinonaktifkan. Hubungi Administrator.'], 403);
        }

        $token = $user->createToken($credentials['device_name'] ?? 'api-client')->plainTextToken;

        activity('auth')
            ->causedBy($user)
            ->event('USER_LOGIN')
            ->withProperties(['ip' => $request->ip(), 'device' => $credentials['device_name'] ?? 'api-client'])
            ->log('User logged in via API');

        return response()->json([
            'token' => $token,
            'user' => $this->formatUser($user),
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json($this->formatUser($request->user()));
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        activity('auth')
            ->causedBy($user)
            ->event('USER_LOGOUT')
            ->log('User logged out');

        $user->currentAccessToken()?->delete();

        return response()->json(['message' => 'Logged out.']);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:120', 'unique:users,email,' . $user->id],
        ]);

        $user->update($validated);

        return response()->json([
            'user' => $this->formatUser($user->fresh()),
        ]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        if (! Hash::check($validated['current_password'], $user->password)) {
            return response()->json(['message' => 'Current password is incorrect.'], 422);
        }

        $user->update(['password' => Hash::make($validated['password'])]);

        activity('auth')
            ->causedBy($user)
            ->event('PASSWORD_CHANGED')
            ->log('User updated account password');

        return response()->json(['message' => 'Password updated successfully.']);
    }

    private function formatUser(User $user): array
    {
        $resolvedRole = $user->getRoleNames()->first() ?? $user->role;
        $isOwner = $resolvedRole === User::ROLE_OWNER || $user->hasRole(User::ROLE_OWNER);

        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $resolvedRole,
            'is_active' => (bool) ($user->is_active ?? true),
            'roles' => $user->getRoleNames(),
            'permissions' => $isOwner
                ? PermissionCatalog::PERMISSIONS
                : $user->getAllPermissions()->pluck('name')->values()->all(),
        ];
    }
}
