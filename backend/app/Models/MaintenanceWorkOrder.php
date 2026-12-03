<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class MaintenanceWorkOrder extends Model
{
    use LogsActivity;

    protected $fillable = [
        'work_order_code',
        'vehicle_id',
        'inspection_id',
        'incident_id',
        'type',
        'title',
        'description',
        'vendor_name',
        'estimated_cost',
        'actual_cost',
        'receipt_photo',
        'status',
        'work_date',
        'started_at',
        'created_by',
        'completed_by',
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'estimated_cost' => 'decimal:2',
            'actual_cost' => 'decimal:2',
            'work_date' => 'datetime',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function inspection(): BelongsTo
    {
        return $this->belongsTo(VehicleInspection::class, 'inspection_id');
    }

    public function incident(): BelongsTo
    {
        return $this->belongsTo(VehicleIncident::class, 'incident_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function completer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'completed_by');
    }

    public function financialTransaction(): HasOne
    {
        return $this->hasOne(FinancialTransaction::class, 'work_order_id');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['work_order_code', 'vehicle_id', 'type', 'status', 'actual_cost'])
            ->logOnlyDirty()
            ->useLogName('maintenance');
    }
}
