<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Vehicle;
use App\Models\VehicleRatePlan;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class RatePlanController extends Controller
{
    public function index(): JsonResponse
    {
        $vehicles = Vehicle::with('ratePlan')
            ->orderBy('plate_number')
            ->get(['id', 'plate_number', 'brand', 'model', 'year', 'daily_rate', 'status']);

        return response()->json(['data' => $vehicles]);
    }

    public function upsert(Request $request, Vehicle $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'hourly_rate' => ['required', 'numeric', 'min:0'],
            'half_day_rate' => ['required', 'numeric', 'min:0'],
            'daily_rate' => ['required', 'numeric', 'min:0'],
            'weekly_rate' => ['required', 'numeric', 'min:0'],
            'monthly_rate' => ['required', 'numeric', 'min:0'],
            'yearly_rate' => ['required', 'numeric', 'min:0'],
            'overtime_rate_per_hour' => ['required', 'numeric', 'min:0'],
            'driver_daily_surcharge' => ['required', 'numeric', 'min:0'],
            'all_in_daily_surcharge' => ['required', 'numeric', 'min:0'],
            'min_duration_hours' => ['required', 'integer', 'min:1', 'max:24'],
        ]);

        $plan = VehicleRatePlan::updateOrCreate(
            ['vehicle_id' => $vehicle->id],
            $validated
        );

        $vehicle->update(['daily_rate' => $validated['daily_rate']]);

        AuditLogger::log(
            action: 'RATE_PLAN_UPDATED',
            reason: "Updated rate plan for {$vehicle->plate_number}",
            userId: $request->user()->id,
            vehicleId: $vehicle->id,
            after: $plan->toArray(),
            request: $request,
        );

        return response()->json(['data' => $plan->fresh()]);
    }
}
