<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class DriverTripAdvance extends Model
{
    use LogsActivity;

    protected $fillable = [
        'advance_code',
        'rental_id',
        'driver_id',
        'cash_wallet_id',
        'etoll_wallet_id',
        'fuel_wallet_id',
        'estimated_distance_km',
        'route_summary',
        'cash_advance_amount',
        'etoll_allocated_amount',
        'fuel_allocated_amount',
        'total_cash_spent',
        'total_etoll_spent',
        'total_fuel_spent',
        'cash_returned_amount',
        'cash_reimbursed_amount',
        'status',
        'idempotency_key',
        'issued_by',
        'settled_by',
        'settled_at',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'estimated_distance_km' => 'integer',
            'cash_advance_amount' => 'decimal:2',
            'etoll_allocated_amount' => 'decimal:2',
            'fuel_allocated_amount' => 'decimal:2',
            'total_cash_spent' => 'decimal:2',
            'total_etoll_spent' => 'decimal:2',
            'total_fuel_spent' => 'decimal:2',
            'cash_returned_amount' => 'decimal:2',
            'cash_reimbursed_amount' => 'decimal:2',
            'settled_at' => 'datetime',
        ];
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function driver(): BelongsTo
    {
        return $this->belongsTo(Driver::class);
    }

    public function cashWallet(): BelongsTo
    {
        return $this->belongsTo(OperationalWallet::class, 'cash_wallet_id');
    }

    public function etollWallet(): BelongsTo
    {
        return $this->belongsTo(OperationalWallet::class, 'etoll_wallet_id');
    }

    public function fuelWallet(): BelongsTo
    {
        return $this->belongsTo(OperationalWallet::class, 'fuel_wallet_id');
    }

    public function expenses(): HasMany
    {
        return $this->hasMany(DriverTripExpense::class, 'trip_advance_id');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['advance_code', 'status', 'cash_advance_amount', 'cash_returned_amount', 'cash_reimbursed_amount'])
            ->logOnlyDirty()
            ->useLogName('wallets');
    }
}
