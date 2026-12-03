<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class RentalInvoice extends Model
{
    use LogsActivity;

    protected $fillable = [
        'invoice_number',
        'rental_id',
        'invoice_type',
        'period_sequence',
        'billing_period_start',
        'billing_period_end',
        'due_date',
        'subtotal',
        'tax_amount',
        'total_amount',
        'paid_amount',
        'status',
        'paid_at',
        'payment_method',
        'payment_reference',
        'is_auto_generated',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'period_sequence' => 'integer',
            'billing_period_start' => 'datetime',
            'billing_period_end' => 'datetime',
            'due_date' => 'datetime',
            'paid_at' => 'datetime',
            'subtotal' => 'decimal:2',
            'tax_amount' => 'decimal:2',
            'total_amount' => 'decimal:2',
            'paid_amount' => 'decimal:2',
            'is_auto_generated' => 'boolean',
        ];
    }

    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['invoice_number', 'status', 'total_amount', 'paid_amount'])
            ->logOnlyDirty()
            ->useLogName('finance');
    }
}
