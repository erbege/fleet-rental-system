<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class FinancialTransaction extends Model
{
    use LogsActivity;
    protected $fillable = [
        'transaction_code',
        'type',
        'category',
        'amount',
        'bank_account_info_encrypted',
        'vehicle_id',
        'rental_id',
        'invoice_id',
        'work_order_id',
        'payment_status',
        'is_escrow',
        'idempotency_key',
        'approval_status',
        'approved_by',
        'notes',
        'voided_at',
        'voided_by',
        'void_reason',
        'transaction_date',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'is_escrow' => 'boolean',
            'bank_account_info_encrypted' => 'encrypted',
            'transaction_date' => 'datetime',
            'voided_at' => 'datetime',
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

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(RentalInvoice::class, 'invoice_id');
    }

    public function workOrder(): BelongsTo
    {
        return $this->belongsTo(MaintenanceWorkOrder::class, 'work_order_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['transaction_code', 'type', 'category', 'amount', 'payment_status', 'approval_status'])
            ->logOnlyDirty()
            ->useLogName('finance');
    }
}
