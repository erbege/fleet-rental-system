<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DriverPayout;
use App\Models\DriverTripAdvance;
use App\Models\DriverTripExpense;
use App\Models\FinancialTransaction;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleIncident;
use App\Services\AuditLogger;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ReportController extends Controller
{
    public function executive(Request $request): JsonResponse
    {
        $filters = $this->validateGlobalFilters($request);

        return response()->json($this->buildExecutivePayload($filters));
    }

    public function fleetUtilization(Request $request): JsonResponse
    {
        $filters = $this->validateGlobalFilters($request);

        return response()->json($this->buildFleetUtilizationPayload($filters));
    }

    public function receivablesEscrow(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'as_of_date' => ['nullable', 'date'],
            'garage_id' => ['nullable', 'exists:garages,id'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
        ]);

        return response()->json($this->buildReceivablesEscrowPayload($validated));
    }

    public function operationsRisk(Request $request): JsonResponse
    {
        $filters = $this->validateGlobalFilters($request);

        return response()->json($this->buildOperationsRiskPayload($filters));
    }

    public function export(Request $request): StreamedResponse
    {
        $validated = $request->validate([
            'section' => ['required', Rule::in(['executive', 'utilization', 'ar_aging', 'operations'])],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'as_of_date' => ['nullable', 'date'],
            'garage_id' => ['nullable', 'exists:garages,id'],
            'service_package' => ['nullable', 'string', 'max:30'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
        ]);

        $section = $validated['section'];
        $filters = $this->resolveFilterWindow($validated);
        $filename = "laporan-{$section}-" . now()->format('Ymd-His') . '.csv';

        AuditLogger::log(
            action: 'REPORT_EXPORTED',
            reason: "Exported {$section} analytics CSV report",
            userId: $request->user()->id,
            after: array_filter([
                'section' => $section,
                'start_date' => $filters['start']->toDateString(),
                'end_date' => $filters['end']->toDateString(),
                'garage_id' => $filters['garage_id'],
            ]),
            request: $request,
        );

        return response()->streamDownload(function () use ($section, $filters, $validated) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");

            if ($section === 'executive') {
                $payload = $this->buildExecutivePayload($filters);
                $kpis = $payload['kpis'];

                fputcsv($out, ['LAPORAN RINGKASAN EKSEKUTIF & CASHFLOW']);
                fputcsv($out, ['Periode', $payload['period']['start_date'] . ' s/d ' . $payload['period']['end_date']]);
                fputcsv($out, []);
                fputcsv($out, ['Metrik', 'Nilai']);
                fputcsv($out, ['Pendapatan Terealisasi (Rp)', $kpis['realized_income']]);
                fputcsv($out, ['Total Pengeluaran (Rp)', $kpis['realized_expense']]);
                fputcsv($out, ['Laba Bersih (Rp)', $kpis['net_profit']]);
                fputcsv($out, ['Margin Laba (%)', $kpis['profit_margin_pct']]);
                fputcsv($out, ['Piutang Terbuka (Rp)', $kpis['outstanding_receivables']]);
                fputcsv($out, ['Estimasi Postpaid Berjalan (Rp)', $kpis['postpaid_draft_pipeline']]);
                fputcsv($out, ['Saldo Escrow Deposit (Rp)', $kpis['escrow_held_balance']]);
                fputcsv($out, ['MRR Kontrak Tahunan Aktif (Rp)', $kpis['active_annual_mrr']]);
                fputcsv($out, []);
                fputcsv($out, ['TREN CASHFLOW', 'Pemasukan (Rp)', 'Pengeluaran (Rp)', 'Net Profit (Rp)']);
                foreach ($payload['cashflow_trend'] as $row) {
                    fputcsv($out, [self::csvCell($row['label']), $row['income'], $row['expense'], $row['net_profit']]);
                }
            } elseif ($section === 'utilization') {
                $payload = $this->buildFleetUtilizationPayload($filters);
                fputcsv($out, ['LAPORAN UTILISASI & ROI ARMADA']);
                fputcsv($out, ['Periode', $payload['period']['start_date'] . ' s/d ' . $payload['period']['end_date']]);
                fputcsv($out, []);
                fputcsv($out, [
                    'Plat Nomor', 'Unit', 'Hari Sewa', 'Hari Garasi/Servis', 'Hari Idle',
                    'Utilisasi (%)', 'Pendapatan (Rp)', 'Biaya Servis/Ops (Rp)', 'Net ROI (Rp)',
                    'RevPAV (Rp/hari)', 'Rasio Biaya (%)', 'Status Kesehatan',
                ]);
                foreach ($payload['vehicles'] as $v) {
                    fputcsv($out, [
                        self::csvCell($v['plate_number']),
                        self::csvCell(trim($v['brand'] . ' ' . $v['model'])),
                        $v['rented_days'],
                        $v['maintenance_days'],
                        $v['idle_days'],
                        $v['utilization_pct'],
                        $v['revenue'],
                        $v['total_expense'],
                        $v['net_roi'],
                        $v['revpav'],
                        $v['cost_to_income_pct'],
                        strtoupper($v['health_status']),
                    ]);
                }
            } elseif ($section === 'ar_aging') {
                $payload = $this->buildReceivablesEscrowPayload($validated);
                fputcsv($out, ['LAPORAN PIUTANG (AR AGING) & JADWAL TERMIN TAHUNAN']);
                fputcsv($out, ['Per Tanggal', $payload['as_of_date']]);
                fputcsv($out, []);
                fputcsv($out, ['No. Invoice', 'Kode Kontrak', 'Penyewa', 'Skema', 'Jatuh Tempo', 'Telat (Hari)', 'Total (Rp)', 'Dibayar (Rp)', 'Sisa Piutang (Rp)', 'Status']);
                foreach ($payload['overdue_invoices'] as $inv) {
                    fputcsv($out, [
                        self::csvCell($inv['invoice_number']),
                        self::csvCell($inv['rental_code']),
                        self::csvCell($inv['customer_name']),
                        strtoupper($inv['billing_cycle']),
                        $inv['due_date'],
                        $inv['days_overdue'],
                        $inv['total_amount'],
                        $inv['paid_amount'],
                        $inv['remaining_due'],
                        strtoupper($inv['status']),
                    ]);
                }
            } else {
                $payload = $this->buildOperationsRiskPayload($filters);
                fputcsv($out, ['LAPORAN OPERASIONAL, SDM & RISIKO TELEMETRI']);
                fputcsv($out, ['Periode', $payload['period']['start_date'] . ' s/d ' . $payload['period']['end_date']]);
                fputcsv($out, []);
                fputcsv($out, ['Plat Nomor', 'Unit', 'Total Alert', 'Belum Resolved', 'Insiden', 'Return Terlambat']);
                foreach ($payload['top_risk_units'] as $u) {
                    fputcsv($out, [
                        self::csvCell($u['plate_number']),
                        self::csvCell($u['vehicle_name']),
                        $u['alert_count'],
                        $u['unresolved_alerts'],
                        $u['incident_count'],
                        $u['late_return_count'],
                    ]);
                }
            }

            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    /**
     * @return array{start: Carbon, end: Carbon, garage_id: int|null, service_package: string|null, billing_cycle: string|null}
     */
    private function validateGlobalFilters(Request $request): array
    {
        $validated = $request->validate([
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'garage_id' => ['nullable', 'exists:garages,id'],
            'service_package' => ['nullable', 'string', 'max:30'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
        ]);

        return $this->resolveFilterWindow($validated);
    }

    /**
     * @param array<string, mixed> $validated
     * @return array{start: Carbon, end: Carbon, garage_id: int|null, service_package: string|null, billing_cycle: string|null}
     */
    private function resolveFilterWindow(array $validated): array
    {
        $start = ! empty($validated['start_date'])
            ? Carbon::parse($validated['start_date'])->startOfDay()
            : now()->subDays(29)->startOfDay();
        $end = ! empty($validated['end_date'])
            ? Carbon::parse($validated['end_date'])->endOfDay()
            : now()->endOfDay();

        if ($end->lessThan($start)) {
            $end = $start->copy()->endOfDay();
        }

        return [
            'start' => $start,
            'end' => $end,
            'garage_id' => ! empty($validated['garage_id']) ? (int) $validated['garage_id'] : null,
            'service_package' => ! empty($validated['service_package']) ? (string) $validated['service_package'] : null,
            'billing_cycle' => ! empty($validated['billing_cycle']) ? (string) $validated['billing_cycle'] : null,
        ];
    }

    private function buildExecutivePayload(array $filters): array
    {
        $start = $filters['start'];
        $end = $filters['end'];
        $hasRentalScopedFilter = $filters['garage_id'] !== null
            || $filters['service_package'] !== null
            || $filters['billing_cycle'] !== null;

        $rentalsQuery = Rental::query()
            ->where('created_at', '>=', $start)
            ->where('created_at', '<=', $end)
            ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
            ->when($filters['service_package'], fn ($q, $pkg) => $q->where('service_package', $pkg))
            ->when($filters['billing_cycle'], fn ($q, $bc) => $q->where('billing_cycle', $bc));

        $scopedRentalIds = (clone $rentalsQuery)->pluck('id');
        $matchingAllPeriodRentalIds = $hasRentalScopedFilter
            ? Rental::query()
                ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
                ->when($filters['service_package'], fn ($q, $pkg) => $q->where('service_package', $pkg))
                ->when($filters['billing_cycle'], fn ($q, $bc) => $q->where('billing_cycle', $bc))
                ->pluck('id')
            : null;

        $txRows = FinancialTransaction::query()
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->where('approval_status', 'approved')
            ->where('payment_status', 'paid')
            ->whereBetween('transaction_date', [$start, $end])
            ->when($matchingAllPeriodRentalIds !== null, fn ($q) => $q->whereIn('rental_id', $matchingAllPeriodRentalIds))
            ->get(['type', 'amount', 'transaction_date', 'category']);

        $realizedIncome = round((float) $txRows->where('type', 'income')->sum('amount'), 2);
        $realizedExpense = round((float) $txRows->where('type', 'expense')->sum('amount'), 2);
        $netProfit = round($realizedIncome - $realizedExpense, 2);
        $profitMarginPct = $realizedIncome > 0 ? round(($netProfit / $realizedIncome) * 100, 1) : 0.0;

        $openInvoices = RentalInvoice::query()
            ->whereIn('status', ['issued', 'partial', 'overdue'])
            ->when($matchingAllPeriodRentalIds !== null, fn ($q) => $q->whereIn('rental_id', $matchingAllPeriodRentalIds))
            ->get(['id', 'total_amount', 'paid_amount', 'due_date', 'status']);

        $outstandingReceivables = round((float) $openInvoices->sum(
            fn ($inv) => max(0.0, (float) $inv->total_amount - (float) $inv->paid_amount)
        ), 2);

        $postpaidDraftPipeline = round((float) RentalInvoice::query()
            ->where('invoice_type', 'postpaid_final')
            ->where('status', 'draft')
            ->when($matchingAllPeriodRentalIds !== null, fn ($q) => $q->whereIn('rental_id', $matchingAllPeriodRentalIds))
            ->sum('total_amount'), 2);

        $escrowHeldBalance = round((float) Rental::query()
            ->whereIn('deposit_status', ['held', 'partial_refund'])
            ->where('deposit_amount', '>', 0)
            ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
            ->get(['deposit_amount', 'deposit_applied_amount', 'deposit_refunded_amount', 'deposit_forfeited_amount'])
            ->sum(fn ($r) => max(0.0, (float) $r->deposit_amount - (float) ($r->deposit_applied_amount ?? 0) - (float) ($r->deposit_refunded_amount ?? 0) - (float) ($r->deposit_forfeited_amount ?? 0))), 2);

        $activeAnnualMrr = round((float) Rental::query()
            ->whereIn('status', ['active', 'overdue'])
            ->where('auto_monthly_billing', true)
            ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
            ->sum('monthly_recurring_amount'), 2);

        // Cashflow trend series
        $useMonthlyBucket = $start->diffInDays($end) > 62;
        $buckets = [];
        foreach ($txRows as $tx) {
            $dt = Carbon::parse($tx->transaction_date);
            $key = $useMonthlyBucket ? $dt->format('Y-m') : $dt->format('Y-m-d');
            if (! isset($buckets[$key])) {
                $buckets[$key] = [
                    'period' => $key,
                    'label' => $useMonthlyBucket ? $dt->translatedFormat('M Y') : $dt->format('d/m'),
                    'income' => 0.0,
                    'expense' => 0.0,
                    'net_profit' => 0.0,
                ];
            }
            if ($tx->type === 'income') {
                $buckets[$key]['income'] = round($buckets[$key]['income'] + (float) $tx->amount, 2);
            } else {
                $buckets[$key]['expense'] = round($buckets[$key]['expense'] + (float) $tx->amount, 2);
            }
            $buckets[$key]['net_profit'] = round($buckets[$key]['income'] - $buckets[$key]['expense'], 2);
        }
        ksort($buckets);

        // Package & Billing Cycle Breakdown from rentals in period
        $rentalsWithInvoices = (clone $rentalsQuery)->with('invoices')->get();

        $byPackage = $rentalsWithInvoices->groupBy(fn ($r) => $r->service_package ?? 'standard')
            ->map(function ($group, $pkg) {
                $collected = $group->sum(fn ($r) => $r->invoices->where('status', '!=', 'void')->sum('paid_amount'));

                return [
                    'service_package' => $pkg,
                    'contract_count' => $group->count(),
                    'contract_value' => round((float) $group->sum('total_amount'), 2),
                    'collected_amount' => round((float) $collected, 2),
                ];
            })
            ->sortByDesc('contract_value')
            ->values();

        $byBillingCycle = $rentalsWithInvoices->groupBy(fn ($r) => $r->billing_cycle ?? 'prepaid')
            ->map(function ($group, $cycle) {
                $billed = (float) $group->sum(fn ($r) => $r->invoices->where('status', '!=', 'void')->sum('total_amount'));
                $paid = (float) $group->sum(fn ($r) => $r->invoices->where('status', '!=', 'void')->sum('paid_amount'));

                return [
                    'billing_cycle' => $cycle,
                    'contract_count' => $group->count(),
                    'contract_value' => round((float) $group->sum('total_amount'), 2),
                    'total_billed' => round($billed, 2),
                    'total_paid' => round($paid, 2),
                    'outstanding' => max(0.0, round($billed - $paid, 2)),
                ];
            })
            ->values();

        // Actionable Insights
        $insights = [];
        $overdueInvoices = $openInvoices->filter(fn ($inv) => $inv->due_date && Carbon::parse($inv->due_date)->isPast());
        if ($overdueInvoices->isNotEmpty()) {
            $overdueSum = $overdueInvoices->sum(fn ($inv) => max(0.0, (float) $inv->total_amount - (float) $inv->paid_amount));
            $insights[] = [
                'severity' => 'critical',
                'title' => "{$overdueInvoices->count()} Invoice Melewati Jatuh Tempo",
                'description' => 'Total piutang overdue sebesar Rp ' . number_format($overdueSum, 0, ',', '.') . ' memerlukan tindak lanjut penagihan.',
                'action_path' => '/rentals',
                'action_label' => 'Tinjau Tagihan',
            ];
        }

        $awaitingDeposits = Rental::where('status', 'completed')
            ->where('deposit_amount', '>', 0)
            ->whereIn('deposit_status', ['held', 'partial_refund'])
            ->count();
        if ($awaitingDeposits > 0) {
            $insights[] = [
                'severity' => 'warning',
                'title' => "{$awaitingDeposits} Deposit Kontrak Selesai Menunggu Rekonsiliasi",
                'description' => 'Unit sudah kembali namun saldo escrow deposit belum direfund/dipotong.',
                'action_path' => '/finance',
                'action_label' => 'Buka Rekonsiliasi',
            ];
        }

        if ($activeAnnualMrr > 0) {
            $upcoming7d = Rental::whereIn('status', ['active', 'overdue'])
                ->where('auto_monthly_billing', true)
                ->whereNotNull('next_billing_at')
                ->where('next_billing_at', '<=', now()->addDays(7))
                ->count();
            $insights[] = [
                'severity' => 'info',
                'title' => 'MRR Kontrak Tahunan Aktif: Rp ' . number_format($activeAnnualMrr, 0, ',', '.') . '/bln',
                'description' => $upcoming7d > 0
                    ? "{$upcoming7d} kontrak dijadwalkan menerbitkan termin bulanan otomatis dalam 7 hari ke depan."
                    : 'Seluruh jadwal termin bulanan aktif berjalan sesuai anchor date.',
                'action_path' => '/rentals',
                'action_label' => 'Lihat Kontrak Tahunan',
            ];
        }

        return [
            'period' => [
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
            ],
            'kpis' => [
                'realized_income' => $realizedIncome,
                'realized_expense' => $realizedExpense,
                'net_profit' => $netProfit,
                'profit_margin_pct' => $profitMarginPct,
                'outstanding_receivables' => $outstandingReceivables,
                'postpaid_draft_pipeline' => $postpaidDraftPipeline,
                'escrow_held_balance' => $escrowHeldBalance,
                'active_annual_mrr' => $activeAnnualMrr,
                'scoped_rental_count' => $scopedRentalIds->count(),
            ],
            'cashflow_trend' => array_values($buckets),
            'revenue_by_package' => $byPackage,
            'revenue_by_billing_cycle' => $byBillingCycle,
            'insights' => $insights,
        ];
    }

    private function buildFleetUtilizationPayload(array $filters): array
    {
        $start = $filters['start'];
        $end = $filters['end'];
        $totalDays = max(1, (int) $start->copy()->startOfDay()->diffInDays($end->copy()->startOfDay()) + 1);

        $vehicles = Vehicle::orderBy('plate_number')->get(['id', 'plate_number', 'brand', 'model', 'status', 'daily_rate']);

        $rentals = Rental::query()
            ->whereIn('status', ['active', 'overdue', 'completed'])
            ->where('start_date', '<=', $end)
            ->where(fn ($q) => $q->whereNull('actual_return_date')->where('end_date', '>=', $start)->orWhere('actual_return_date', '>=', $start))
            ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
            ->get(['id', 'vehicle_id', 'start_date', 'end_date', 'actual_return_date']);

        $workOrders = MaintenanceWorkOrder::query()
            ->where('status', '!=', 'cancelled')
            ->where('created_at', '<=', $end)
            ->where(fn ($q) => $q->whereNull('completed_at')->orWhere('completed_at', '>=', $start))
            ->get(['vehicle_id', 'started_at', 'created_at', 'completed_at', 'actual_cost', 'estimated_cost']);

        $txByVehicle = FinancialTransaction::query()
            ->whereNotNull('vehicle_id')
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->where('approval_status', 'approved')
            ->where('payment_status', 'paid')
            ->whereBetween('transaction_date', [$start, $end])
            ->get(['vehicle_id', 'type', 'category', 'amount'])
            ->groupBy('vehicle_id');

        $incidentsByVehicle = VehicleIncident::query()
            ->whereBetween('created_at', [$start, $end])
            ->get(['vehicle_id'])
            ->groupBy('vehicle_id');

        $rows = [];
        $sumUtilization = 0.0;
        $sumRevpav = 0.0;

        foreach ($vehicles as $v) {
            $rentedHours = 0.0;
            foreach ($rentals->where('vehicle_id', $v->id) as $r) {
                $rStart = Carbon::instance($r->start_date);
                $rEnd = Carbon::instance($r->actual_return_date ?? $r->end_date ?? now());
                $overlapStart = $rStart->greaterThan($start) ? $rStart : $start;
                $overlapEnd = $rEnd->lessThan($end) ? $rEnd : $end;
                if ($overlapEnd->greaterThan($overlapStart)) {
                    $rentedHours += $overlapStart->diffInMinutes($overlapEnd) / 60.0;
                }
            }
            $rentedDays = min((float) $totalDays, round($rentedHours / 24.0, 2));

            $maintHours = 0.0;
            $vWos = $workOrders->where('vehicle_id', $v->id);
            foreach ($vWos as $wo) {
                $wStart = Carbon::parse($wo->started_at ?? $wo->created_at);
                $wEnd = $wo->completed_at ? Carbon::parse($wo->completed_at) : now();
                $overlapStart = $wStart->greaterThan($start) ? $wStart : $start;
                $overlapEnd = $wEnd->lessThan($end) ? $wEnd : $end;
                if ($overlapEnd->greaterThan($overlapStart)) {
                    $maintHours += $overlapStart->diffInMinutes($overlapEnd) / 60.0;
                }
            }
            $maintDays = min(max(0.0, $totalDays - $rentedDays), round($maintHours / 24.0, 2));
            $idleDays = max(0.0, round($totalDays - $rentedDays - $maintDays, 2));
            $utilPct = round(($rentedDays / $totalDays) * 100, 1);

            $vTxs = $txByVehicle->get($v->id, collect());
            $revenue = round((float) $vTxs->where('type', 'income')->sum('amount'), 2);
            $totalExpense = round((float) $vTxs->where('type', 'expense')->sum('amount'), 2);
            $maintCost = round((float) $vTxs->where('type', 'expense')->where('category', 'maintenance')->sum('amount'), 2);
            $netRoi = round($revenue - $totalExpense, 2);
            $revpav = round($revenue / $totalDays, 2);
            $costRatio = $revenue > 0 ? round(($totalExpense / $revenue) * 100, 1) : ($totalExpense > 0 ? 100.0 : 0.0);
            $incCount = $incidentsByVehicle->get($v->id, collect())->count();

            $healthStatus = ($costRatio > 40 || $incCount >= 2)
                ? 'high_cost'
                : (($utilPct >= 50 && $costRatio <= 30) ? 'optimal' : ($utilPct < 25 ? 'underutilized' : 'normal'));

            $sumUtilization += $utilPct;
            $sumRevpav += $revpav;

            $rows[] = [
                'vehicle_id' => $v->id,
                'plate_number' => $v->plate_number,
                'brand' => $v->brand,
                'model' => $v->model,
                'status' => $v->status,
                'rented_days' => $rentedDays,
                'maintenance_days' => $maintDays,
                'idle_days' => $idleDays,
                'utilization_pct' => $utilPct,
                'revenue' => $revenue,
                'maintenance_cost' => $maintCost,
                'total_expense' => $totalExpense,
                'net_roi' => $netRoi,
                'revpav' => $revpav,
                'cost_to_income_pct' => $costRatio,
                'work_order_count' => $vWos->count(),
                'incident_count' => $incCount,
                'health_status' => $healthStatus,
            ];
        }

        usort($rows, fn ($a, $b) => $b['net_roi'] <=> $a['net_roi']);
        $unitCount = max(1, count($rows));

        return [
            'period' => [
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
                'calendar_days' => $totalDays,
            ],
            'summary' => [
                'vehicle_count' => count($rows),
                'avg_utilization_pct' => round($sumUtilization / $unitCount, 1),
                'avg_revpav' => round($sumRevpav / $unitCount, 2),
                'high_cost_units' => count(array_filter($rows, fn ($r) => $r['health_status'] === 'high_cost')),
            ],
            'vehicles' => $rows,
        ];
    }

    private function buildReceivablesEscrowPayload(array $validated): array
    {
        $asOf = ! empty($validated['as_of_date'])
            ? Carbon::parse($validated['as_of_date'])->endOfDay()
            : now();
        $garageId = ! empty($validated['garage_id']) ? (int) $validated['garage_id'] : null;
        $billingCycle = ! empty($validated['billing_cycle']) ? (string) $validated['billing_cycle'] : null;

        $invoices = RentalInvoice::query()
            ->with(['rental:id,rental_code,customer_name,billing_cycle,pickup_garage_id,return_garage_id,status'])
            ->whereIn('status', ['issued', 'partial', 'overdue'])
            ->whereHas('rental', function ($q) use ($garageId, $billingCycle) {
                $q->when($garageId, fn ($g) => $g->where(fn ($inner) => $inner->where('pickup_garage_id', $garageId)->orWhere('return_garage_id', $garageId)))
                    ->when($billingCycle, fn ($bc) => $bc->where('billing_cycle', $billingCycle));
            })
            ->get();

        $buckets = [
            'not_due' => ['count' => 0, 'amount' => 0.0],
            'days_1_7' => ['count' => 0, 'amount' => 0.0],
            'days_8_30' => ['count' => 0, 'amount' => 0.0],
            'over_30' => ['count' => 0, 'amount' => 0.0],
        ];
        $overdueList = [];

        foreach ($invoices as $inv) {
            $remaining = max(0.0, round((float) $inv->total_amount - (float) ($inv->paid_amount ?? 0), 2));
            if ($remaining <= 0.009) {
                continue;
            }
            $due = $inv->due_date ? Carbon::parse($inv->due_date) : null;
            $daysOverdue = ($due && $due->lessThan($asOf))
                ? (int) max(1, $due->copy()->startOfDay()->diffInDays($asOf->copy()->startOfDay()))
                : 0;

            $bucketKey = match (true) {
                $daysOverdue <= 0 => 'not_due',
                $daysOverdue <= 7 => 'days_1_7',
                $daysOverdue <= 30 => 'days_8_30',
                default => 'over_30',
            };
            $buckets[$bucketKey]['count']++;
            $buckets[$bucketKey]['amount'] = round($buckets[$bucketKey]['amount'] + $remaining, 2);

            $overdueList[] = [
                'invoice_id' => $inv->id,
                'invoice_number' => $inv->invoice_number,
                'invoice_type' => $inv->invoice_type ?? 'standard',
                'period_sequence' => $inv->period_sequence,
                'rental_id' => $inv->rental_id,
                'rental_code' => $inv->rental?->rental_code ?? '-',
                'customer_name' => $inv->rental?->customer_name ?? '-',
                'billing_cycle' => $inv->rental?->billing_cycle ?? 'prepaid',
                'due_date' => $due?->toIso8601String() ?? '-',
                'days_overdue' => $daysOverdue,
                'total_amount' => (float) $inv->total_amount,
                'paid_amount' => (float) $inv->paid_amount,
                'remaining_due' => $remaining,
                'status' => $inv->status,
            ];
        }

        usort($overdueList, fn ($a, $b) => $b['days_overdue'] <=> $a['days_overdue']);

        // Postpaid stats
        $postpaidCompletedInvoices = RentalInvoice::query()
            ->where('status', '!=', 'void')
            ->whereHas('rental', fn ($q) => $q->where('billing_cycle', 'postpaid')->where('status', 'completed'))
            ->get(['total_amount', 'paid_amount']);
        $postpaidBilled = (float) $postpaidCompletedInvoices->sum('total_amount');
        $postpaidPaid = (float) $postpaidCompletedInvoices->sum('paid_amount');
        $postpaidCollectionRate = $postpaidBilled > 0 ? round(($postpaidPaid / $postpaidBilled) * 100, 1) : 100.0;

        $postpaidDraft = RentalInvoice::query()
            ->where('invoice_type', 'postpaid_final')
            ->where('status', 'draft');
        $postpaidDraftAmount = round((float) (clone $postpaidDraft)->sum('total_amount'), 2);
        $postpaidDraftCount = (clone $postpaidDraft)->count();

        // Upcoming recurring schedule
        $recurringUpcoming = Rental::query()
            ->with('vehicle:id,plate_number,brand,model')
            ->whereIn('status', ['active', 'overdue'])
            ->where('auto_monthly_billing', true)
            ->whereNotNull('next_billing_at')
            ->orderBy('next_billing_at')
            ->limit(25)
            ->get()
            ->map(fn ($r) => [
                'rental_id' => $r->id,
                'rental_code' => $r->rental_code,
                'customer_name' => $r->customer_name,
                'plate_number' => $r->vehicle?->plate_number ?? '-',
                'issued_periods' => (int) ($r->billing_issued_periods ?? 0),
                'total_periods' => (int) ($r->billing_total_periods ?? 12),
                'monthly_recurring_amount' => (float) ($r->monthly_recurring_amount ?? 0),
                'monthly_billing_timing' => $r->monthly_billing_timing ?? 'advance',
                'next_billing_at' => $r->next_billing_at?->toIso8601String(),
            ]);

        // Escrow summary
        $depositRentals = Rental::query()
            ->where('deposit_amount', '>', 0)
            ->get(['status', 'deposit_amount', 'deposit_status', 'deposit_applied_amount', 'deposit_refunded_amount', 'deposit_forfeited_amount', 'actual_return_date', 'deposit_reconciled_at']);

        $heldAmt = 0.0;
        $awaitingCount = 0;
        $reconcileHours = [];
        foreach ($depositRentals as $dr) {
            $rem = max(0.0, (float) $dr->deposit_amount - (float) ($dr->deposit_applied_amount ?? 0) - (float) ($dr->deposit_refunded_amount ?? 0) - (float) ($dr->deposit_forfeited_amount ?? 0));
            $heldAmt += $rem;
            if ($dr->status === 'completed' && $rem > 0.009) {
                $awaitingCount++;
            }
            if ($dr->actual_return_date && $dr->deposit_reconciled_at) {
                $reconcileHours[] = max(0.0, Carbon::parse($dr->actual_return_date)->diffInMinutes($dr->deposit_reconciled_at) / 60.0);
            }
        }

        return [
            'as_of_date' => $asOf->toDateString(),
            'ar_aging' => $buckets,
            'postpaid_collection_rate_pct' => $postpaidCollectionRate,
            'postpaid_draft_count' => $postpaidDraftCount,
            'postpaid_draft_amount' => $postpaidDraftAmount,
            'overdue_invoices' => $overdueList,
            'recurring_schedule_upcoming' => $recurringUpcoming,
            'escrow_summary' => [
                'held_amount' => round($heldAmt, 2),
                'awaiting_reconciliation_count' => $awaitingCount,
                'total_applied' => round((float) $depositRentals->sum('deposit_applied_amount'), 2),
                'total_refunded' => round((float) $depositRentals->sum('deposit_refunded_amount'), 2),
                'total_forfeited' => round((float) $depositRentals->sum('deposit_forfeited_amount'), 2),
                'avg_reconcile_hours' => count($reconcileHours) > 0 ? round(array_sum($reconcileHours) / count($reconcileHours), 1) : 0.0,
            ],
        ];
    }

    private function buildOperationsRiskPayload(array $filters): array
    {
        $start = $filters['start'];
        $end = $filters['end'];

        $advances = DriverTripAdvance::query()
            ->whereBetween('created_at', [$start, $end])
            ->get();
        $totalAllocated = round((float) $advances->sum(fn ($a) => (float) $a->cash_advance_amount + (float) $a->etoll_allocated_amount + (float) $a->fuel_allocated_amount), 2);
        $totalSpent = round((float) $advances->sum(fn ($a) => (float) $a->total_cash_spent + (float) $a->total_etoll_spent + (float) $a->total_fuel_spent), 2);
        $unsettledAdvances = $advances->whereIn('status', ['issued', 'in_progress'])->count();

        $expensesByCat = DriverTripExpense::query()
            ->whereBetween('incurred_at', [$start, $end])
            ->get(['category', 'amount'])
            ->groupBy('category')
            ->map(fn ($g, $cat) => ['category' => $cat, 'amount' => round((float) $g->sum('amount'), 2), 'count' => $g->count()])
            ->values();

        $payouts = DriverPayout::query()
            ->whereBetween('created_at', [$start, $end])
            ->get(['status', 'net_payout']);

        $alerts = VehicleAlert::query()
            ->whereBetween('created_at', [$start, $end])
            ->get(['vehicle_id', 'type', 'resolved_at']);

        $alertsByType = $alerts->groupBy('type')
            ->map(fn ($g, $type) => [
                'type' => $type,
                'total' => $g->count(),
                'unresolved' => $g->whereNull('resolved_at')->count(),
            ])
            ->values();

        $periodRentals = Rental::query()
            ->whereBetween('created_at', [$start, $end])
            ->when($filters['garage_id'], fn ($q, $gid) => $q->where(fn ($g) => $g->where('pickup_garage_id', $gid)->orWhere('return_garage_id', $gid)))
            ->get(['id', 'vehicle_id', 'status', 'end_date', 'actual_return_date']);

        $totalRentals = $periodRentals->count();
        $completedRentals = $periodRentals->where('status', 'completed');
        $cancelledCount = $periodRentals->where('status', 'cancelled')->count();
        $lateReturns = $completedRentals->filter(fn ($r) => $r->actual_return_date && $r->end_date && Carbon::parse($r->actual_return_date)->greaterThan(Carbon::parse($r->end_date)));

        $incidents = VehicleIncident::query()
            ->whereBetween('created_at', [$start, $end])
            ->get(['vehicle_id']);

        $vehicles = Vehicle::all(['id', 'plate_number', 'brand', 'model']);
        $topRiskUnits = $vehicles->map(function ($v) use ($alerts, $incidents, $lateReturns) {
            $vAlerts = $alerts->where('vehicle_id', $v->id);
            $vInc = $incidents->where('vehicle_id', $v->id)->count();
            $vLate = $lateReturns->where('vehicle_id', $v->id)->count();
            $score = $vAlerts->count() + ($vInc * 3) + ($vLate * 2);

            return [
                'vehicle_id' => $v->id,
                'plate_number' => $v->plate_number,
                'vehicle_name' => trim($v->brand . ' ' . $v->model),
                'alert_count' => $vAlerts->count(),
                'unresolved_alerts' => $vAlerts->whereNull('resolved_at')->count(),
                'incident_count' => $vInc,
                'late_return_count' => $vLate,
                'risk_score' => $score,
            ];
        })
            ->filter(fn ($u) => $u['risk_score'] > 0)
            ->sortByDesc('risk_score')
            ->take(10)
            ->values();

        return [
            'period' => [
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
            ],
            'driver_settlement' => [
                'total_allocated' => $totalAllocated,
                'total_spent' => $totalSpent,
                'cash_returned' => round((float) $advances->sum('cash_returned_amount'), 2),
                'cash_reimbursed' => round((float) $advances->sum('cash_reimbursed_amount'), 2),
                'unsettled_advances' => $unsettledAdvances,
                'payout_paid_total' => round((float) $payouts->where('status', 'paid')->sum('net_payout'), 2),
                'payout_pending_count' => $payouts->where('status', '!=', 'paid')->count(),
                'expenses_by_category' => $expensesByCat,
            ],
            'telemetry_alerts' => $alertsByType,
            'operational_rates' => [
                'total_rentals' => $totalRentals,
                'completed_rentals' => $completedRentals->count(),
                'cancelled_rentals' => $cancelledCount,
                'cancellation_rate_pct' => $totalRentals > 0 ? round(($cancelledCount / $totalRentals) * 100, 1) : 0.0,
                'late_returns' => $lateReturns->count(),
                'late_return_rate_pct' => $completedRentals->count() > 0 ? round(($lateReturns->count() / $completedRentals->count()) * 100, 1) : 0.0,
                'incident_count' => $incidents->count(),
            ],
            'top_risk_units' => $topRiskUnits,
        ];
    }

    private static function csvCell(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }

        return $value;
    }
}
