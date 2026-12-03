<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class OperationalWallet extends Model
{
    use LogsActivity;

    protected $fillable = [
        'wallet_code',
        'type',
        'name',
        'card_or_account_number',
        'vehicle_id',
        'current_balance',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'current_balance' => 'decimal:2',
            'is_active' => 'boolean',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function topups(): HasMany
    {
        return $this->hasMany(WalletTopup::class, 'wallet_id');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['wallet_code', 'type', 'name', 'current_balance', 'is_active'])
            ->logOnlyDirty()
            ->useLogName('wallets');
    }
}
