<?php

namespace App\Services;

use App\Models\DepositMovement;
use App\Models\FinancialTransaction;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\RentalLineItem;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class DepositReconciliationService
{
    public const VALID_APPLY_CATEGORIES = [
        'damage_compensation',
        'late_fee',
        'rental_fee',
        'deposit_offset',
        'cleaning_fee',
    ];

    /**
     * Reconcile a held security deposit with strict zero-sum conservation:
     * apply_amount + refund_amount + forfeit_amount must equal remaining held balance
     * (unless keep_remaining_held = true for explicit partial settlements).
     */
    public static function reconcile(
        Rental $rental,
        array $payload,
        User $actor,
        ?Request $request = null,
    ): Rental {
        return DB::transaction(function () use ($rental, $payload, $actor, $request) {
            $lockedRental = Rental::with(['vehicle', 'invoices'])
                ->whereKey($rental->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedRental->status === 'reserved') {
                throw ValidationException::withMessages([
                    'rental' => ["Booking {$lockedRental->rental_code} masih berstatus 'reserved'. Gunakan aktivasi check-in atau pembatalan kontrak terlebih dahulu."],
                ]);
            }

            $depositAmount = round((float) $lockedRental->deposit_amount, 2);
            if ($depositAmount <= 0) {
                throw ValidationException::withMessages([
                    'deposit_amount' => ["Kontrak {$lockedRental->rental_code} tidak memiliki saldo deposit untuk direkonsiliasi."],
                ]);
            }

            $alreadyApplied = round((float) ($lockedRental->deposit_applied_amount ?? 0), 2);
            $alreadyRefunded = round((float) ($lockedRental->deposit_refunded_amount ?? 0), 2);
            $alreadyForfeited = round((float) ($lockedRental->deposit_forfeited_amount ?? 0), 2);
            $alreadySettled = round($alreadyApplied + $alreadyRefunded + $alreadyForfeited, 2);
            $remainingHeld = max(0.0, round($depositAmount - $alreadySettled, 2));

            if ($remainingHeld <= 0.009) {
                throw ValidationException::withMessages([
                    'deposit_status' => ["Deposit kontrak {$lockedRental->rental_code} sudah direkonsiliasi sepenuhnya (sisa escrow Rp 0)."],
                ]);
            }

            $applyAmount = round((float) ($payload['apply_amount'] ?? 0), 2);
            $refundAmount = round((float) ($payload['refund_amount'] ?? 0), 2);
            $forfeitAmount = round((float) ($payload['forfeit_amount'] ?? 0), 2);
            $keepRemainingHeld = (bool) ($payload['keep_remaining_held'] ?? false);

            if ($applyAmount < 0 || $refundAmount < 0 || $forfeitAmount < 0) {
                throw ValidationException::withMessages([
                    'amount' => ['Nominal apply, refund, dan forfeit tidak boleh bernilai negatif.'],
                ]);
            }

            $settledNow = round($applyAmount + $refundAmount + $forfeitAmount, 2);
            if ($settledNow <= 0) {
                throw ValidationException::withMessages([
                    'amount' => ['Minimal salah satu dari apply_amount, refund_amount, atau forfeit_amount harus lebih dari Rp 0.'],
                ]);
            }

            if ($settledNow > $remainingHeld + 0.01) {
                throw ValidationException::withMessages([
                    'amount' => ['Total rekonsiliasi (Rp '.number_format($settledNow, 0, ',', '.').') melebihi sisa saldo deposit escrow (Rp '.number_format($remainingHeld, 0, ',', '.').').'],
                ]);
            }

            if (! $keepRemainingHeld && abs($settledNow - $remainingHeld) > 0.01) {
                throw ValidationException::withMessages([
                    'amount' => ['Prinsip zero-sum: jumlah Apply + Refund + Forfeit harus sama persis dengan sisa deposit escrow (Rp '.number_format($remainingHeld, 0, ',', '.').').'],
                ]);
            }

            $paymentMethod = $payload['payment_method'] ?? 'transfer';
            $referenceNumber = $payload['reference_number'] ?? null;
            $proofPhotoUrl = $payload['proof_photo_url'] ?? null;
            $notes = $payload['notes'] ?? null;
            $applyCategory = in_array($payload['apply_category'] ?? '', self::VALID_APPLY_CATEGORIES, true)
                ? $payload['apply_category']
                : 'damage_compensation';
            $alreadyAccountedCharges = max(0.0, round((float) ($payload['already_accounted_charges'] ?? 0), 2));

            if ($applyAmount > 0) {
                $applyTxId = null;

                // 1. Settle open invoices up to $applyAmount
                $invoiceBudget = $applyAmount;
                $openInvoices = $lockedRental->invoices()
                    ->whereIn('status', ['issued', 'partial', 'overdue'])
                    ->orderBy('id')
                    ->get();

                foreach ($openInvoices as $invoice) {
                    if ($invoiceBudget <= 0.009) {
                        break;
                    }
                    $due = round((float) $invoice->total_amount - (float) $invoice->paid_amount, 2);
                    if ($due <= 0) {
                        continue;
                    }
                    $pay = min($invoiceBudget, $due);
                    $newPaid = round((float) $invoice->paid_amount + $pay, 2);
                    $isFullyPaid = $newPaid >= round((float) $invoice->total_amount, 2) - 0.01;
                    $invoice->update([
                        'paid_amount' => $isFullyPaid ? $invoice->total_amount : $newPaid,
                        'status' => $isFullyPaid ? 'paid' : 'partial',
                        'paid_at' => $isFullyPaid ? now() : $invoice->paid_at,
                    ]);
                    $invoiceBudget = round($invoiceBudget - $pay, 2);
                }

                // 2. Settle pending non-escrow income FinancialTransactions (e.g., pending rental_fee, late_fee, damage_compensation)
                $pendingSettled = 0.0;
                $pendingBudget = max(0.0, round($applyAmount - $alreadyAccountedCharges, 2));

                if ($pendingBudget > 0.009) {
                    $pendingTxs = FinancialTransaction::where('rental_id', $lockedRental->id)
                        ->where('type', 'income')
                        ->where('payment_status', 'pending')
                        ->where(fn ($q) => $q->where('is_escrow', false)->orWhereNull('is_escrow'))
                        ->orderBy('id')
                        ->get();

                    foreach ($pendingTxs as $tx) {
                        if ($pendingBudget <= 0.009) {
                            break;
                        }
                        $txAmount = round((float) $tx->amount, 2);
                        if ($txAmount <= $pendingBudget + 0.01) {
                            $tx->update([
                                'payment_status' => 'paid',
                                'transaction_date' => now(),
                                'notes' => trim(($tx->notes ?? '').' | Dilunaskan via potong deposit'),
                            ]);
                            $applyTxId ??= $tx->id;
                            $pendingSettled = round($pendingSettled + $txAmount, 2);
                            $pendingBudget = round($pendingBudget - $txAmount, 2);
                        } else {
                            // Split partial settlement cleanly so P&L only counts settled amount
                            $tx->update(['amount' => round($txAmount - $pendingBudget, 2)]);
                            $splitTx = FinancialTransaction::create([
                                'transaction_code' => 'TRX-DEP-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                                'type' => 'income',
                                'category' => $tx->category,
                                'amount' => $pendingBudget,
                                'vehicle_id' => $lockedRental->vehicle_id,
                                'rental_id' => $lockedRental->id,
                                'invoice_id' => $tx->invoice_id,
                                'payment_status' => 'paid',
                                'approval_status' => 'approved',
                                'is_escrow' => false,
                                'notes' => "Potong deposit untuk {$tx->category} ({$lockedRental->rental_code})",
                                'transaction_date' => now(),
                                'created_by' => $actor->id,
                            ]);
                            $applyTxId ??= $splitTx->id;
                            $pendingSettled = round($pendingSettled + $pendingBudget, 2);
                            $pendingBudget = 0.0;
                        }
                    }
                }

                // 3. Recognize net new non-escrow revenue for previously unbooked deductions
                $netNewOffsetRevenue = max(0.0, round($applyAmount - $alreadyAccountedCharges - $pendingSettled, 2));
                if ($netNewOffsetRevenue > 0.009) {
                    $label = match ($applyCategory) {
                        'damage_compensation' => 'Potong Deposit: Klaim Kerusakan Unit',
                        'late_fee' => 'Potong Deposit: Denda Keterlambatan / Overtime',
                        'cleaning_fee' => 'Potong Deposit: Biaya Pembersihan / Garasi',
                        'rental_fee' => 'Potong Deposit: Pelunasan Sewa',
                        default => 'Potong Deposit: Penyesuaian Kewajiban',
                    };

                    RentalLineItem::create([
                        'rental_id' => $lockedRental->id,
                        'item_type' => $applyCategory,
                        'description' => $notes ? "{$label} ({$notes})" : $label,
                        'qty' => 1,
                        'unit' => 'rekonsiliasi',
                        'unit_price' => $netNewOffsetRevenue,
                        'subtotal' => $netNewOffsetRevenue,
                    ]);

                    $offsetTx = FinancialTransaction::create([
                        'transaction_code' => 'TRX-OFF-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                        'type' => 'income',
                        'category' => $applyCategory,
                        'amount' => $netNewOffsetRevenue,
                        'vehicle_id' => $lockedRental->vehicle_id,
                        'rental_id' => $lockedRental->id,
                        'payment_status' => 'paid',
                        'approval_status' => 'approved',
                        'is_escrow' => false,
                        'notes' => $notes ?: "{$label} ({$lockedRental->rental_code})",
                        'transaction_date' => now(),
                        'created_by' => $actor->id,
                    ]);
                    $applyTxId ??= $offsetTx->id;
                }

                DepositMovement::create([
                    'rental_id' => $lockedRental->id,
                    'movement_type' => 'applied',
                    'amount' => $applyAmount,
                    'payment_method' => 'escrow_offset',
                    'reference_number' => $referenceNumber,
                    'proof_photo_url' => $proofPhotoUrl,
                    'financial_transaction_id' => $applyTxId,
                    'notes' => $notes ?: "Pemotongan deposit ({$applyCategory}) kontrak {$lockedRental->rental_code}",
                    'created_by' => $actor->id,
                ]);
            }

            if ($forfeitAmount > 0) {
                $forfeitTx = FinancialTransaction::create([
                    'transaction_code' => 'TRX-FORF-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)),
                    'type' => 'income',
                    'category' => 'cancellation_fee',
                    'amount' => $forfeitAmount,
                    'vehicle_id' => $lockedRental->vehicle_id,
                    'rental_id' => $lockedRental->id,
                    'payment_status' => 'paid',
                    'approval_status' => 'approved',
                    'is_escrow' => false,
                    'notes' => $notes ?: "Deposit hangus kontrak {$lockedRental->rental_code}",
                    'transaction_date' => now(),
                    'created_by' => $actor->id,
                ]);

                DepositMovement::create([
                    'rental_id' => $lockedRental->id,
                    'movement_type' => 'forfeited',
                    'amount' => $forfeitAmount,
                    'payment_method' => 'system_forfeit',
                    'reference_number' => $referenceNumber,
                    'proof_photo_url' => $proofPhotoUrl,
                    'financial_transaction_id' => $forfeitTx->id,
                    'notes' => $notes ?: "Deposit dinyatakan hangus untuk {$lockedRental->rental_code}",
                    'created_by' => $actor->id,
                ]);
            }

            if ($refundAmount > 0) {
                DepositMovement::create([
                    'rental_id' => $lockedRental->id,
                    'movement_type' => 'refunded',
                    'amount' => $refundAmount,
                    'payment_method' => $paymentMethod,
                    'reference_number' => $referenceNumber,
                    'proof_photo_url' => $proofPhotoUrl,
                    'financial_transaction_id' => null,
                    'notes' => $notes ?: "Pengembalian sisa deposit ke penyewa ({$lockedRental->rental_code})",
                    'created_by' => $actor->id,
                ]);
            }

            $newApplied = round($alreadyApplied + $applyAmount, 2);
            $newRefunded = round($alreadyRefunded + $refundAmount, 2);
            $newForfeited = round($alreadyForfeited + $forfeitAmount, 2);
            $remainingAfter = max(0.0, round($depositAmount - ($newApplied + $newRefunded + $newForfeited), 2));

            if ($remainingAfter > 0.01) {
                $newDepositStatus = 'held';
                $reconciledAt = null;
                $reconciledBy = null;
            } else {
                if ($newRefunded > 0 && ($newApplied > 0 || $newForfeited > 0)) {
                    $newDepositStatus = 'partial_refund';
                } elseif ($newApplied > 0 && $newForfeited <= 0 && $newRefunded <= 0) {
                    $newDepositStatus = 'applied';
                } elseif ($newForfeited > 0 && $newApplied <= 0 && $newRefunded <= 0) {
                    $newDepositStatus = 'forfeited';
                } else {
                    $newDepositStatus = $newRefunded > 0 ? 'refunded' : 'applied';
                }
                $reconciledAt = now();
                $reconciledBy = $actor->id;
            }

            $before = [
                'deposit_status' => $lockedRental->deposit_status,
                'deposit_applied_amount' => $alreadyApplied,
                'deposit_refunded_amount' => $alreadyRefunded,
                'deposit_forfeited_amount' => $alreadyForfeited,
            ];

            $lockedRental->update([
                'deposit_status' => $newDepositStatus,
                'deposit_applied_amount' => $newApplied,
                'deposit_refunded_amount' => $newRefunded,
                'deposit_forfeited_amount' => $newForfeited,
                'deposit_reconciled_at' => $reconciledAt,
                'deposit_reconciled_by' => $reconciledBy,
            ]);

            AuditLogger::log(
                action: 'DEPOSIT_RECONCILED',
                reason: $notes ?: "Rekonsiliasi deposit kontrak {$lockedRental->rental_code}: status {$newDepositStatus}",
                userId: $actor->id,
                vehicleId: $lockedRental->vehicle_id,
                before: $before,
                after: [
                    'deposit_status' => $newDepositStatus,
                    'deposit_applied_amount' => $newApplied,
                    'deposit_refunded_amount' => $newRefunded,
                    'deposit_forfeited_amount' => $newForfeited,
                    'remaining_held' => $remainingAfter,
                    'payment_method' => $paymentMethod,
                    'reference_number' => $referenceNumber,
                ],
                request: $request,
            );

            return $lockedRental->fresh()->load(['vehicle', 'driver', 'lineItems', 'invoices', 'depositMovements', 'depositReconciler']);
        });
    }
}
