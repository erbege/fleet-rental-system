<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\FinancialTransactionResource;
use App\Models\DriverTripAdvance;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\Vehicle;
use App\Models\VehicleInspection;
use App\Services\AuditLogger;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FinanceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $transactions = FinancialTransaction::query()
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->string('type')))
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->string('category')))
            ->when($request->filled('payment_status'), fn ($q) => $q->where('payment_status', $request->string('payment_status')))
            ->when($request->filled('vehicle_id'), fn ($q) => $q->where('vehicle_id', $request->integer('vehicle_id')))
            ->latest('transaction_date')
            ->get();

        return response()->json([
            'data' => FinancialTransactionResource::collection($transactions),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'type' => ['required', Rule::in(['income', 'expense'])],
            'category' => ['required', 'string', 'max:50'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'bank_account_info' => ['nullable', 'string', 'max:255'],
            'vehicle_id' => ['nullable', 'exists:vehicles,id'],
            'rental_id' => ['nullable', 'exists:rentals,id'],
            'payment_status' => ['nullable', Rule::in(['pending', 'partial', 'paid'])],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'transaction_date' => ['nullable', 'date'],
        ]);

        if (! empty($validated['idempotency_key'])) {
            $existing = FinancialTransaction::where('idempotency_key', $validated['idempotency_key'])->first();
            if ($existing) {
                return response()->json([
                    'data' => new FinancialTransactionResource($existing),
                    'deduplicated' => true,
                ], 200);
            }
        }

        $transaction = DB::transaction(function () use ($request, $validated) {
            return FinancialTransaction::create([
                'transaction_code' => 'TRX-' . now()->format('Ymd') . '-' . strtoupper(Str::random(5)),
                'type' => $validated['type'],
                'category' => $validated['category'],
                'amount' => $validated['amount'],
                'bank_account_info_encrypted' => $validated['bank_account_info'] ?? null,
                'vehicle_id' => $validated['vehicle_id'] ?? null,
                'rental_id' => $validated['rental_id'] ?? null,
                'payment_status' => $validated['payment_status'] ?? 'paid',
                'idempotency_key' => $validated['idempotency_key'] ?? null,
                'approval_status' => 'approved',
                'notes' => $validated['notes'] ?? null,
                'transaction_date' => $validated['transaction_date'] ?? now(),
                'created_by' => $request->user()->id,
            ]);
        });

        return response()->json([
            'data' => new FinancialTransactionResource($transaction),
        ], 201);
    }

    public function requestAdjustment(Request $request, FinancialTransaction $transaction): JsonResponse
    {
        $validated = $request->validate([
            'new_amount' => ['required', 'numeric', 'min:0'],
            'reason' => ['required', 'string', 'max:500'],
        ]);

        $before = ['amount' => (float) $transaction->amount, 'approval_status' => $transaction->approval_status];

        $transaction->update([
            'approval_status' => 'pending_approval',
            'notes' => trim(($transaction->notes ?? '') . " | Adjustment requested to {$validated['new_amount']}: {$validated['reason']}"),
        ]);

        AuditLogger::log(
            action: 'FINANCIAL_ADJUSTMENT_REQUESTED',
            reason: $validated['reason'],
            userId: $request->user()->id,
            vehicleId: $transaction->vehicle_id,
            before: $before,
            after: ['requested_amount' => (float) $validated['new_amount'], 'approval_status' => 'pending_approval'],
            request: $request,
        );

        return response()->json([
            'data' => new FinancialTransactionResource($transaction->fresh()),
        ]);
    }

    public function approveAdjustment(Request $request, FinancialTransaction $transaction): JsonResponse
    {
        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'min:0'],
            'reason' => ['required', 'string', 'max:500'],
        ]);

        $before = ['amount' => (float) $transaction->amount, 'approval_status' => $transaction->approval_status];

        $transaction->update([
            'amount' => $validated['amount'],
            'approval_status' => 'approved',
            'approved_by' => $request->user()->id,
        ]);

        AuditLogger::log(
            action: 'FINANCIAL_ADJUSTMENT_APPROVED',
            reason: $validated['reason'],
            userId: $request->user()->id,
            vehicleId: $transaction->vehicle_id,
            before: $before,
            after: ['amount' => (float) $transaction->amount, 'approval_status' => 'approved'],
            request: $request,
        );

        return response()->json([
            'data' => new FinancialTransactionResource($transaction->fresh()),
        ]);
    }

    public function verifyPendingExpense(Request $request, FinancialTransaction $transaction): JsonResponse
    {
        $validated = $request->validate([
            'bank_account_info' => ['nullable', 'string', 'max:255'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        if ($transaction->approval_status !== 'pending_approval') {
            return response()->json(['message' => 'Transaction is not awaiting verification.'], 422);
        }

        $before = [
            'approval_status' => $transaction->approval_status,
            'payment_status' => $transaction->payment_status,
        ];

        $transaction->update([
            'approval_status' => 'approved',
            'payment_status' => 'paid',
            'approved_by' => $request->user()->id,
            'bank_account_info_encrypted' => $validated['bank_account_info'] ?? $transaction->bank_account_info_encrypted,
        ]);

        AuditLogger::log(
            action: 'FINANCE_EXPENSE_VERIFIED',
            reason: $validated['reason'] ?? "Verified pending maintenance expense {$transaction->transaction_code}",
            userId: $request->user()->id,
            vehicleId: $transaction->vehicle_id,
            before: $before,
            after: ['approval_status' => 'approved', 'payment_status' => 'paid'],
            request: $request,
        );

        return response()->json([
            'data' => new FinancialTransactionResource($transaction->fresh()),
        ]);
    }

    public function voidTransaction(Request $request, FinancialTransaction $transaction): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $transaction, $validated) {
            $locked = FinancialTransaction::whereKey($transaction->id)->lockForUpdate()->firstOrFail();

            if ($locked->voided_at !== null || $locked->approval_status === 'rejected') {
                return response()->json([
                    'message' => "Transaksi {$locked->transaction_code} sudah dibatalkan (void).",
                ], 422);
            }

            $before = [
                'approval_status' => $locked->approval_status,
                'payment_status' => $locked->payment_status,
                'amount' => (float) $locked->amount,
            ];

            $locked->update([
                'approval_status' => 'rejected',
                'voided_at' => now(),
                'voided_by' => $request->user()->id,
                'void_reason' => $validated['reason'],
                'notes' => trim(($locked->notes ? $locked->notes . ' | ' : '') . "VOID: {$validated['reason']}"),
            ]);

            $fresh = $locked->fresh();

            AuditLogger::log(
                action: 'FINANCIAL_TRANSACTION_VOIDED',
                reason: $validated['reason'],
                userId: $request->user()->id,
                vehicleId: $fresh->vehicle_id,
                before: $before,
                after: ['approval_status' => 'rejected', 'voided_at' => $fresh->voided_at?->toIso8601String()],
                request: $request,
            );

            return response()->json([
                'data' => new FinancialTransactionResource($fresh),
            ]);
        });
    }

    public function profitLossReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
        ]);

        return response()->json(self::buildProfitLossPayload(
            $validated['start_date'] ?? null,
            $validated['end_date'] ?? null,
        ));
    }

    public function exportReport(Request $request): StreamedResponse
    {
        $validated = $request->validate([
            'scope' => ['nullable', Rule::in(['transactions', 'profit_loss'])],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'type' => ['nullable', Rule::in(['income', 'expense'])],
            'category' => ['nullable', 'string', 'max:50'],
            'approval_status' => ['nullable', Rule::in(['approved', 'pending_approval', 'rejected'])],
        ]);

        $scope = $validated['scope'] ?? 'transactions';
        $startDate = $validated['start_date'] ?? null;
        $endDate = $validated['end_date'] ?? null;
        $filename = 'laporan-' . ($scope === 'profit_loss' ? 'laba-rugi' : 'jurnal-transaksi')
            . '-' . now()->format('Ymd-His') . '.csv';

        AuditLogger::log(
            action: 'FINANCE_REPORT_EXPORTED',
            reason: "Exported {$scope} CSV report",
            userId: $request->user()->id,
            after: array_filter([
                'scope' => $scope,
                'start_date' => $startDate,
                'end_date' => $endDate,
                'type' => $validated['type'] ?? null,
                'category' => $validated['category'] ?? null,
            ]),
            request: $request,
        );

        return response()->streamDownload(function () use ($scope, $startDate, $endDate, $validated) {
            $out = fopen('php://output', 'w');
            // UTF-8 BOM so Microsoft Excel renders UTF-8 symbols properly
            fwrite($out, "\xEF\xBB\xBF");

            if ($scope === 'profit_loss') {
                $report = self::buildProfitLossPayload($startDate, $endDate);
                $summary = $report['summary'];

                fputcsv($out, ['LAPORAN LABA / RUGI ARMADA']);
                fputcsv($out, ['Periode', ($startDate ?? 'Awal') . ' s/d ' . ($endDate ?? 'Sekarang')]);
                fputcsv($out, []);
                fputcsv($out, ['Ringkasan', 'Nominal (Rp)']);
                fputcsv($out, ['Pemasukan Terealisasi (Paid)', $summary['total_income']]);
                fputcsv($out, ['Pengeluaran Terealisasi (Paid)', $summary['total_expense']]);
                fputcsv($out, ['Laba Bersih (Net Profit)', $summary['net_profit']]);
                fputcsv($out, ['Piutang Invoice / PO', $summary['pending_receivables']]);
                fputcsv($out, ['Hutang / Verifikasi Tertunda', $summary['pending_payables']]);
                fputcsv($out, []);

                fputcsv($out, ['REKAP PER KATEGORI', 'Tipe', 'Jumlah Transaksi', 'Total (Rp)']);
                foreach ($report['by_category'] as $cat) {
                    fputcsv($out, [
                        self::csvCell($cat['category']),
                        strtoupper($cat['type']),
                        $cat['tx_count'],
                        $cat['total_amount'],
                    ]);
                }

                fputcsv($out, []);
                fputcsv($out, ['PROFITABILITAS PER UNIT', 'Unit', 'Pemasukan (Rp)', 'Pengeluaran (Rp)', 'Net Profit (Rp)']);
                foreach ($report['per_vehicle'] as $v) {
                    fputcsv($out, [
                        self::csvCell($v['plate_number']),
                        self::csvCell(trim($v['brand'] . ' ' . $v['model'])),
                        $v['total_income'],
                        $v['total_expense'],
                        $v['net_profit'],
                    ]);
                }
            } else {
                $rows = FinancialTransaction::query()
                    ->with('vehicle:id,plate_number')
                    ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
                    ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
                    ->when(! empty($validated['type']), fn ($q) => $q->where('type', $validated['type']))
                    ->when(! empty($validated['category']), fn ($q) => $q->where('category', $validated['category']))
                    ->when(! empty($validated['approval_status']), fn ($q) => $q->where('approval_status', $validated['approval_status']))
                    ->latest('transaction_date')
                    ->get();

                fputcsv($out, [
                    'Kode Transaksi',
                    'Tanggal',
                    'Tipe',
                    'Kategori',
                    'Jenis Jurnal',
                    'Plat Nomor',
                    'Status Approval',
                    'Status Pembayaran',
                    'Nominal (Rp)',
                    'Catatan',
                ]);

                foreach ($rows as $trx) {
                    fputcsv($out, [
                        self::csvCell($trx->transaction_code),
                        optional($trx->transaction_date)->format('Y-m-d H:i:s'),
                        strtoupper($trx->type),
                        self::csvCell($trx->category),
                        $trx->is_escrow ? 'ESCROW (NON-P&L)' : 'REALIZED',
                        self::csvCell($trx->vehicle?->plate_number ?? 'UMUM'),
                        strtoupper($trx->approval_status),
                        strtoupper($trx->payment_status),
                        (float) $trx->amount,
                        self::csvCell($trx->notes ?? ''),
                    ]);
                }
            }

            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    private static function csvCell(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }

        return $value;
    }

    /**
     * Build aggregated Profit & Loss, category breakdown, and per-vehicle profitability payload.
     *
     * @return array<string, mixed>
     */
    public static function buildProfitLossPayload(?string $startDate = null, ?string $endDate = null): array
    {
        $totals = FinancialTransaction::query()
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
            ->selectRaw("
                COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0) AS total_income,
                COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0) AS total_expense,
                COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status IN ('pending', 'partial') THEN amount ELSE 0 END), 0) AS pending_receivables,
                COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status != 'rejected' AND payment_status IN ('pending', 'partial') THEN amount ELSE 0 END), 0) AS pending_payables
            ")
            ->first();

        $income = (float) ($totals->total_income ?? 0);
        $expense = (float) ($totals->total_expense ?? 0);
        $pendingReceivables = (float) ($totals->pending_receivables ?? 0);
        $pendingPayables = (float) ($totals->pending_payables ?? 0);

        $byCategory = FinancialTransaction::query()
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
            ->selectRaw('type, category, SUM(amount) as total_amount, COUNT(*) as tx_count')
            ->where('approval_status', 'approved')
            ->where('payment_status', 'paid')
            ->groupBy('type', 'category')
            ->orderByDesc('total_amount')
            ->get()
            ->map(fn ($row) => [
                'type' => $row->type,
                'category' => $row->category,
                'total_amount' => (float) $row->total_amount,
                'tx_count' => (int) $row->tx_count,
            ]);

        $perVehicle = Vehicle::query()
            ->select('id', 'plate_number', 'brand', 'model', 'status')
            ->withSum(['financialTransactions as total_income' => function ($q) use ($startDate, $endDate) {
                $q->where('type', 'income')
                    ->where(fn ($esc) => $esc->where('is_escrow', false)->orWhereNull('is_escrow'))
                    ->where('approval_status', 'approved')
                    ->where('payment_status', 'paid')
                    ->when($startDate, fn ($inner) => $inner->whereDate('transaction_date', '>=', $startDate))
                    ->when($endDate, fn ($inner) => $inner->whereDate('transaction_date', '<=', $endDate));
            }], 'amount')
            ->withSum(['financialTransactions as total_expense' => function ($q) use ($startDate, $endDate) {
                $q->where('type', 'expense')
                    ->where(fn ($esc) => $esc->where('is_escrow', false)->orWhereNull('is_escrow'))
                    ->where('approval_status', 'approved')
                    ->where('payment_status', 'paid')
                    ->when($startDate, fn ($inner) => $inner->whereDate('transaction_date', '>=', $startDate))
                    ->when($endDate, fn ($inner) => $inner->whereDate('transaction_date', '<=', $endDate));
            }], 'amount')
            ->get()
            ->map(function (Vehicle $v) {
                $vIncome = (float) ($v->total_income ?? 0);
                $vExpense = (float) ($v->total_expense ?? 0);

                return [
                    'vehicle_id' => $v->id,
                    'plate_number' => $v->plate_number,
                    'brand' => $v->brand,
                    'model' => $v->model,
                    'total_income' => $vIncome,
                    'total_expense' => $vExpense,
                    'net_profit' => $vIncome - $vExpense,
                ];
            });

        return [
            'period' => [
                'start_date' => $startDate,
                'end_date' => $endDate,
            ],
            'summary' => [
                'total_income' => $income,
                'total_expense' => $expense,
                'net_profit' => $income - $expense,
                'pending_receivables' => $pendingReceivables,
                'pending_payables' => $pendingPayables,
            ],
            'by_category' => $byCategory,
            'per_vehicle' => $perVehicle,
        ];
    }

    public function vehicleAudit(Request $request, int $vehicle): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'log_export' => ['nullable', 'boolean'],
        ]);

        $unit = Vehicle::withTrashed()->findOrFail($vehicle);
        $startDate = $validated['start_date'] ?? null;
        $endDate = $validated['end_date'] ?? null;

        $totals = FinancialTransaction::query()
            ->where('vehicle_id', $unit->id)
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
            ->selectRaw("
                COALESCE(SUM(CASE WHEN type = 'income' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0) AS total_income,
                COALESCE(SUM(CASE WHEN type = 'expense' AND approval_status = 'approved' AND payment_status = 'paid' THEN amount ELSE 0 END), 0) AS total_expense
            ")
            ->first();

        $totalIncome = (float) ($totals->total_income ?? 0);
        $totalExpense = (float) ($totals->total_expense ?? 0);
        $netProfit = $totalIncome - $totalExpense;
        $expenseRatio = $totalIncome > 0 ? round(($totalExpense / $totalIncome) * 100, 1) : 0.0;
        $roiMargin = $totalIncome > 0 ? round(($netProfit / $totalIncome) * 100, 1) : 0.0;

        $rentals = Rental::query()
            ->where('vehicle_id', $unit->id)
            ->where('status', '!=', 'cancelled')
            ->when($startDate, fn ($q) => $q->whereDate('start_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('start_date', '<=', $endDate))
            ->get(['id', 'rental_code', 'start_date', 'end_date', 'actual_return_date', 'duration_unit', 'duration_value', 'status']);

        $tripCount = $rentals->count();
        $rentalDays = (int) $rentals->sum(function (Rental $r) {
            if ($r->duration_unit === 'daily' && $r->duration_value) {
                return (int) $r->duration_value;
            }
            if ($r->duration_unit === 'weekly' && $r->duration_value) {
                return (int) $r->duration_value * 7;
            }
            if ($r->duration_unit === 'monthly' && $r->duration_value) {
                return (int) $r->duration_value * 30;
            }
            $endRef = $r->actual_return_date ?? $r->end_date;
            if ($r->start_date && $endRef) {
                return max(1, (int) ceil($r->start_date->diffInHours($endRef) / 24));
            }

            return 1;
        });

        $odoStats = VehicleInspection::query()
            ->where('vehicle_id', $unit->id)
            ->selectRaw('MIN(odometer) as min_odo, MAX(odometer) as max_odo')
            ->first();
        $odoSpan = max(0, (int) ($odoStats->max_odo ?? 0) - (int) ($odoStats->min_odo ?? 0));
        $advanceKm = (int) DriverTripAdvance::query()
            ->whereIn('rental_id', $rentals->pluck('id'))
            ->sum('estimated_distance_km');
        $distanceKm = $odoSpan > 0 ? $odoSpan : ($advanceKm > 0 ? $advanceKm : (int) ($unit->last_odometer ?? 0));
        $costPerKm = $distanceKm > 0 ? round($totalExpense / $distanceKm) : null;

        $expenseBreakdown = FinancialTransaction::query()
            ->where('vehicle_id', $unit->id)
            ->where('type', 'expense')
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->where('approval_status', 'approved')
            ->where('payment_status', 'paid')
            ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
            ->selectRaw('category, SUM(amount) as total_amount, COUNT(*) as tx_count')
            ->groupBy('category')
            ->orderByDesc('total_amount')
            ->get()
            ->map(fn ($row) => [
                'category' => $row->category,
                'total_amount' => (float) $row->total_amount,
                'tx_count' => (int) $row->tx_count,
            ])
            ->values();

        $recentTransactions = FinancialTransaction::query()
            ->with('rental:id,rental_code,duration_value,duration_unit,driver_mode,service_package')
            ->where('vehicle_id', $unit->id)
            ->when($startDate, fn ($q) => $q->whereDate('transaction_date', '>=', $startDate))
            ->when($endDate, fn ($q) => $q->whereDate('transaction_date', '<=', $endDate))
            ->latest('transaction_date')
            ->limit(15)
            ->get()
            ->map(function (FinancialTransaction $trx) {
                $statusBadge = match (true) {
                    $trx->voided_at !== null || $trx->approval_status === 'rejected' => 'VOID',
                    (bool) $trx->is_escrow => 'ESCROW',
                    $trx->approval_status === 'pending_approval' => 'PENDING',
                    $trx->type === 'income' && $trx->payment_status === 'paid' => 'LUNAS',
                    $trx->payment_status === 'paid' => 'VERIFIED',
                    default => strtoupper($trx->payment_status),
                };

                $rental = $trx->rental;
                $code = $rental ? $rental->rental_code : $trx->transaction_code;
                $subtitle = $trx->notes ?: ($rental
                    ? sprintf('Sewa %d %s - %s', (int) ($rental->duration_value ?? 1), $rental->duration_unit ?? 'hari', $rental->driver_mode === 'with_driver' ? 'Dengan Sopir' : 'Lepas Kunci')
                    : strtoupper($trx->category));

                return [
                    'id' => $trx->id,
                    'code' => $code,
                    'transaction_code' => $trx->transaction_code,
                    'type' => $trx->type,
                    'category' => $trx->category,
                    'subtitle' => $subtitle,
                    'amount' => (float) $trx->amount,
                    'status_badge' => $statusBadge,
                    'transaction_date' => $trx->transaction_date?->toIso8601String(),
                ];
            })
            ->values();

        // Build 6-month ROI trend ending at endDate month (or current month)
        $anchorMonth = Carbon::parse($endDate ?: now())->startOfMonth();
        $windowStart = $anchorMonth->copy()->subMonths(5)->startOfMonth();
        $windowEnd = $anchorMonth->copy()->endOfMonth();

        $monthBuckets = [];
        $monthNamesId = [1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr', 5 => 'Mei', 6 => 'Jun', 7 => 'Jul', 8 => 'Agu', 9 => 'Sep', 10 => 'Okt', 11 => 'Nov', 12 => 'Des'];
        for ($i = 5; $i >= 0; $i--) {
            $cursor = $anchorMonth->copy()->subMonths($i);
            $key = $cursor->format('Y-m');
            $monthBuckets[$key] = [
                'month_key' => $key,
                'label' => $monthNamesId[(int) $cursor->month] ?? $cursor->format('M'),
                'income' => 0.0,
                'expense' => 0.0,
            ];
        }

        $sixMonthTx = FinancialTransaction::query()
            ->where('vehicle_id', $unit->id)
            ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
            ->where('approval_status', 'approved')
            ->where('payment_status', 'paid')
            ->whereBetween('transaction_date', [$windowStart, $windowEnd])
            ->get(['type', 'amount', 'transaction_date']);

        foreach ($sixMonthTx as $row) {
            $key = optional($row->transaction_date)->format('Y-m');
            if ($key && isset($monthBuckets[$key])) {
                if ($row->type === 'income') {
                    $monthBuckets[$key]['income'] += (float) $row->amount;
                } else {
                    $monthBuckets[$key]['expense'] += (float) $row->amount;
                }
            }
        }

        $monthlyRoi = [];
        $roiSum = 0.0;
        $activeMonths = 0;
        foreach ($monthBuckets as $bucket) {
            $inc = $bucket['income'];
            $exp = $bucket['expense'];
            $net = $inc - $exp;
            $roi = $inc > 0 ? round(($net / $inc) * 100, 1) : ($exp > 0 ? -100.0 : 0.0);
            if ($inc > 0 || $exp > 0) {
                $roiSum += $roi;
                $activeMonths++;
            }
            $monthlyRoi[] = [
                'month_key' => $bucket['month_key'],
                'label' => $bucket['label'],
                'income' => $inc,
                'expense' => $exp,
                'net_profit' => $net,
                'roi_pct' => $roi,
            ];
        }
        $avgRoiPct = $activeMonths > 0 ? round($roiSum / $activeMonths, 1) : 0.0;

        AuditLogger::log(
            action: ! empty($validated['log_export']) ? 'FINANCE_UNIT_AUDIT_EXPORTED' : 'FINANCE_UNIT_AUDIT_VIEWED',
            reason: "Unit profitability audit for {$unit->plate_number}",
            userId: $request->user()->id,
            vehicleId: $unit->id,
            after: array_filter([
                'start_date' => $startDate,
                'end_date' => $endDate,
                'net_profit' => $netProfit,
                'roi_margin_pct' => $roiMargin,
            ], fn ($v) => $v !== null),
            request: $request,
        );

        return response()->json([
            'vehicle' => [
                'id' => $unit->id,
                'plate_number' => $unit->plate_number,
                'brand' => $unit->brand,
                'model' => $unit->model,
                'year' => $unit->year,
                'chassis_number' => $unit->chassis_number,
                'last_odometer' => $unit->last_odometer,
                'status' => $unit->status,
            ],
            'period' => [
                'start_date' => $startDate,
                'end_date' => $endDate,
                'label' => ($startDate || $endDate)
                    ? (($startDate ?: 'Awal') . ' s/d ' . ($endDate ?: 'Sekarang'))
                    : 'Semua Periode',
            ],
            'summary' => [
                'total_income' => $totalIncome,
                'total_expense' => $totalExpense,
                'net_profit' => $netProfit,
                'expense_ratio_pct' => $expenseRatio,
                'roi_margin_pct' => $roiMargin,
                'trip_count' => $tripCount,
                'rental_days' => $rentalDays,
                'distance_km' => $distanceKm,
                'cost_per_km' => $costPerKm,
            ],
            'expense_breakdown' => $expenseBreakdown,
            'recent_history' => $recentTransactions,
            'monthly_roi' => $monthlyRoi,
            'avg_roi_pct' => $avgRoiPct,
        ]);
    }

    public function depositReconciliationQueue(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'filter' => ['nullable', Rule::in(['all', 'awaiting', 'held', 'reconciled', 'reserved'])],
        ]);

        $filter = $validated['filter'] ?? 'all';

        $rentals = Rental::query()
            ->where('deposit_amount', '>', 0)
            ->with([
                'vehicle:id,plate_number,brand,model,status',
                'driver:id,name,driver_code',
                'invoices:id,rental_id,invoice_number,total_amount,paid_amount,status,due_date,paid_at',
                'depositMovements.creator:id,name',
                'depositMovements.financialTransaction:id,transaction_code',
                'depositReconciler:id,name',
            ])
            ->latest('updated_at')
            ->get();

        $inspectionsByRental = VehicleInspection::query()
            ->whereIn('rental_id', $rentals->pluck('id')->all())
            ->with([
                'inspector:id,name',
                'workOrder:id,inspection_id,work_order_code,title,estimated_cost,actual_cost,status,completed_at',
            ])
            ->latest('id')
            ->get()
            ->unique('rental_id')
            ->keyBy('rental_id');

        $totalEscrowHeld = 0.0;
        $reservedEscrowHeld = 0.0;
        $awaitingCount = 0;
        $totalApplied = 0.0;
        $totalRefunded = 0.0;
        $totalForfeited = 0.0;
        $reconciledCount = 0;

        $mapped = $rentals->map(function (Rental $r) use (
            $inspectionsByRental,
            &$totalEscrowHeld,
            &$reservedEscrowHeld,
            &$awaitingCount,
            &$totalApplied,
            &$totalRefunded,
            &$totalForfeited,
            &$reconciledCount,
        ) {
            $deposit = round((float) $r->deposit_amount, 2);
            $applied = round((float) ($r->deposit_applied_amount ?? 0), 2);
            $refunded = round((float) ($r->deposit_refunded_amount ?? 0), 2);
            $forfeited = round((float) ($r->deposit_forfeited_amount ?? 0), 2);
            $remainingHeld = max(0.0, round($deposit - ($applied + $refunded + $forfeited), 2));

            $isHeld = $r->deposit_status === 'held' && $remainingHeld > 0.009;
            $needsAttention = $r->status === 'completed' && $isHeld;

            if ($isHeld && $r->status !== 'cancelled') {
                $totalEscrowHeld += $remainingHeld;
                if ($r->status === 'reserved') {
                    $reservedEscrowHeld += $remainingHeld;
                }
            }
            if ($needsAttention) {
                $awaitingCount++;
            }
            $totalApplied += $applied;
            $totalRefunded += $refunded;
            $totalForfeited += $forfeited;
            if ($r->deposit_reconciled_at !== null || ! $isHeld) {
                $reconciledCount++;
            }

            $openInvoiceBalance = round($r->invoices
                ->whereIn('status', ['issued', 'partial', 'overdue'])
                ->sum(fn ($inv) => max(0.0, (float) $inv->total_amount - (float) $inv->paid_amount)), 2);

            $inspection = $inspectionsByRental->get($r->id);

            return [
                'rental_id' => $r->id,
                'rental_code' => $r->rental_code,
                'status' => $r->status,
                'customer_name' => $r->customer_name,
                'start_date' => $r->start_date?->toIso8601String(),
                'end_date' => $r->end_date?->toIso8601String(),
                'actual_return_date' => $r->actual_return_date?->toIso8601String(),
                'created_at' => $r->created_at?->toIso8601String(),
                'total_amount' => round((float) $r->total_amount, 2),
                'deposit_amount' => $deposit,
                'deposit_status' => $r->deposit_status,
                'deposit_applied_amount' => $applied,
                'deposit_refunded_amount' => $refunded,
                'deposit_forfeited_amount' => $forfeited,
                'remaining_held_amount' => $remainingHeld,
                'open_invoice_balance' => $openInvoiceBalance,
                'needs_attention' => $needsAttention,
                'deposit_reconciled_at' => $r->deposit_reconciled_at?->toIso8601String(),
                'deposit_reconciler' => $r->depositReconciler ? [
                    'id' => $r->depositReconciler->id,
                    'name' => $r->depositReconciler->name,
                ] : null,
                'vehicle' => $r->vehicle ? [
                    'id' => $r->vehicle->id,
                    'plate_number' => $r->vehicle->plate_number,
                    'brand' => $r->vehicle->brand,
                    'model' => $r->vehicle->model,
                    'status' => $r->vehicle->status,
                ] : null,
                'driver' => $r->driver ? [
                    'id' => $r->driver->id,
                    'name' => $r->driver->name,
                    'driver_code' => $r->driver->driver_code,
                ] : null,
                'inspection' => $inspection ? [
                    'id' => $inspection->id,
                    'inspection_code' => $inspection->inspection_code,
                    'type' => $inspection->type,
                    'result' => $inspection->result,
                    'notes' => $inspection->notes,
                    'photos' => $inspection->photos ?? [],
                    'inspected_at' => ($inspection->inspected_at ?? $inspection->created_at)?->toIso8601String(),
                    'inspector' => $inspection->inspector ? [
                        'id' => $inspection->inspector->id,
                        'name' => $inspection->inspector->name,
                    ] : null,
                    'work_order' => $inspection->workOrder,
                ] : null,
                'invoices' => $r->invoices->map(fn ($inv) => [
                    'id' => $inv->id,
                    'invoice_number' => $inv->invoice_number,
                    'total_amount' => round((float) $inv->total_amount, 2),
                    'paid_amount' => round((float) $inv->paid_amount, 2),
                    'status' => $inv->status,
                    'due_date' => $inv->due_date?->toIso8601String(),
                    'paid_at' => $inv->paid_at?->toIso8601String(),
                ])->values(),
                'movements' => $r->depositMovements->values(),
            ];
        });

        $filtered = match ($filter) {
            'awaiting' => $mapped->filter(fn ($row) => $row['needs_attention']),
            'held' => $mapped->filter(fn ($row) => $row['deposit_status'] === 'held' && $row['remaining_held_amount'] > 0.009),
            'reserved' => $mapped->filter(fn ($row) => $row['status'] === 'reserved'),
            'reconciled' => $mapped->filter(fn ($row) => $row['deposit_status'] !== 'held' || $row['deposit_reconciled_at'] !== null),
            default => $mapped,
        };

        // Put awaiting reconciliation contracts first when viewing 'all'
        $sorted = $filtered
            ->sortByDesc(fn ($row) => ($row['needs_attention'] ? 2 : ($row['remaining_held_amount'] > 0 ? 1 : 0)))
            ->values();

        return response()->json([
            'summary' => [
                'total_escrow_held' => round($totalEscrowHeld, 2),
                'reserved_escrow_held' => round($reservedEscrowHeld, 2),
                'awaiting_reconciliation_count' => $awaitingCount,
                'total_applied' => round($totalApplied, 2),
                'total_refunded' => round($totalRefunded, 2),
                'total_forfeited' => round($totalForfeited, 2),
                'reconciled_count' => $reconciledCount,
            ],
            'items' => $sorted,
        ]);
    }
}
