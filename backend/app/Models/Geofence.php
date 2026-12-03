<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Geofence extends Model
{
    protected $fillable = [
        'name',
        'center_lat',
        'center_lng',
        'radius_meters',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'center_lat' => 'float',
            'center_lng' => 'float',
            'radius_meters' => 'integer',
            'is_active' => 'boolean',
        ];
    }
}
