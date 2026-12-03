<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriverTripExpense extends Model
{
    protected $fillable = [
        'trip_advance_id',
        'rental_id',
        'driver_id',
        'category',
        'payment_instrument',
        'wallet_id',
        'amount',
        'receipt_reference',
        'notes',
        'incurred_at',
        'recorded_by',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'incurred_at' => 'datetime',
        ];
    }

    public function tripAdvance(): BelongsTo
    {
        return $this->belongsTo(DriverTripAdvance::class, 'trip_advance_id');
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function driver(): BelongsTo
    {
        return $this->belongsTo(Driver::class);
    }

    public function wallet(): BelongsTo
    {
        return $this->belongsTo(OperationalWallet::class, 'wallet_id');
    }
}
