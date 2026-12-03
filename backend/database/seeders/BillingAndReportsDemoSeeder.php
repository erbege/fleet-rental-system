<?php

namespace Database\Seeders;

use App\Models\DepositMovement;
use App\Models\FinancialTransaction;
use App\Models\Garage;
use App\Models\MaintenanceWorkOrder;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\RentalLineItem;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleIncident;
use App\Services\DataMasker;
use Illuminate\Database\Seeder;

class BillingAndReportsDemoSeeder extends Seeder
{
    public function run(): void
    {
        $owner = User::where('role', User::ROLE_OWNER)->first() ?? User::first();
        if (! $owner) {
            return;
        }

        $vehicles = Vehicle::orderBy('id')->get();
        if ($vehicles->isEmpty()) {
            return;
        }

        $primaryGarage = Garage::where('is_primary', true)->first() ?? Garage::first();
        $v1 = $vehicles[0];
        $v2 = $vehicles[1] ?? $v1;
        $v3 = $vehicles[2] ?? $v1;
        $v4 = $vehicles[3] ?? $v2;
        $v5 = $vehicles[4] ?? $v3;

        // 1. Postpaid Active Rental (Unit masih disewa, proforma draft + deposit escrow ditahan)
        if (! Rental::where('rental_code', 'RNT-DEMO-PP01')->exists()) {
            $pp1 = Rental::create([
                'rental_code' => 'RNT-DEMO-PP01',
                'vehicle_id' => $v2->id,
                'pickup_garage_id' => $primaryGarage?->id,
                'return_garage_id' => $primaryGarage?->id,
                'customer_name' => 'PT Mandiri Logistik (Postpaid Aktif)',
                'customer_phone_masked' => DataMasker::maskPhone('081280001001'),
                'customer_phone_encrypted' => '081280001001',
                'identity_card_number_encrypted' => '3174010101910001',
                'start_date' => now()->subDays(2),
                'end_date' => now()->addDays(1),
                'status' => 'active',
                'total_amount' => 2250000,
                'deposit_amount' => 500000,
                'deposit_status' => 'held',
                'with_driver' => false,
                'driver_mode' => 'self_drive',
                'service_package' => 'standard',
                'duration_unit' => 'daily',
                'duration_value' => 3,
                'billing_cycle' => 'postpaid',
                'created_by' => $owner->id,
            ]);

            RentalLineItem::create([
                'rental_id' => $pp1->id,
                'item_type' => 'base_rental',
                'description' => "Sewa Reguler — {$v2->plate_number} (3 hari)",
                'qty' => 3,
                'unit' => 'hari',
                'unit_price' => 750000,
                'subtotal' => 2250000,
            ]);

            $invPp1 = RentalInvoice::create([
                'invoice_number' => 'INV-PP-DEMO-001',
                'rental_id' => $pp1->id,
                'invoice_type' => 'postpaid_final',
                'billing_period_start' => $pp1->start_date,
                'billing_period_end' => $pp1->end_date,
                'due_date' => $pp1->end_date,
                'subtotal' => 2250000,
                'tax_amount' => 0,
                'total_amount' => 2250000,
                'paid_amount' => 0,
                'status' => 'draft',
                'notes' => 'Tagihan estimasi postpaid (RNT-DEMO-PP01) — difinalisasi saat unit kembali',
                'created_by' => $owner->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-DEMO-PP01',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 2250000,
                'vehicle_id' => $v2->id,
                'rental_id' => $pp1->id,
                'invoice_id' => $invPp1->id,
                'payment_status' => 'pending',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Estimasi sewa postpaid RNT-DEMO-PP01',
                'transaction_date' => now()->subDays(2),
                'created_by' => $owner->id,
            ]);

            $depTx = FinancialTransaction::create([
                'transaction_code' => 'TRX-DEP-DEMO-PP01',
                'type' => 'income',
                'category' => 'security_deposit',
                'amount' => 500000,
                'vehicle_id' => $v2->id,
                'rental_id' => $pp1->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => true,
                'notes' => 'Deposit jaminan postpaid RNT-DEMO-PP01',
                'transaction_date' => now()->subDays(2),
                'created_by' => $owner->id,
            ]);

            DepositMovement::create([
                'rental_id' => $pp1->id,
                'movement_type' => 'received',
                'amount' => 500000,
                'payment_method' => 'transfer',
                'reference_number' => 'TRF-DEP-PP01',
                'financial_transaction_id' => $depTx->id,
                'notes' => 'Deposit jaminan awal RNT-DEMO-PP01',
                'created_by' => $owner->id,
            ]);
        }

        // 2. Postpaid Completed & Paid Full (Termasuk late fee)
        if (! Rental::where('rental_code', 'RNT-DEMO-PP02')->exists()) {
            $pp2 = Rental::create([
                'rental_code' => 'RNT-DEMO-PP02',
                'vehicle_id' => $v1->id,
                'pickup_garage_id' => $primaryGarage?->id,
                'return_garage_id' => $primaryGarage?->id,
                'customer_name' => 'Hendra Wijaya (Postpaid Lunas)',
                'customer_phone_masked' => DataMasker::maskPhone('081280001002'),
                'customer_phone_encrypted' => '081280001002',
                'identity_card_number_encrypted' => '3174010101910002',
                'start_date' => now()->subDays(6),
                'end_date' => now()->subDays(4),
                'actual_return_date' => now()->subDays(4)->addHours(3),
                'status' => 'completed',
                'total_amount' => 1500000,
                'deposit_amount' => 500000,
                'deposit_status' => 'refunded',
                'deposit_refunded_amount' => 500000,
                'deposit_reconciled_at' => now()->subDays(4)->addHours(4),
                'deposit_reconciled_by' => $owner->id,
                'with_driver' => false,
                'driver_mode' => 'self_drive',
                'service_package' => 'standard',
                'duration_unit' => 'daily',
                'duration_value' => 2,
                'billing_cycle' => 'postpaid',
                'created_by' => $owner->id,
            ]);

            $invPp2 = RentalInvoice::create([
                'invoice_number' => 'INV-PP-DEMO-002',
                'rental_id' => $pp2->id,
                'invoice_type' => 'postpaid_final',
                'billing_period_start' => $pp2->start_date,
                'billing_period_end' => $pp2->actual_return_date,
                'due_date' => $pp2->actual_return_date,
                'subtotal' => 1700000,
                'tax_amount' => 0,
                'total_amount' => 1700000,
                'paid_amount' => 1700000,
                'status' => 'paid',
                'paid_at' => $pp2->actual_return_date,
                'payment_method' => 'transfer',
                'payment_reference' => 'BCA-PP02-LUNAS',
                'notes' => 'Tagihan final postpaid RNT-DEMO-PP02 (termasuk overtime Rp 200.000)',
                'created_by' => $owner->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-DEMO-PP02',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 1500000,
                'vehicle_id' => $v1->id,
                'rental_id' => $pp2->id,
                'invoice_id' => $invPp2->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Pelunasan postpaid RNT-DEMO-PP02',
                'transaction_date' => now()->subDays(4),
                'created_by' => $owner->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-DEMO-PP02-LATE',
                'type' => 'income',
                'category' => 'late_fee',
                'amount' => 200000,
                'vehicle_id' => $v1->id,
                'rental_id' => $pp2->id,
                'invoice_id' => $invPp2->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Overtime 3 jam RNT-DEMO-PP02',
                'transaction_date' => now()->subDays(4),
                'created_by' => $owner->id,
            ]);
        }

        // 3. Postpaid Completed — Partial Paid & AR Aging (1-7 Hari)
        if (! Rental::where('rental_code', 'RNT-DEMO-PP03')->exists()) {
            $pp3 = Rental::create([
                'rental_code' => 'RNT-DEMO-PP03',
                'vehicle_id' => $v3->id,
                'pickup_garage_id' => $primaryGarage?->id,
                'return_garage_id' => $primaryGarage?->id,
                'customer_name' => 'CV Sinar Abadi (Postpaid Cicilan)',
                'customer_phone_masked' => DataMasker::maskPhone('081280001003'),
                'customer_phone_encrypted' => '081280001003',
                'identity_card_number_encrypted' => '3174010101910003',
                'start_date' => now()->subDays(8),
                'end_date' => now()->subDays(5),
                'actual_return_date' => now()->subDays(5),
                'status' => 'completed',
                'total_amount' => 2400000,
                'deposit_amount' => 750000,
                'deposit_status' => 'held',
                'with_driver' => true,
                'driver_mode' => 'with_driver',
                'service_package' => 'tour',
                'duration_unit' => 'daily',
                'duration_value' => 3,
                'billing_cycle' => 'postpaid',
                'created_by' => $owner->id,
            ]);

            $invPp3 = RentalInvoice::create([
                'invoice_number' => 'INV-PP-DEMO-003',
                'rental_id' => $pp3->id,
                'invoice_type' => 'postpaid_final',
                'billing_period_start' => $pp3->start_date,
                'billing_period_end' => $pp3->actual_return_date,
                'due_date' => now()->subDays(4),
                'subtotal' => 2400000,
                'tax_amount' => 0,
                'total_amount' => 2400000,
                'paid_amount' => 1000000,
                'status' => 'partial',
                'payment_method' => 'qris',
                'payment_reference' => 'QRIS-DP-1JT',
                'notes' => 'Cicilan awal Rp 1.000.000 saat kembali',
                'created_by' => $owner->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-DEMO-PP03A',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 1000000,
                'vehicle_id' => $v3->id,
                'rental_id' => $pp3->id,
                'invoice_id' => $invPp3->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Pembayaran parsial INV-PP-DEMO-003',
                'transaction_date' => now()->subDays(5),
                'created_by' => $owner->id,
            ]);

            FinancialTransaction::create([
                'transaction_code' => 'TRX-DEMO-PP03B',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 1400000,
                'vehicle_id' => $v3->id,
                'rental_id' => $pp3->id,
                'invoice_id' => $invPp3->id,
                'payment_status' => 'pending',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Sisa piutang INV-PP-DEMO-003',
                'transaction_date' => now()->subDays(5),
                'created_by' => $owner->id,
            ]);
        }

        // 4. Kontrak Tahunan #1 — Advance Monthly Billing (3 termin sudah terbit, Termin #4 SIAP terbit saat Cron dijalankan!)
        if (! Rental::where('rental_code', 'RNT-DEMO-YR01')->exists()) {
            $yrStart = now()->subMonthsNoOverflow(3)->startOfDay();
            $yrEnd = $yrStart->copy()->addYear();
            $yr1 = Rental::create([
                'rental_code' => 'RNT-DEMO-YR01',
                'vehicle_id' => $v4->id,
                'pickup_garage_id' => $primaryGarage?->id,
                'return_garage_id' => $primaryGarage?->id,
                'customer_name' => 'PT Telkom Infrastruktur (Tahunan)',
                'customer_phone_masked' => DataMasker::maskPhone('081190002001'),
                'customer_phone_encrypted' => '081190002001',
                'identity_card_number_encrypted' => '3174010101920001',
                'start_date' => $yrStart,
                'end_date' => $yrEnd,
                'status' => 'active',
                'total_amount' => 72000000,
                'deposit_amount' => 6000000,
                'deposit_status' => 'held',
                'with_driver' => true,
                'driver_mode' => 'with_driver',
                'service_package' => 'shuttle_project',
                'duration_unit' => 'yearly',
                'duration_value' => 1,
                'billing_cycle' => 'monthly_invoice',
                'auto_monthly_billing' => true,
                'monthly_billing_timing' => 'advance',
                'billing_anchor_day' => (int) $yrStart->day,
                'billing_total_periods' => 12,
                'billing_issued_periods' => 3,
                'monthly_recurring_amount' => 6000000,
                'next_billing_at' => now()->subHour(), // Due now -> langsung terbit Termin #4 saat simulasi Cron!
                'corporate_reference' => 'PO-TLK-2026-88',
                'created_by' => $owner->id,
            ]);

            $periods = [
                ['seq' => 1, 'status' => 'paid', 'paid' => 6000000, 'due' => $yrStart->copy()->addDays(7), 'paid_at' => $yrStart->copy()->addDays(3)],
                ['seq' => 2, 'status' => 'overdue', 'paid' => 0, 'due' => now()->subDays(18), 'paid_at' => null],
                ['seq' => 3, 'status' => 'issued', 'paid' => 0, 'due' => now()->addDays(4), 'paid_at' => null],
            ];

            foreach ($periods as $p) {
                $pStart = $yrStart->copy()->addMonthsNoOverflow($p['seq'] - 1);
                $pEnd = $yrStart->copy()->addMonthsNoOverflow($p['seq']);
                $inv = RentalInvoice::create([
                    'invoice_number' => "INV-M0{$p['seq']}-DEMO-YR01",
                    'rental_id' => $yr1->id,
                    'invoice_type' => 'recurring_monthly',
                    'period_sequence' => $p['seq'],
                    'billing_period_start' => $pStart,
                    'billing_period_end' => $pEnd,
                    'due_date' => $p['due'],
                    'subtotal' => 6000000,
                    'tax_amount' => 0,
                    'total_amount' => 6000000,
                    'paid_amount' => $p['paid'],
                    'status' => $p['status'],
                    'paid_at' => $p['paid_at'],
                    'is_auto_generated' => $p['seq'] > 1,
                    'notes' => "Termin bulanan {$p['seq']}/12 — RNT-DEMO-YR01",
                    'created_by' => $owner->id,
                ]);

                FinancialTransaction::create([
                    'transaction_code' => "TRX-DEMO-Y1M{$p['seq']}",
                    'type' => 'income',
                    'category' => 'rental_fee',
                    'amount' => 6000000,
                    'vehicle_id' => $v4->id,
                    'rental_id' => $yr1->id,
                    'invoice_id' => $inv->id,
                    'payment_status' => $p['status'] === 'paid' ? 'paid' : 'pending',
                    'approval_status' => 'approved',
                    'is_escrow' => false,
                    'notes' => "Tagihan bulanan ke-{$p['seq']}/12 ({$inv->invoice_number})",
                    'transaction_date' => $p['paid_at'] ?? $pStart,
                    'created_by' => $owner->id,
                ]);
            }
        }

        // 5. Kontrak Tahunan #2 — Arrears Monthly Billing (Jadwal terbit 5 hari lagi)
        if (! Rental::where('rental_code', 'RNT-DEMO-YR02')->exists()) {
            $yr2Start = now()->subDays(25)->startOfDay();
            Rental::create([
                'rental_code' => 'RNT-DEMO-YR02',
                'vehicle_id' => $v5->id,
                'pickup_garage_id' => $primaryGarage?->id,
                'return_garage_id' => $primaryGarage?->id,
                'customer_name' => 'PT Astra Energi (Tahunan Arrears)',
                'customer_phone_masked' => DataMasker::maskPhone('081190002002'),
                'customer_phone_encrypted' => '081190002002',
                'identity_card_number_encrypted' => '3174010101920002',
                'start_date' => $yr2Start,
                'end_date' => $yr2Start->copy()->addYear(),
                'status' => 'active',
                'total_amount' => 96000000,
                'deposit_amount' => 8000000,
                'deposit_status' => 'held',
                'with_driver' => true,
                'driver_mode' => 'with_driver',
                'service_package' => 'all_in',
                'duration_unit' => 'yearly',
                'duration_value' => 1,
                'billing_cycle' => 'monthly_invoice',
                'auto_monthly_billing' => true,
                'monthly_billing_timing' => 'arrears',
                'billing_anchor_day' => (int) $yr2Start->day,
                'billing_total_periods' => 12,
                'billing_issued_periods' => 0,
                'monthly_recurring_amount' => 8000000,
                'next_billing_at' => $yr2Start->copy()->addMonthsNoOverflow(1),
                'corporate_reference' => 'PO-AST-2026-19',
                'created_by' => $owner->id,
            ]);
        }

        // 6. Demo Maintenance Work Order, Expense & Alert untuk KPI Utilisasi & Risiko
        MaintenanceWorkOrder::firstOrCreate(
            ['work_order_code' => 'WO-DEMO-RPT1'],
            [
                'vehicle_id' => $v3->id,
                'type' => 'repair',
                'title' => 'Penggantian Kampas Rem & Balancing',
                'vendor_name' => 'Bengkel Resmi Auto2000',
                'estimated_cost' => 1450000,
                'actual_cost' => 1450000,
                'status' => 'completed',
                'created_by' => $owner->id,
                'work_date' => now()->subDays(10),
                'started_at' => now()->subDays(10),
                'completed_at' => now()->subDays(9),
            ]
        );

        FinancialTransaction::firstOrCreate(
            ['transaction_code' => 'TRX-DEMO-MNT1'],
            [
                'type' => 'expense',
                'category' => 'maintenance',
                'amount' => 1450000,
                'vehicle_id' => $v3->id,
                'payment_status' => 'paid',
                'approval_status' => 'approved',
                'is_escrow' => false,
                'notes' => 'Biaya servis WO-DEMO-RPT1',
                'transaction_date' => now()->subDays(9),
                'created_by' => $owner->id,
            ]
        );

        VehicleIncident::firstOrCreate(
            ['incident_code' => 'INC-DEMO-RPT1'],
            [
                'vehicle_id' => $v3->id,
                'type' => 'flat_tire',
                'severity' => 'low',
                'status' => 'resolved',
                'description' => 'Ban bocor di Tol Cipularang KM 84, sudah ditangani.',
                'reported_by' => $owner->id,
                'resolved_at' => now()->subDays(6),
            ]
        );

        if (! VehicleAlert::where('vehicle_id', $v3->id)->where('message', 'Demo Overspeed 118 km/h Tol Cipularang')->exists()) {
            VehicleAlert::create([
                'vehicle_id' => $v3->id,
                'type' => 'overspeed',
                'severity' => 'warning',
                'message' => 'Demo Overspeed 118 km/h Tol Cipularang',
            ]);
        }
    }
}
