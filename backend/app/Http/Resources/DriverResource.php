<?php

namespace App\Http\Resources;

use App\Models\User;
use App\Services\DataMasker;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DriverResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $user = $request->user();
        $canViewFinancial = $user && $user->checkPermissionTo('finance.view');

        $phoneDecrypted = $this->safeEncryptedAttr('phone_encrypted', $this->phone_masked);
        $licenseDecrypted = $this->safeEncryptedAttr('license_number_encrypted');
        $bankDecrypted = $canViewFinancial
            ? $this->safeEncryptedAttr('bank_account_info_encrypted')
            : null;

        return [
            'id' => $this->id,
            'driver_code' => $this->driver_code,
            'name' => $this->name,
            'photo_url' => $this->photo_url,
            'phone' => $canViewFinancial ? ($phoneDecrypted ?? $this->phone_masked) : $this->phone_masked,
            'license_number' => $licenseDecrypted !== null
                ? ($canViewFinancial ? $licenseDecrypted : DataMasker::maskIdentity($licenseDecrypted))
                : '********',
            'license_type' => $this->license_type,
            'employment_type' => $this->employment_type,
            'pay_cycle' => $this->pay_cycle,
            'base_salary' => $canViewFinancial ? (float) $this->base_salary : null,
            'trip_rate_daily' => (float) $this->trip_rate_daily,
            'trip_rate_hourly' => (float) $this->trip_rate_hourly,
            'overtime_rate_per_hour' => (float) $this->overtime_rate_per_hour,
            'bank_account_info' => $bankDecrypted,
            'status' => $this->status,
            'created_at' => $this->created_at?->toIso8601String(),
            'deleted_at' => $this->deleted_at?->toIso8601String(),
        ];
    }

    private function safeEncryptedAttr(string $attribute, ?string $fallback = null): ?string
    {
        try {
            return $this->{$attribute};
        } catch (\Throwable) {
            return $fallback;
        }
    }
}
