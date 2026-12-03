<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class RentalVehicleAssignment extends Model
{
    protected $fillable = [
        'rental_id',
        'vehicle_id',
        'incident_id',
        'assigned_from',
        'assigned_to',
        'swap_reason',
        'assigned_by',
    ];

    protected function casts(): array
    {
        return [
            'assigned_from' => 'datetime',
            'assigned_to' => 'datetime',
        ];
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function incident(): BelongsTo
    {
        return $this->belongsTo(VehicleIncident::class, 'incident_id');
    }

    public function assigner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }
}
