<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class Driver extends Model
{
    use LogsActivity, SoftDeletes;

    protected $fillable = [
        'driver_code',
        'name',
        'photo_url',
        'phone_masked',
        'phone_encrypted',
        'license_number_encrypted',
        'license_type',
        'employment_type',
        'pay_cycle',
        'base_salary',
        'trip_rate_daily',
        'trip_rate_hourly',
        'overtime_rate_per_hour',
        'bank_account_info_encrypted',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'phone_encrypted' => 'encrypted',
            'license_number_encrypted' => 'encrypted',
            'bank_account_info_encrypted' => 'encrypted',
            'base_salary' => 'decimal:2',
            'trip_rate_daily' => 'decimal:2',
            'trip_rate_hourly' => 'decimal:2',
            'overtime_rate_per_hour' => 'decimal:2',
        ];
    }

    public function rentals(): HasMany
    {
        return $this->hasMany(Rental::class);
    }

    public function tripAdvances(): HasMany
    {
        return $this->hasMany(DriverTripAdvance::class);
    }

    public function payouts(): HasMany
    {
        return $this->hasMany(DriverPayout::class);
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['driver_code', 'name', 'employment_type', 'pay_cycle', 'status'])
            ->logOnlyDirty()
            ->useLogName('drivers');
    }
}
