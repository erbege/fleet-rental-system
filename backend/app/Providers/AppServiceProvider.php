<?php

namespace App\Providers;

use App\Models\PersonalAccessToken;
use App\Models\User;
use App\Support\PermissionCatalog;
use Carbon\Carbon;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ServiceProvider;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Carbon::setLocale(config('app.locale', 'id'));
        Sanctum::usePersonalAccessTokenModel(PersonalAccessToken::class);

        Gate::before(function ($user, string $ability): ?bool {
            if ($user instanceof User && $user->hasRole(User::ROLE_OWNER)) {
                return true;
            }

            return null;
        });

        Role::created(function (Role $role): void {
            PermissionCatalog::syncRoleIfCore($role);
        });
    }
}
