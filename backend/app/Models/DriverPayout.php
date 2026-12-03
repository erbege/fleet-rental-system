<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class DriverPayout extends Model
{
    use LogsActivity;

    protected $fillable = [
        'payout_code',
        'driver_id',
        'rental_id',
        'payout_type',
        'period_start',
        'period_end',
        'base_amount',
        'overtime_hours',
        'overtime_amount',
        'bonus_amount',
        'reimbursement_amount',
        'deductions_amount',
        'net_payout',
        'status',
        'paid_at',
        'notes',
        'created_by',
        'paid_by',
    ];

    protected function casts(): array
    {
        return [
            'period_start' => 'datetime',
            'period_end' => 'datetime',
            'paid_at' => 'datetime',
            'base_amount' => 'decimal:2',
            'overtime_hours' => 'decimal:2',
            'overtime_amount' => 'decimal:2',
            'bonus_amount' => 'decimal:2',
            'reimbursement_amount' => 'decimal:2',
            'deductions_amount' => 'decimal:2',
            'net_payout' => 'decimal:2',
        ];
    }

    public function driver(): BelongsTo
    {
        return $this->belongsTo(Driver::class);
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['payout_code', 'payout_type', 'net_payout', 'status'])
            ->logOnlyDirty()
            ->useLogName('finance');
    }
}
