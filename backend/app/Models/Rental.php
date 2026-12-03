<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class Rental extends Model
{
    use LogsActivity;
    protected $fillable = [
        'rental_code',
        'vehicle_id',
        'pickup_garage_id',
        'driver_id',
        'return_garage_id',
        'customer_name',
        'customer_phone_masked',
        'customer_phone_encrypted',
        'identity_card_number_encrypted',
        'driver_license_encrypted',
        'start_date',
        'end_date',
        'actual_return_date',
        'grace_until',
        'delay_reason',
        'cancellation_reason',
        'cancelled_at',
        'status',
        'total_amount',
        'deposit_amount',
        'deposit_status',
        'deposit_applied_amount',
        'deposit_refunded_amount',
        'deposit_forfeited_amount',
        'deposit_reconciled_at',
        'deposit_reconciled_by',
        'with_driver',
        'driver_mode',
        'service_package',
        'duration_unit',
        'duration_value',
        'billing_cycle',
        'auto_monthly_billing',
        'monthly_billing_timing',
        'billing_anchor_day',
        'billing_total_periods',
        'billing_issued_periods',
        'monthly_recurring_amount',
        'next_billing_at',
        'corporate_reference',
        'route_notes',
        'receipt_print_count',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'customer_phone_encrypted' => 'encrypted',
            'identity_card_number_encrypted' => 'encrypted',
            'driver_license_encrypted' => 'encrypted',
            'start_date' => 'datetime',
            'end_date' => 'datetime',
            'actual_return_date' => 'datetime',
            'grace_until' => 'datetime',
            'cancelled_at' => 'datetime',
            'total_amount' => 'decimal:2',
            'deposit_amount' => 'decimal:2',
            'deposit_applied_amount' => 'decimal:2',
            'deposit_refunded_amount' => 'decimal:2',
            'deposit_forfeited_amount' => 'decimal:2',
            'deposit_reconciled_at' => 'datetime',
            'with_driver' => 'boolean',
            'auto_monthly_billing' => 'boolean',
            'billing_anchor_day' => 'integer',
            'billing_total_periods' => 'integer',
            'billing_issued_periods' => 'integer',
            'monthly_recurring_amount' => 'decimal:2',
            'next_billing_at' => 'datetime',
            'duration_value' => 'integer',
            'receipt_print_count' => 'integer',
        ];
    }

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class)->withTrashed();
    }

    public function pickupGarage(): BelongsTo
    {
        return $this->belongsTo(Garage::class, 'pickup_garage_id')->withTrashed();
    }

    public function returnGarage(): BelongsTo
    {
        return $this->belongsTo(Garage::class, 'return_garage_id')->withTrashed();
    }

    public function driver(): BelongsTo
    {
        return $this->belongsTo(Driver::class)->withTrashed();
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function financialTransactions(): HasMany
    {
        return $this->hasMany(FinancialTransaction::class);
    }

    public function incidents(): HasMany
    {
        return $this->hasMany(VehicleIncident::class);
    }

    public function vehicleAssignments(): HasMany
    {
        return $this->hasMany(RentalVehicleAssignment::class);
    }

    public function lineItems(): HasMany
    {
        return $this->hasMany(RentalLineItem::class);
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(RentalInvoice::class);
    }

    public function tripAdvances(): HasMany
    {
        return $this->hasMany(DriverTripAdvance::class);
    }

    public function depositMovements(): HasMany
    {
        return $this->hasMany(DepositMovement::class);
    }

    public function depositReconciler(): BelongsTo
    {
        return $this->belongsTo(User::class, 'deposit_reconciled_by');
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly(['rental_code', 'vehicle_id', 'status', 'deposit_status', 'actual_return_date'])
            ->logOnlyDirty()
            ->useLogName('rental');
    }
}
