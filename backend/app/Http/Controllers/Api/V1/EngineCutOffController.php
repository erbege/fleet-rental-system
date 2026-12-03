<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Vehicle;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class EngineCutOffController extends Controller
{
    public function cutOff(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'mode' => ['required', Rule::in(['arm_standby', 'immediate'])],
            'reason' => ['required', 'string', 'min:5', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $locked = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();
            $speed = (float) $locked->last_speed_kmh;

            // Fail-safe rule: immediate cut-off is forbidden if vehicle speed >= 5 km/h
            if ($validated['mode'] === 'immediate' && $speed >= 5.0) {
                AuditLogger::log(
                    action: 'ENGINE_CUTOFF_BLOCKED_FAILSAFE',
                    reason: $validated['reason'] . " (Blocked at speed {$speed} km/h)",
                    userId: $request->user()->id,
                    vehicleId: $locked->id,
                    before: ['speed_kmh' => $speed, 'engine_cut_off_active' => $locked->engine_cut_off_active],
                    request: $request,
                );

                return response()->json([
                    'message' => 'Fail-safe blocked: vehicle speed is >= 5 km/h. Use arm_standby mode instead.',
                    'current_speed_kmh' => $speed,
                ], 422);
            }

            $before = [
                'engine_cut_off_active' => $locked->engine_cut_off_active,
                'engine_cut_off_mode' => $locked->engine_cut_off_mode,
                'speed_kmh' => $speed,
            ];

            $executeNow = $speed < 5.0;

            $locked->update([
                'engine_cut_off_active' => $executeNow,
                'engine_cut_off_mode' => $validated['mode'],
            ]);

            $after = [
                'engine_cut_off_active' => $executeNow,
                'engine_cut_off_mode' => $validated['mode'],
            ];

            AuditLogger::log(
                action: $executeNow ? 'ENGINE_CUTOFF_EXECUTE' : 'ENGINE_CUTOFF_ARMED',
                reason: $validated['reason'],
                userId: $request->user()->id,
                vehicleId: $locked->id,
                before: $before,
                after: $after,
                request: $request,
            );

            return response()->json([
                'data' => $locked->fresh(),
                'executed_immediately' => $executeNow,
            ]);
        });
    }

    public function restore(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $vehicle, $validated) {
            $locked = Vehicle::whereKey($vehicle->id)->lockForUpdate()->firstOrFail();

            $before = [
                'engine_cut_off_active' => $locked->engine_cut_off_active,
                'engine_cut_off_mode' => $locked->engine_cut_off_mode,
            ];

            $locked->update([
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'none',
            ]);

            AuditLogger::log(
                action: 'ENGINE_CUTOFF_RESTORED',
                reason: $validated['reason'],
                userId: $request->user()->id,
                vehicleId: $locked->id,
                before: $before,
                after: ['engine_cut_off_active' => false, 'engine_cut_off_mode' => 'none'],
                request: $request,
            );

            return response()->json(['data' => $locked->fresh()]);
        });
    }
}
