<?php

namespace App\Http\Controllers\Api\V1;

use App\Events\VehicleLocationUpdated;
use App\Http\Controllers\Controller;
use App\Models\Geofence;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleLocation;
use App\Services\AuditLogger;
use App\Services\GeoService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class TelemetryController extends Controller
{
    public function ingest(Request $request): JsonResponse
    {
        $configuredSecret = (string) config('services.gps.ingest_secret', '');
        if ($configuredSecret !== '') {
            $providedSecret = (string) $request->header('X-GPS-Secret', '');
            if (! hash_equals($configuredSecret, $providedSecret)) {
                return response()->json(['message' => 'Invalid or missing GPS ingest secret.'], 401);
            }
        }

        $validated = $request->validate([
            'device_imei' => ['required', 'string', 'max:50'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'speed_kmh' => ['required', 'numeric', 'min:0', 'max:350'],
            'heading' => ['nullable', 'integer', 'between:0,360'],
            'ignition' => ['nullable', 'boolean'],
            'battery_voltage' => ['nullable', 'numeric', 'min:0', 'max:48'],
            'power_cut' => ['nullable', 'boolean'],
            'recorded_at' => ['nullable', 'date'],
        ]);

        $vehicle = Vehicle::where('device_imei', $validated['device_imei'])
            ->orWhere('backup_device_imei', $validated['device_imei'])
            ->first();

        if (! $vehicle) {
            return response()->json(['message' => 'Unknown GPS device IMEI.'], 404);
        }

        return DB::transaction(function () use ($vehicle, $validated) {
            $recordedAt = $validated['recorded_at'] ?? now();
            $powerCut = (bool) ($validated['power_cut'] ?? false);

            $location = VehicleLocation::create([
                'vehicle_id' => $vehicle->id,
                'device_imei' => $validated['device_imei'],
                'latitude' => $validated['latitude'],
                'longitude' => $validated['longitude'],
                'speed_kmh' => $validated['speed_kmh'],
                'heading' => $validated['heading'] ?? null,
                'ignition' => (bool) ($validated['ignition'] ?? false),
                'battery_voltage' => $validated['battery_voltage'] ?? null,
                'power_cut' => $powerCut,
                'recorded_at' => $recordedAt,
            ]);

            $cutOffActive = $vehicle->engine_cut_off_active;
            if ($vehicle->engine_cut_off_mode === 'arm_standby' && (float) $validated['speed_kmh'] < 5.0) {
                $cutOffActive = true;
            }

            $vehicle->update([
                'last_latitude' => $validated['latitude'],
                'last_longitude' => $validated['longitude'],
                'last_speed_kmh' => $validated['speed_kmh'],
                'last_seen_at' => $recordedAt,
                'engine_cut_off_active' => $cutOffActive,
            ]);

            $alertsTriggered = [];

            if ($powerCut) {
                $alertsTriggered[] = VehicleAlert::create([
                    'vehicle_id' => $vehicle->id,
                    'type' => 'tamper',
                    'severity' => 'critical',
                    'message' => "GPS power cut / tamper detected on {$vehicle->plate_number}",
                    'metadata' => ['device_imei' => $validated['device_imei']],
                ]);
            }

            // Early Alternator / Battery Drop Warning (< 12.2V while ignition is ON)
            $ignition = (bool) ($validated['ignition'] ?? false);
            $batteryVoltage = $validated['battery_voltage'] ?? null;
            if ($ignition && $batteryVoltage !== null && (float) $batteryVoltage < 12.2) {
                $hasOpenBatteryAlert = VehicleAlert::where('vehicle_id', $vehicle->id)
                    ->where('type', 'low_battery')
                    ->whereNull('resolved_at')
                    ->exists();

                if (! $hasOpenBatteryAlert) {
                    $alertsTriggered[] = VehicleAlert::create([
                        'vehicle_id' => $vehicle->id,
                        'type' => 'low_battery',
                        'severity' => 'warning',
                        'message' => "Tegangan aki/alternator rendah ({$batteryVoltage}V) saat mesin menyala pada {$vehicle->plate_number}",
                        'metadata' => ['battery_voltage' => (float) $batteryVoltage],
                    ]);
                }
            }

            // Unexpected Prolonged Stop Detection (>= 30 minutes stationary while rented)
            if ($vehicle->status === Vehicle::STATUS_RENTED && (float) $validated['speed_kmh'] < 1.0) {
                $lastMoving = VehicleLocation::where('vehicle_id', $vehicle->id)
                    ->where('speed_kmh', '>=', 5.0)
                    ->latest('recorded_at')
                    ->first();

                $firstStationaryAfterMove = VehicleLocation::where('vehicle_id', $vehicle->id)
                    ->where('speed_kmh', '<', 1.0)
                    ->when($lastMoving, fn ($q) => $q->where('recorded_at', '>', $lastMoving->recorded_at))
                    ->orderBy('recorded_at')
                    ->first();

                if ($firstStationaryAfterMove) {
                    $stoppedMinutes = Carbon::parse($firstStationaryAfterMove->recorded_at)
                        ->diffInMinutes(Carbon::parse($recordedAt));

                    if ($stoppedMinutes >= 30) {
                        $hasOpenStopAlert = VehicleAlert::where('vehicle_id', $vehicle->id)
                            ->where('type', 'unexpected_stop')
                            ->whereNull('resolved_at')
                            ->exists();

                        if (! $hasOpenStopAlert) {
                            $alertsTriggered[] = VehicleAlert::create([
                                'vehicle_id' => $vehicle->id,
                                'type' => 'unexpected_stop',
                                'severity' => 'warning',
                                'message' => "Unit {$vehicle->plate_number} berhenti tidak wajar selama {$stoppedMinutes} menit di perjalanan",
                                'metadata' => [
                                    'stopped_minutes' => $stoppedMinutes,
                                    'latitude' => $validated['latitude'],
                                    'longitude' => $validated['longitude'],
                                ],
                            ]);
                        }
                    }
                }
            }

            $activeGeofences = Geofence::where('is_active', true)->get();
            if ($activeGeofences->isNotEmpty()) {
                $insideAny = $activeGeofences->contains(function (Geofence $fence) use ($validated) {
                    return GeoService::distanceMeters(
                        (float) $validated['latitude'],
                        (float) $validated['longitude'],
                        (float) $fence->center_lat,
                        (float) $fence->center_lng
                    ) <= $fence->radius_meters;
                });

                if (! $insideAny) {
                    $alertsTriggered[] = VehicleAlert::create([
                        'vehicle_id' => $vehicle->id,
                        'type' => 'geofence_violation',
                        'severity' => 'critical',
                        'message' => "Vehicle {$vehicle->plate_number} exited authorized geofence area",
                        'metadata' => [
                            'latitude' => $validated['latitude'],
                            'longitude' => $validated['longitude'],
                        ],
                    ]);
                }
            }

            $freshVehicle = $vehicle->fresh();
            VehicleLocationUpdated::dispatch($freshVehicle, $location);

            return response()->json([
                'location_id' => $location->id,
                'engine_cut_off_active' => $cutOffActive,
                'alerts_triggered' => count($alertsTriggered),
            ], 201);
        });
    }

    public function livePositions(): JsonResponse
    {
        $vehicles = Vehicle::with([
            'activeRental:id,rental_code,vehicle_id,driver_id,customer_name,with_driver,driver_mode,service_package,status',
            'activeRental.driver:id,driver_code,name,photo_url,employment_type,license_type',
            'alerts' => fn ($q) => $q->whereNull('resolved_at')->latest(),
        ])
            ->select([
                'id',
                'plate_number',
                'brand',
                'model',
                'status',
                'last_latitude',
                'last_longitude',
                'last_speed_kmh',
                'last_seen_at',
                'engine_cut_off_active',
                'engine_cut_off_mode',
            ])
            ->get();

        return response()->json(['data' => $vehicles]);
    }

    public function routeHistory(Vehicle $vehicle): JsonResponse
    {
        $locations = $vehicle->locations()
            ->orderByDesc('recorded_at')
            ->limit(200)
            ->get();

        return response()->json(['data' => $locations]);
    }

    public function alerts(): JsonResponse
    {
        $alerts = VehicleAlert::with('vehicle:id,plate_number,brand,model')
            ->whereNull('resolved_at')
            ->latest()
            ->get();

        return response()->json(['data' => $alerts]);
    }

    public function resolveAlert(Request $request, VehicleAlert $alert): JsonResponse
    {
        $alert->update([
            'resolved_at' => now(),
            'resolved_by' => $request->user()->id,
        ]);

        return response()->json(['data' => $alert->fresh()]);
    }

    public function geofences(): JsonResponse
    {
        return response()->json(['data' => Geofence::all()]);
    }

    public function storeGeofence(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'center_lat' => ['required', 'numeric', 'between:-90,90'],
            'center_lng' => ['required', 'numeric', 'between:-180,180'],
            'radius_meters' => ['required', 'integer', 'min:100'],
            'is_active' => ['boolean'],
        ]);

        $geofence = Geofence::create($validated);

        return response()->json(['data' => $geofence], 201);
    }

    public function updateGeofence(Request $request, Geofence $geofence): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'center_lat' => ['sometimes', 'required', 'numeric', 'between:-90,90'],
            'center_lng' => ['sometimes', 'required', 'numeric', 'between:-180,180'],
            'radius_meters' => ['sometimes', 'required', 'integer', 'min:100'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $before = $geofence->only(['name', 'center_lat', 'center_lng', 'radius_meters', 'is_active']);
        $geofence->update($validated);
        $fresh = $geofence->fresh();

        AuditLogger::log(
            action: 'GEOFENCE_UPDATED',
            reason: "Updated geofence {$fresh->name}",
            userId: $request->user()->id,
            before: $before,
            after: $fresh->only(['name', 'center_lat', 'center_lng', 'radius_meters', 'is_active']),
            request: $request,
        );

        return response()->json(['data' => $fresh]);
    }

    public function deleteGeofence(Request $request, Geofence $geofence): JsonResponse
    {
        $before = $geofence->only(['id', 'name', 'center_lat', 'center_lng', 'radius_meters']);
        $name = $geofence->name;
        $geofence->delete();

        AuditLogger::log(
            action: 'GEOFENCE_DELETED',
            reason: "Deleted geofence {$name}",
            userId: $request->user()->id,
            before: $before,
            request: $request,
        );

        return response()->json(['message' => "Geofence {$name} deleted."]);
    }
}
