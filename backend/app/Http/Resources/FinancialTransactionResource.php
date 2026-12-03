<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class FinancialTransactionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $user = $request->user();
        $canViewBank = $user && $user->checkPermissionTo('finance.view');

        return [
            'id' => $this->id,
            'transaction_code' => $this->transaction_code,
            'type' => $this->type,
            'category' => $this->category,
            'amount' => (float) $this->amount,
            'bank_account_info' => $canViewBank ? $this->bank_account_info_encrypted : null,
            'vehicle_id' => $this->vehicle_id,
            'rental_id' => $this->rental_id,
            'work_order_id' => $this->work_order_id,
            'payment_status' => $this->payment_status,
            'idempotency_key' => $this->idempotency_key,
            'approval_status' => $this->approval_status,
            'is_escrow' => (bool) ($this->is_escrow ?? false),
            'notes' => $this->notes,
            'voided_at' => $this->voided_at?->toIso8601String(),
            'void_reason' => $this->void_reason,
            'transaction_date' => $this->transaction_date?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
