<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Rental;
use App\Models\Vehicle;
use App\Models\VehicleIncident;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class IncidentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $incidents = VehicleIncident::with([
            'vehicle:id,plate_number,brand,model,status',
            'rental:id,rental_code,customer_name,status',
            'assignedOfficer:id,name,role',
        ])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->string('type')))
            ->when($request->filled('vehicle_id'), fn ($q) => $q->where('vehicle_id', $request->integer('vehicle_id')))
            ->latest()
            ->get();

        return response()->json(['data' => $incidents]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'vehicle_id' => ['required', 'exists:vehicles,id'],
            'rental_id' => ['nullable', 'exists:rentals,id'],
            'type' => ['required', Rule::in(VehicleIncident::TYPES)],
            'severity' => ['nullable', Rule::in(VehicleIncident::SEVERITIES)],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'description' => ['required', 'string', 'min:5', 'max:2000'],
            'evidence_photos' => ['nullable', 'array'],
            'evidence_photos.*' => ['string', 'max:500'],
            'insurance_claim_number' => ['nullable', 'string', 'max:80'],
        ]);

        $vehicle = Vehicle::findOrFail($validated['vehicle_id']);

        $rentalId = $validated['rental_id'] ?? Rental::where('vehicle_id', $vehicle->id)
            ->whereIn('status', ['active', 'overdue'])
            ->latest()
            ->value('id');

        $incident = VehicleIncident::create([
            'incident_code' => 'INC-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
            'vehicle_id' => $vehicle->id,
            'rental_id' => $rentalId,
            'type' => $validated['type'],
            'severity' => $validated['severity'] ?? 'medium',
            'status' => 'reported',
            'latitude' => $validated['latitude'] ?? $vehicle->last_latitude,
            'longitude' => $validated['longitude'] ?? $vehicle->last_longitude,
            'description' => $validated['description'],
            'evidence_photos' => $validated['evidence_photos'] ?? null,
            'insurance_claim_number' => $validated['insurance_claim_number'] ?? null,
            'reported_by' => $request->user()->id,
        ]);

        AuditLogger::log(
            action: 'INCIDENT_REPORTED',
            reason: "{$incident->incident_code} ({$incident->type}): {$incident->description}",
            userId: $request->user()->id,
            vehicleId: $vehicle->id,
            after: ['incident_code' => $incident->incident_code, 'severity' => $incident->severity],
            request: $request,
        );

        return response()->json([
            'data' => $incident->load(['vehicle:id,plate_number,brand,model', 'rental:id,rental_code,customer_name']),
        ], 201);
    }

    public function updateStatus(Request $request, VehicleIncident $incident): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', Rule::in(VehicleIncident::STATUSES)],
            'assigned_officer_id' => ['nullable', 'exists:users,id'],
            'insurance_claim_number' => ['nullable', 'string', 'max:80'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $before = [
            'status' => $incident->status,
            'assigned_officer_id' => $incident->assigned_officer_id,
        ];

        $incident->update([
            'status' => $validated['status'],
            'assigned_officer_id' => $validated['assigned_officer_id'] ?? $incident->assigned_officer_id,
            'insurance_claim_number' => $validated['insurance_claim_number'] ?? $incident->insurance_claim_number,
            'resolved_at' => $validated['status'] === 'resolved' ? now() : $incident->resolved_at,
        ]);

        AuditLogger::log(
            action: 'INCIDENT_UPDATED',
            reason: $validated['notes'] ?? "Incident {$incident->incident_code} updated to {$validated['status']}",
            userId: $request->user()->id,
            vehicleId: $incident->vehicle_id,
            before: $before,
            after: ['status' => $incident->status, 'assigned_officer_id' => $incident->assigned_officer_id],
            request: $request,
        );

        return response()->json([
            'data' => $incident->fresh()->load(['vehicle:id,plate_number,brand,model', 'assignedOfficer:id,name,role']),
        ]);
    }
}
