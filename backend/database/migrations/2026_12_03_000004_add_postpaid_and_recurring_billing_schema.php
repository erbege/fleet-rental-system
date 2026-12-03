<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->boolean('auto_monthly_billing')->default(false)->after('billing_cycle');
            $table->string('monthly_billing_timing', 20)->default('advance')->after('auto_monthly_billing');
            $table->unsignedSmallInteger('billing_anchor_day')->nullable()->after('monthly_billing_timing');
            $table->unsignedSmallInteger('billing_total_periods')->default(1)->after('billing_anchor_day');
            $table->unsignedSmallInteger('billing_issued_periods')->default(0)->after('billing_total_periods');
            $table->decimal('monthly_recurring_amount', 15, 2)->default(0.00)->after('billing_issued_periods');
            $table->timestamp('next_billing_at')->nullable()->after('monthly_recurring_amount');

            $table->index(['status', 'auto_monthly_billing', 'next_billing_at'], 'rentals_auto_billing_due_idx');
            $table->index(['status', 'billing_cycle', 'created_at'], 'rentals_reporting_cycle_idx');
            $table->index(['actual_return_date'], 'rentals_actual_return_idx');
        });

        Schema::table('rental_invoices', function (Blueprint $table) {
            $table->string('invoice_type', 30)->default('standard')->after('rental_id');
            $table->unsignedSmallInteger('period_sequence')->nullable()->after('invoice_type');
            $table->string('payment_method', 30)->nullable()->after('paid_at');
            $table->string('payment_reference', 100)->nullable()->after('payment_method');
            $table->boolean('is_auto_generated')->default(false)->after('payment_reference');

            $table->unique(['rental_id', 'period_sequence'], 'rental_invoices_period_unique');
            $table->index(['status', 'due_date', 'invoice_type'], 'rental_invoices_aging_idx');
        });

        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->foreignId('invoice_id')
                ->nullable()
                ->after('rental_id')
                ->constrained('rental_invoices')
                ->nullOnDelete();

            $table->index(['invoice_id', 'payment_status'], 'fin_tx_invoice_payment_idx');
        });

        Schema::table('company_settings', function (Blueprint $table) {
            $table->boolean('allow_retail_postpaid')->default(true)->after('forfeit_deposit_on_cancel');
            $table->boolean('postpaid_requires_deposit')->default(true)->after('allow_retail_postpaid');
            $table->unsignedSmallInteger('default_invoice_due_days')->default(7)->after('postpaid_requires_deposit');
        });

        Schema::table('vehicle_status_logs', function (Blueprint $table) {
            $table->index(['vehicle_id', 'created_at'], 'vehicle_status_logs_timeline_idx');
        });
    }

    public function down(): void
    {
        Schema::table('vehicle_status_logs', function (Blueprint $table) {
            $table->dropIndex('vehicle_status_logs_timeline_idx');
        });

        Schema::table('company_settings', function (Blueprint $table) {
            $table->dropColumn([
                'allow_retail_postpaid',
                'postpaid_requires_deposit',
                'default_invoice_due_days',
            ]);
        });

        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->dropIndex('fin_tx_invoice_payment_idx');
            $table->dropConstrainedForeignId('invoice_id');
        });

        Schema::table('rental_invoices', function (Blueprint $table) {
            $table->dropIndex('rental_invoices_aging_idx');
            $table->dropUnique('rental_invoices_period_unique');
            $table->dropColumn([
                'invoice_type',
                'period_sequence',
                'payment_method',
                'payment_reference',
                'is_auto_generated',
            ]);
        });

        Schema::table('rentals', function (Blueprint $table) {
            $table->dropIndex('rentals_actual_return_idx');
            $table->dropIndex('rentals_reporting_cycle_idx');
            $table->dropIndex('rentals_auto_billing_due_idx');
            $table->dropColumn([
                'auto_monthly_billing',
                'monthly_billing_timing',
                'billing_anchor_day',
                'billing_total_periods',
                'billing_issued_periods',
                'monthly_recurring_amount',
                'next_billing_at',
            ]);
        });
    }
};
