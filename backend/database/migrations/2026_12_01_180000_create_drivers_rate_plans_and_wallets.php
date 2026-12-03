<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('drivers', function (Blueprint $table) {
            $table->id();
            $table->string('driver_code', 30)->unique();
            $table->string('name', 100);
            $table->string('phone_masked', 25);
            $table->text('phone_encrypted');
            $table->text('license_number_encrypted');
            $table->string('license_type', 20)->default('SIM A');
            $table->enum('employment_type', ['permanent', 'freelance'])->default('permanent');
            $table->enum('pay_cycle', ['monthly', 'weekly', 'per_trip'])->default('monthly');
            $table->decimal('base_salary', 15, 2)->default(0);
            $table->decimal('trip_rate_daily', 15, 2)->default(0);
            $table->decimal('trip_rate_hourly', 15, 2)->default(0);
            $table->decimal('overtime_rate_per_hour', 15, 2)->default(0);
            $table->text('bank_account_info_encrypted')->nullable();
            $table->enum('status', ['available', 'on_duty', 'on_leave', 'inactive'])->default('available');
            $table->timestamps();

            $table->index(['employment_type', 'status']);
        });

        Schema::create('vehicle_rate_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('vehicle_id')->unique()->constrained('vehicles')->cascadeOnDelete();
            $table->decimal('hourly_rate', 15, 2)->default(0);
            $table->decimal('half_day_rate', 15, 2)->default(0);
            $table->decimal('daily_rate', 15, 2)->default(0);
            $table->decimal('weekly_rate', 15, 2)->default(0);
            $table->decimal('monthly_rate', 15, 2)->default(0);
            $table->decimal('yearly_rate', 15, 2)->default(0);
            $table->decimal('overtime_rate_per_hour', 15, 2)->default(0);
            $table->decimal('driver_daily_surcharge', 15, 2)->default(150000);
            $table->decimal('all_in_daily_surcharge', 15, 2)->default(250000);
            $table->unsignedInteger('min_duration_hours')->default(6);
            $table->timestamps();
        });

        Schema::create('operational_wallets', function (Blueprint $table) {
            $table->id();
            $table->string('wallet_code', 40)->unique();
            $table->enum('type', ['cash_box', 'e_toll_card', 'mypertamina']);
            $table->string('name', 100);
            $table->string('card_or_account_number', 60)->nullable();
            $table->foreignId('vehicle_id')->nullable()->constrained('vehicles')->nullOnDelete();
            $table->decimal('current_balance', 15, 2)->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('wallet_topups', function (Blueprint $table) {
            $table->id();
            $table->foreignId('wallet_id')->constrained('operational_wallets')->cascadeOnDelete();
            $table->decimal('amount', 15, 2);
            $table->string('source_account', 100)->nullable();
            $table->string('idempotency_key', 100)->nullable()->unique();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wallet_topups');
        Schema::dropIfExists('operational_wallets');
        Schema::dropIfExists('vehicle_rate_plans');
        Schema::dropIfExists('drivers');
    }
};
