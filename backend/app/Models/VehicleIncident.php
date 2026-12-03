<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class VehicleIncident extends Model
{
    use LogsActivity;

    public const TYPES = ['breakdown', 'accident', 'flat_tire', 'towing'];
    public const SEVERITIES = ['low', 'medium', 'high', 'critical'];
    public const STATUSES = [
        'reported',
        'rescue_dispatched',
        'vehicle_swapped',
        'towed_to_garage',
        'resolved',
    ];

    protected $fillable = [
        'incident_code',
        'vehicle_id',
        'rental_id',
        'type',
        'severity',
        'status',
        'latitude',
        'longitude',
        'description',
        'evidence_photos',
        'insurance_claim_number',
        'reported_by',
        'assigned_officer_id',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'latitude' => 'float',
            'longitude' => 'float',
            'evidence_photos' => 'array',
            'resolved_at' => 'datetime',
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

    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function assignedOfficer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_officer_id');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['incident_code', 'vehicle_id', 'type', 'severity', 'status', 'assigned_officer_id'])
            ->logOnlyDirty()
            ->useLogName('incident');
    }
}
