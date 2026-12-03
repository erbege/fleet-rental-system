<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('rentals', function (Blueprint $table) {
            $table->id();
            $table->string('rental_code', 50)->unique();
            $table->foreignId('vehicle_id')->constrained('vehicles');
            $table->string('customer_name', 100);
            $table->string('customer_phone_masked', 20);
            $table->text('customer_phone_encrypted');
            $table->text('identity_card_number_encrypted');
            $table->text('driver_license_encrypted')->nullable();
            $table->timestamp('start_date');
            $table->timestamp('end_date');
            $table->timestamp('actual_return_date')->nullable();
            $table->enum('status', ['draft', 'active', 'overdue', 'completed', 'cancelled'])->default('active');
            $table->decimal('total_amount', 15, 2)->default(0.00);
            $table->decimal('deposit_amount', 15, 2)->default(0.00);
            $table->enum('deposit_status', ['held', 'applied', 'refunded'])->default('held');
            $table->boolean('with_driver')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rentals');
    }
};
