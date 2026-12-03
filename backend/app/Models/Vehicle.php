<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class Vehicle extends Model
{
    use HasFactory, LogsActivity, SoftDeletes;

    public const STATUS_AVAILABLE = 'available';
    public const STATUS_RENTED = 'rented';
    public const STATUS_IN_GARAGE = 'in_garage';

    public const VALID_TRANSITIONS = [
        self::STATUS_AVAILABLE => [self::STATUS_RENTED, self::STATUS_IN_GARAGE],
        self::STATUS_RENTED => [self::STATUS_IN_GARAGE, self::STATUS_AVAILABLE],
        self::STATUS_IN_GARAGE => [self::STATUS_AVAILABLE],
    ];

    protected $fillable = [
        'plate_number',
        'brand',
        'model',
        'year',
        'transmission',
        'color',
        'chassis_number',
        'engine_number',
        'stnk_expiry_date',
        'last_odometer',
        'daily_rate',
        'device_imei',
        'backup_device_imei',
        'status',
        'last_latitude',
        'last_longitude',
        'last_speed_kmh',
        'last_seen_at',
        'engine_cut_off_active',
        'engine_cut_off_mode',
    ];

    protected function casts(): array
    {
        return [
            'year' => 'integer',
            'stnk_expiry_date' => 'date',
            'last_odometer' => 'integer',
            'daily_rate' => 'decimal:2',
            'last_latitude' => 'float',
            'last_longitude' => 'float',
            'last_speed_kmh' => 'float',
            'last_seen_at' => 'datetime',
            'engine_cut_off_active' => 'boolean',
        ];
    }

    public function canTransitionTo(string $newStatus): bool
    {
        return in_array($newStatus, self::VALID_TRANSITIONS[$this->status] ?? [], true);
    }

    public function statusLogs(): HasMany
    {
        return $this->hasMany(VehicleStatusLog::class);
    }

    public function locations(): HasMany
    {
        return $this->hasMany(VehicleLocation::class);
    }

    public function alerts(): HasMany
    {
        return $this->hasMany(VehicleAlert::class);
    }

    public function rentals(): HasMany
    {
        return $this->hasMany(Rental::class);
    }

    public function activeRental(): HasOne
    {
        return $this->hasOne(Rental::class)
            ->whereIn('status', ['active', 'overdue'])
            ->latestOfMany();
    }

    public function financialTransactions(): HasMany
    {
        return $this->hasMany(FinancialTransaction::class);
    }

    public function incidents(): HasMany
    {
        return $this->hasMany(VehicleIncident::class);
    }

    public function inspections(): HasMany
    {
        return $this->hasMany(VehicleInspection::class);
    }

    public function workOrders(): HasMany
    {
        return $this->hasMany(MaintenanceWorkOrder::class);
    }

    public function ratePlan(): HasOne
    {
        return $this->hasOne(VehicleRatePlan::class);
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['plate_number', 'status', 'last_odometer', 'engine_cut_off_active', 'engine_cut_off_mode'])
            ->logOnlyDirty()
            ->useLogName('fleet');
    }
}
