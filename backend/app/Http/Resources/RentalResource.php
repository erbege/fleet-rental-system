<?php

namespace App\Http\Resources;

use App\Models\User;
use App\Services\DataMasker;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class RentalResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $user = $request->user();
        $canViewSensitive = $user && $user->checkPermissionTo('rentals.view_pii');
        $canViewFinancial = $user && $user->checkPermissionTo('rentals.view_financial');

        $customerPhone = $this->safeDecrypt(fn () => $this->customer_phone_encrypted);
        $identityCard = $this->safeDecrypt(fn () => $this->identity_card_number_encrypted);

        return [
            'id' => $this->id,
            'rental_code' => $this->rental_code,
            'vehicle_id' => $this->vehicle_id,
            'pickup_garage_id' => $this->pickup_garage_id,
            'driver_id' => $this->driver_id,
            'return_garage_id' => $this->return_garage_id,
            'pickup_garage' => $this->whenLoaded('pickupGarage'),
            'return_garage' => $this->whenLoaded('returnGarage'),
            'driver' => $this->whenLoaded('driver', function () {
                return $this->driver ? [
                    'id' => $this->driver->id,
                    'driver_code' => $this->driver->driver_code,
                    'name' => $this->driver->name,
                    'photo_url' => $this->driver->photo_url,
                    'employment_type' => $this->driver->employment_type,
                    'license_type' => $this->driver->license_type,
                    'status' => $this->driver->status,
                ] : null;
            }),
            'vehicle' => $this->whenLoaded('vehicle'),
            'customer_name' => $this->customer_name,
            'customer_phone' => $canViewSensitive ? ($customerPhone ?? $this->customer_phone_masked) : $this->customer_phone_masked,
            'identity_card_number' => $canViewSensitive
                ? ($identityCard ?? '********')
                : ($identityCard ? DataMasker::maskIdentity($identityCard) : '********'),
            'start_date' => $this->start_date?->toIso8601String(),
            'end_date' => $this->end_date?->toIso8601String(),
            'actual_return_date' => $this->actual_return_date?->toIso8601String(),
            'grace_until' => $this->grace_until?->toIso8601String(),
            'delay_reason' => $this->delay_reason,
            'cancellation_reason' => $this->cancellation_reason,
            'cancelled_at' => $this->cancelled_at?->toIso8601String(),
            'status' => $this->status,
            'vehicle_assignments' => $this->whenLoaded('vehicleAssignments'),
            'total_amount' => $canViewFinancial ? (float) $this->total_amount : null,
            'deposit_amount' => $canViewFinancial ? (float) $this->deposit_amount : null,
            'deposit_status' => $canViewFinancial ? $this->deposit_status : null,
            'deposit_applied_amount' => $canViewFinancial ? (float) ($this->deposit_applied_amount ?? 0) : null,
            'deposit_refunded_amount' => $canViewFinancial ? (float) ($this->deposit_refunded_amount ?? 0) : null,
            'deposit_forfeited_amount' => $canViewFinancial ? (float) ($this->deposit_forfeited_amount ?? 0) : null,
            'deposit_reconciled_at' => $canViewFinancial ? $this->deposit_reconciled_at?->toIso8601String() : null,
            'deposit_reconciler' => $this->whenLoaded('depositReconciler', function () {
                return $this->depositReconciler ? [
                    'id' => $this->depositReconciler->id,
                    'name' => $this->depositReconciler->name,
                ] : null;
            }),
            'deposit_movements' => $this->whenLoaded('depositMovements'),
            'with_driver' => $this->with_driver,
            'driver_mode' => $this->driver_mode ?? ($this->with_driver ? 'with_driver' : 'self_drive'),
            'service_package' => $this->service_package ?? 'standard',
            'duration_unit' => $this->duration_unit ?? 'daily',
            'duration_value' => $this->duration_value ?? 1,
            'billing_cycle' => $this->billing_cycle ?? 'prepaid',
            'auto_monthly_billing' => $canViewFinancial ? (bool) ($this->auto_monthly_billing ?? false) : null,
            'monthly_billing_timing' => $canViewFinancial ? ($this->monthly_billing_timing ?? 'advance') : null,
            'billing_anchor_day' => $canViewFinancial ? $this->billing_anchor_day : null,
            'billing_total_periods' => $canViewFinancial ? ($this->billing_total_periods ?? 1) : null,
            'billing_issued_periods' => $canViewFinancial ? ($this->billing_issued_periods ?? 0) : null,
            'monthly_recurring_amount' => $canViewFinancial ? (float) ($this->monthly_recurring_amount ?? 0) : null,
            'next_billing_at' => $canViewFinancial ? $this->next_billing_at?->toIso8601String() : null,
            'corporate_reference' => $this->corporate_reference,
            'route_notes' => $this->route_notes,
            'line_items' => $this->whenLoaded('lineItems'),
            'invoices' => $this->whenLoaded('invoices'),
            'receipt_print_count' => $this->receipt_print_count ?? 0,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }

    private function safeDecrypt(callable $getter): ?string
    {
        try {
            $value = $getter();

            return is_string($value) && $value !== '' ? $value : null;
        } catch (DecryptException) {
            return null;
        }
    }
}
