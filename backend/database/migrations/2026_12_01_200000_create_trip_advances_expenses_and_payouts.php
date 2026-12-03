<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('driver_trip_advances', function (Blueprint $table) {
            $table->id();
            $table->string('advance_code', 40)->unique();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->foreignId('driver_id')->constrained('drivers')->cascadeOnDelete();
            $table->foreignId('cash_wallet_id')->nullable()->constrained('operational_wallets')->nullOnDelete();
            $table->foreignId('etoll_wallet_id')->nullable()->constrained('operational_wallets')->nullOnDelete();
            $table->foreignId('fuel_wallet_id')->nullable()->constrained('operational_wallets')->nullOnDelete();
            $table->unsignedInteger('estimated_distance_km')->default(0);
            $table->string('route_summary', 255)->nullable();
            $table->decimal('cash_advance_amount', 15, 2)->default(0);
            $table->decimal('etoll_allocated_amount', 15, 2)->default(0);
            $table->decimal('fuel_allocated_amount', 15, 2)->default(0);
            $table->decimal('total_cash_spent', 15, 2)->default(0);
            $table->decimal('total_etoll_spent', 15, 2)->default(0);
            $table->decimal('total_fuel_spent', 15, 2)->default(0);
            $table->decimal('cash_returned_amount', 15, 2)->default(0);
            $table->decimal('cash_reimbursed_amount', 15, 2)->default(0);
            $table->string('status', 20)->default('issued'); // issued, in_progress, settled
            $table->string('idempotency_key', 100)->nullable()->unique();
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('settled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('settled_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['rental_id', 'driver_id', 'status']);
        });

        Schema::create('driver_trip_expenses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('trip_advance_id')->constrained('driver_trip_advances')->cascadeOnDelete();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->foreignId('driver_id')->constrained('drivers')->cascadeOnDelete();
            $table->string('category', 30); // toll, parking, fuel, driver_meal, lodging, other
            $table->string('payment_instrument', 30); // cash_advance, e_toll, mypertamina, driver_personal
            $table->foreignId('wallet_id')->nullable()->constrained('operational_wallets')->nullOnDelete();
            $table->decimal('amount', 15, 2);
            $table->string('receipt_reference', 100)->nullable();
            $table->string('notes', 255)->nullable();
            $table->timestamp('incurred_at');
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('driver_payouts', function (Blueprint $table) {
            $table->id();
            $table->string('payout_code', 40)->unique();
            $table->foreignId('driver_id')->constrained('drivers')->cascadeOnDelete();
            $table->foreignId('rental_id')->nullable()->constrained('rentals')->nullOnDelete();
            $table->string('payout_type', 20); // monthly_salary, weekly_salary, per_trip
            $table->timestamp('period_start')->nullable();
            $table->timestamp('period_end')->nullable();
            $table->decimal('base_amount', 15, 2)->default(0);
            $table->decimal('overtime_hours', 8, 2)->default(0);
            $table->decimal('overtime_amount', 15, 2)->default(0);
            $table->decimal('bonus_amount', 15, 2)->default(0);
            $table->decimal('reimbursement_amount', 15, 2)->default(0);
            $table->decimal('deductions_amount', 15, 2)->default(0);
            $table->decimal('net_payout', 15, 2)->default(0);
            $table->string('status', 20)->default('pending'); // pending, approved, paid
            $table->timestamp('paid_at')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['driver_id', 'payout_type', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('driver_payouts');
        Schema::dropIfExists('driver_trip_expenses');
        Schema::dropIfExists('driver_trip_advances');
    }
};
