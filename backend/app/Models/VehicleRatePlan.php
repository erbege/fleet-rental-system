<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class VehicleRatePlan extends Model
{
    use LogsActivity;

    protected $fillable = [
        'vehicle_id',
        'hourly_rate',
        'half_day_rate',
        'daily_rate',
        'weekly_rate',
        'monthly_rate',
        'yearly_rate',
        'overtime_rate_per_hour',
        'driver_daily_surcharge',
        'all_in_daily_surcharge',
        'min_duration_hours',
    ];

    protected function casts(): array
    {
        return [
            'hourly_rate' => 'decimal:2',
            'half_day_rate' => 'decimal:2',
            'daily_rate' => 'decimal:2',
            'weekly_rate' => 'decimal:2',
            'monthly_rate' => 'decimal:2',
            'yearly_rate' => 'decimal:2',
            'overtime_rate_per_hour' => 'decimal:2',
            'driver_daily_surcharge' => 'decimal:2',
            'all_in_daily_surcharge' => 'decimal:2',
            'min_duration_hours' => 'integer',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['vehicle_id', 'hourly_rate', 'daily_rate', 'weekly_rate', 'monthly_rate', 'yearly_rate'])
            ->logOnlyDirty()
            ->useLogName('pricing');
    }
}
