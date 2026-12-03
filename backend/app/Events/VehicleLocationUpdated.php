<?php

namespace App\Events;

use App\Models\Vehicle;
use App\Models\VehicleLocation;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class VehicleLocationUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(
        public readonly Vehicle $vehicle,
        public readonly VehicleLocation $location,
    ) {}

    public function broadcastOn(): array
    {
        return [
            new PrivateChannel('fleet.live'),
        ];
    }

    public function broadcastWith(): array
    {
        return [
            'vehicle_id' => $this->vehicle->id,
            'plate_number' => $this->vehicle->plate_number,
            'latitude' => $this->location->latitude,
            'longitude' => $this->location->longitude,
            'speed_kmh' => $this->location->speed_kmh,
            'heading' => $this->location->heading,
            'ignition' => $this->location->ignition,
            'engine_cut_off_active' => $this->vehicle->engine_cut_off_active,
            'recorded_at' => $this->location->recorded_at?->toIso8601String(),
        ];
    }
}
