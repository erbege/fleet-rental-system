<?php

namespace App\Services;

use App\Models\Vehicle;
use Carbon\Carbon;
use Carbon\CarbonInterface;

class RentalPricingService
{
    public const DRIVER_MODES = ['self_drive', 'with_driver'];

    public const SERVICE_PACKAGES = [
        'standard',
        'all_in',
        'tour',
        'shuttle_project',
        'carsharing',
    ];

    public const DURATION_UNITS = [
        'hourly',
        'half_day',
        'daily',
        'weekly',
        'monthly',
        'yearly',
    ];

    public const BILLING_CYCLES = [
        'prepaid',
        'postpaid',
        'monthly_invoice',
        'corporate_po',
    ];

    public const MONTHLY_BILLING_TIMINGS = [
        'advance',
        'arrears',
    ];

    /**
     * Calculate transparent multi-service rental pricing and itemized line items.
     *
     * @return array{
     *   driver_mode: string,
     *   service_package: string,
     *   duration_unit: string,
     *   duration_value: int,
     *   equivalent_days: float,
     *   computed_end_date: string,
     *   subtotal: float,
     *   total_amount: float,
     *   line_items: array<int, array<string, mixed>>
     * }
     */
    public static function calculate(
        Vehicle $vehicle,
        string $durationUnit,
        int $durationValue,
        string $driverMode,
        string $servicePackage,
        ?CarbonInterface $startDate = null,
        float $extraFee = 0.0,
        float $discountAmount = 0.0,
    ): array {
        $vehicle->loadMissing('ratePlan');
        $plan = $vehicle->ratePlan;

        $qty = max(1, $durationValue);
        $effectiveDriverMode = match ($servicePackage) {
            'all_in' => 'with_driver',
            'carsharing' => 'self_drive',
            default => $driverMode,
        };

        $dailyRate = (float) ($plan?->daily_rate ?: $vehicle->daily_rate ?: 500000);
        $hourlyRate = (float) (($plan && (float) $plan->hourly_rate > 0) ? $plan->hourly_rate : round($dailyRate / 10, -3));
        $halfDayRate = (float) (($plan && (float) $plan->half_day_rate > 0) ? $plan->half_day_rate : round($dailyRate * 0.65, -3));
        $weeklyRate = (float) (($plan && (float) $plan->weekly_rate > 0) ? $plan->weekly_rate : round($dailyRate * 6, -3));
        $monthlyRate = (float) (($plan && (float) $plan->monthly_rate > 0) ? $plan->monthly_rate : round($dailyRate * 22, -3));
        $yearlyRate = (float) (($plan && (float) $plan->yearly_rate > 0) ? $plan->yearly_rate : round($dailyRate * 220, -3));
        $driverDailySurcharge = (float) ($plan?->driver_daily_surcharge ?? 150000);
        $allInDailySurcharge = (float) ($plan?->all_in_daily_surcharge ?? 250000);

        [$unitPrice, $unitLabel, $equivalentDays] = match ($durationUnit) {
            'hourly' => [$hourlyRate, 'jam', max(0.5, ceil($qty / 12) * 0.5)],
            'half_day' => [$halfDayRate, 'half-day (12j)', $qty * 0.5],
            'weekly' => [$weeklyRate, 'minggu', (float) ($qty * 7)],
            'monthly' => [$monthlyRate, 'bulan', (float) ($qty * 30)],
            'yearly' => [$yearlyRate, 'tahun', (float) ($qty * 365)],
            default => [$dailyRate, 'hari', (float) $qty],
        };

        $packageLabel = match ($servicePackage) {
            'all_in' => 'All-In Full Service',
            'tour' => 'Wisata / City Tour',
            'shuttle_project' => 'Shuttle & Proyek Khusus',
            'carsharing' => 'Carsharing Hub Mandiri',
            default => 'Sewa Unit Reguler',
        };

        $baseSubtotal = round($unitPrice * $qty, 2);
        $lineItems = [
            [
                'item_type' => 'base_rental',
                'description' => "{$packageLabel} — {$vehicle->plate_number} ({$qty} {$unitLabel})",
                'qty' => (float) $qty,
                'unit' => $unitLabel,
                'unit_price' => $unitPrice,
                'subtotal' => $baseSubtotal,
            ],
        ];

        if ($effectiveDriverMode === 'with_driver' && $driverDailySurcharge > 0) {
            $driverSubtotal = round($driverDailySurcharge * $equivalentDays, 2);
            $lineItems[] = [
                'item_type' => 'driver_fee',
                'description' => "Jasa Pengemudi ({$equivalentDays} hari ekv.)",
                'qty' => $equivalentDays,
                'unit' => 'hari',
                'unit_price' => $driverDailySurcharge,
                'subtotal' => $driverSubtotal,
            ];
        }

        if ($servicePackage === 'all_in' && $allInDailySurcharge > 0) {
            $allInSubtotal = round($allInDailySurcharge * $equivalentDays, 2);
            $lineItems[] = [
                'item_type' => 'all_in_package',
                'description' => "Paket All-In (BBM, Tol, Parkir & Akomodasi Sopir - {$equivalentDays} hari)",
                'qty' => $equivalentDays,
                'unit' => 'hari',
                'unit_price' => $allInDailySurcharge,
                'subtotal' => $allInSubtotal,
            ];
        }

        if ($extraFee > 0) {
            $addonType = $servicePackage === 'tour' ? 'tour_addon' : ($servicePackage === 'shuttle_project' ? 'shuttle_project_addon' : 'addon');
            $addonDesc = match ($servicePackage) {
                'tour' => 'Biaya Tambahan Rute / Paket Wisata',
                'shuttle_project' => 'Biaya Mobilisasi Shuttle / Proyek',
                default => 'Biaya Tambahan Layanan',
            };
            $lineItems[] = [
                'item_type' => $addonType,
                'description' => $addonDesc,
                'qty' => 1.0,
                'unit' => 'paket',
                'unit_price' => round($extraFee, 2),
                'subtotal' => round($extraFee, 2),
            ];
        }

        $grossSubtotal = array_reduce($lineItems, fn (float $sum, array $item) => $sum + (float) $item['subtotal'], 0.0);

        $appliedDiscount = max(0.0, min($grossSubtotal, $discountAmount));
        if ($appliedDiscount > 0) {
            $lineItems[] = [
                'item_type' => 'discount',
                'description' => 'Diskon Kontrak / Korporat',
                'qty' => 1.0,
                'unit' => 'paket',
                'unit_price' => -$appliedDiscount,
                'subtotal' => -$appliedDiscount,
            ];
        }

        $totalAmount = max(0.0, round($grossSubtotal - $appliedDiscount, 2));
        $start = $startDate ? Carbon::instance($startDate) : now();
        $end = self::computeEndDate($start, $durationUnit, $qty);
        $recommendedMonthlyPeriods = $durationUnit === 'yearly'
            ? ($qty * 12)
            : ($durationUnit === 'monthly' ? $qty : 1);

        return [
            'driver_mode' => $effectiveDriverMode,
            'service_package' => $servicePackage,
            'duration_unit' => $durationUnit,
            'duration_value' => $qty,
            'equivalent_days' => $equivalentDays,
            'computed_end_date' => $end->toIso8601String(),
            'subtotal' => round($grossSubtotal, 2),
            'total_amount' => $totalAmount,
            'billing_options' => [
                'supports_auto_monthly' => $durationUnit === 'yearly' || ($durationUnit === 'monthly' && $qty > 1),
                'recommended_monthly_periods' => $recommendedMonthlyPeriods,
                'monthly_installment_estimate' => $recommendedMonthlyPeriods > 0
                    ? round($totalAmount / $recommendedMonthlyPeriods, 2)
                    : $totalAmount,
            ],
            'line_items' => $lineItems,
        ];
    }

    public static function computeEndDate(CarbonInterface $start, string $durationUnit, int $qty): Carbon
    {
        $end = Carbon::instance($start)->copy();

        return match ($durationUnit) {
            'hourly' => $end->addHours($qty),
            'half_day' => $end->addHours($qty * 12),
            'weekly' => $end->addWeeks($qty),
            'monthly' => $end->addMonths($qty),
            'yearly' => $end->addYears($qty),
            default => $end->addDays($qty),
        };
    }
}
