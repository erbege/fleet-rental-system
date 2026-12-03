<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class VehicleStatusLog extends Model
{
    protected $fillable = [
        'vehicle_id',
        'previous_status',
        'new_status',
        'notes',
        'inspection_photos',
        'created_by',
        'offline_sync_id',
        'client_timestamp',
    ];

    protected function casts(): array
    {
        return [
            'inspection_photos' => 'array',
            'client_timestamp' => 'datetime',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
