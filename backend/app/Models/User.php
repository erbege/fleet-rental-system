<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;
use Spatie\Permission\Traits\HasRoles;

#[Fillable(['name', 'email', 'password', 'role', 'is_active'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, LogsActivity, Notifiable, SoftDeletes;
    use HasRoles {
        checkPermissionTo as spatieCheckPermissionTo;
    }

    public function checkPermissionTo($permission, ?string $guardName = null): bool
    {
        if ($this->hasRole(self::ROLE_OWNER)) {
            return true;
        }

        return $this->spatieCheckPermissionTo($permission, $guardName);
    }

    public const ROLE_OWNER = 'owner';
    public const ROLE_FLEET_MANAGER = 'fleet_manager';
    public const ROLE_FINANCE = 'finance';
    public const ROLE_GARAGE_STAFF = 'garage_staff';
    public const ROLE_FIELD_OFFICER = 'field_officer';
    public const ROLE_FRONT_OFFICE = 'front_office';

    protected string $guard_name = 'web';

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['name', 'email', 'role', 'is_active'])
            ->logOnlyDirty()
            ->useLogName('auth');
    }
}
