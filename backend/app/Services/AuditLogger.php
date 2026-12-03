<?php

namespace App\Services;

use App\Models\SecurityAuditLog;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Http\Request;

class AuditLogger
{
    public static function log(
        string $action,
        string $reason,
        ?int $userId = null,
        ?int $vehicleId = null,
        ?array $before = null,
        ?array $after = null,
        ?Request $request = null,
    ): SecurityAuditLog {
        $req = $request ?? request();
        $resolvedUserId = $userId ?? $req?->user()?->id;

        $audit = SecurityAuditLog::create([
            'vehicle_id' => $vehicleId,
            'user_id' => $resolvedUserId,
            'action' => $action,
            'reason' => $reason,
            'payload_before' => $before,
            'payload_after' => $after,
            'ip_address' => $req?->ip(),
            'user_agent' => $req?->userAgent(),
            'created_at' => now(),
        ]);

        // Mirror into Spatie Activitylog
        $logger = activity('security')
            ->event($action)
            ->withProperties([
                'vehicle_id' => $vehicleId,
                'before' => $before,
                'after' => $after,
                'ip_address' => $req?->ip(),
            ]);

        if ($resolvedUserId && ($user = User::find($resolvedUserId))) {
            $logger->causedBy($user);
        }

        if ($vehicleId && ($vehicle = Vehicle::find($vehicleId))) {
            $logger->performedOn($vehicle);
        }

        $logger->log($reason);

        return $audit;
    }
}
