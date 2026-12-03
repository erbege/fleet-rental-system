<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class VehicleInspection extends Model
{
    use LogsActivity;

    protected $fillable = [
        'inspection_code',
        'vehicle_id',
        'rental_id',
        'inspector_id',
        'type',
        'odometer',
        'fuel_level_percent',
        'exterior_ok',
        'interior_ok',
        'tires_ok',
        'lights_ok',
        'result',
        'inspected_at',
        'notes',
        'photos',
    ];

    protected function casts(): array
    {
        return [
            'odometer' => 'integer',
            'fuel_level_percent' => 'integer',
            'exterior_ok' => 'boolean',
            'interior_ok' => 'boolean',
            'tires_ok' => 'boolean',
            'lights_ok' => 'boolean',
            'inspected_at' => 'datetime',
            'photos' => 'array',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function inspector(): BelongsTo
    {
        return $this->belongsTo(User::class, 'inspector_id');
    }

    public function workOrder(): HasOne
    {
        return $this->hasOne(MaintenanceWorkOrder::class, 'inspection_id');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['inspection_code', 'vehicle_id', 'type', 'odometer', 'result'])
            ->logOnlyDirty()
            ->useLogName('garage');
    }
}
