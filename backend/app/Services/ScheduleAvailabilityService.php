<?php

namespace App\Services;

use App\Models\CompanySetting;
use App\Models\Rental;
use Carbon\Carbon;
use Carbon\CarbonInterface;

class ScheduleAvailabilityService
{
    public const BLOCKING_RENTAL_STATUSES = ['reserved', 'active', 'overdue'];

    public static function minTurnaroundHours(): int
    {
        return (int) (CompanySetting::first()?->min_turnaround_hours ?? 3);
    }

    /**
     * Find the first conflicting rental for a vehicle in [start, end] including garage turnaround buffer.
     */
    public static function findVehicleConflict(
        int $vehicleId,
        CarbonInterface $start,
        CarbonInterface $end,
        ?int $excludeRentalId = null,
        ?int $turnaroundHours = null,
        bool $lock = false,
    ): ?Rental {
        $buffer = $turnaroundHours ?? self::minTurnaroundHours();

        $query = Rental::query()
            ->where('vehicle_id', $vehicleId)
            ->whereIn('status', self::BLOCKING_RENTAL_STATUSES);

        if ($excludeRentalId !== null) {
            $query->where('id', '!=', $excludeRentalId);
        }
        if ($lock) {
            $query->lockForUpdate();
        }

        $candidates = $query->get(['id', 'rental_code', 'status', 'start_date', 'end_date', 'grace_until']);

        return self::firstOverlapping($candidates, $start, $end, $buffer);
    }

    /**
     * Find the first conflicting rental for a driver in [start, end] including turnaround buffer.
     */
    public static function findDriverConflict(
        int $driverId,
        CarbonInterface $start,
        CarbonInterface $end,
        ?int $excludeRentalId = null,
        ?int $turnaroundHours = null,
        bool $lock = false,
    ): ?Rental {
        $buffer = $turnaroundHours ?? self::minTurnaroundHours();

        $query = Rental::query()
            ->where('driver_id', $driverId)
            ->whereIn('status', self::BLOCKING_RENTAL_STATUSES);

        if ($excludeRentalId !== null) {
            $query->where('id', '!=', $excludeRentalId);
        }
        if ($lock) {
            $query->lockForUpdate();
        }

        $candidates = $query->get(['id', 'rental_code', 'status', 'start_date', 'end_date', 'grace_until']);

        return self::firstOverlapping($candidates, $start, $end, $buffer);
    }

    /**
     * @param  iterable<int, Rental>  $candidates
     */
    public static function firstOverlapping(
        iterable $candidates,
        CarbonInterface $start,
        CarbonInterface $end,
        int $bufferHours,
    ): ?Rental {
        $reqStart = Carbon::parse($start);
        $reqEndBuffered = Carbon::parse($end)->copy()->addHours($bufferHours);

        foreach ($candidates as $rental) {
            if (! $rental->start_date || ! ($rental->grace_until || $rental->end_date)) {
                continue;
            }
            $exStart = Carbon::parse($rental->start_date);
            $exEnd = Carbon::parse($rental->grace_until ?? $rental->end_date)->copy()->addHours($bufferHours);

            if ($exStart->lt($reqEndBuffered) && $exEnd->gt($reqStart)) {
                return $rental;
            }
        }

        return null;
    }
}
