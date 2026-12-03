<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class CompanySetting extends Model
{
    use LogsActivity;

    protected $fillable = [
        'company_name',
        'company_tagline',
        'company_address',
        'company_phone',
        'company_email',
        'company_npwp',
        'receipt_footer_note',
        'default_deposit_amount',
        'min_turnaround_hours',
        'booking_grace_hours',
        'require_booking_deposit',
        'forfeit_deposit_on_cancel',
        'allow_retail_postpaid',
        'postpaid_requires_deposit',
        'default_invoice_due_days',
    ];

    protected function casts(): array
    {
        return [
            'default_deposit_amount' => 'decimal:2',
            'min_turnaround_hours' => 'integer',
            'booking_grace_hours' => 'integer',
            'require_booking_deposit' => 'boolean',
            'forfeit_deposit_on_cancel' => 'boolean',
            'allow_retail_postpaid' => 'boolean',
            'postpaid_requires_deposit' => 'boolean',
            'default_invoice_due_days' => 'integer',
        ];
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logOnly([
                'company_name',
                'company_phone',
                'company_address',
                'default_deposit_amount',
                'min_turnaround_hours',
                'booking_grace_hours',
                'require_booking_deposit',
                'forfeit_deposit_on_cancel',
                'allow_retail_postpaid',
                'postpaid_requires_deposit',
                'default_invoice_due_days',
            ])
            ->logOnlyDirty()
            ->useLogName('settings');
    }
}
