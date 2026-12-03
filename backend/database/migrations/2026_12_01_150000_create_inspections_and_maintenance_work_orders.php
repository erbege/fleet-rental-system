<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vehicle_inspections', function (Blueprint $table) {
            $table->id();
            $table->string('inspection_code', 50)->unique();
            $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
            $table->foreignId('rental_id')->nullable()->constrained('rentals')->nullOnDelete();
            $table->foreignId('inspector_id')->constrained('users');
            $table->string('type', 30)->default('post_rental'); // pre_rental, post_rental, periodic
            $table->unsignedInteger('odometer')->default(0);
            $table->unsignedTinyInteger('fuel_level_percent')->default(100);
            $table->boolean('exterior_ok')->default(true);
            $table->boolean('interior_ok')->default(true);
            $table->boolean('tires_ok')->default(true);
            $table->boolean('lights_ok')->default(true);
            $table->string('result', 20)->default('pass'); // pass, needs_repair
            $table->text('notes')->nullable();
            $table->json('photos')->nullable();
            $table->timestamps();

            $table->index(['vehicle_id', 'created_at']);
        });

        Schema::create('maintenance_work_orders', function (Blueprint $table) {
            $table->id();
            $table->string('work_order_code', 50)->unique();
            $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
            $table->foreignId('inspection_id')->nullable()->constrained('vehicle_inspections')->nullOnDelete();
            $table->foreignId('incident_id')->nullable()->constrained('vehicle_incidents')->nullOnDelete();
            $table->string('type', 30)->default('routine_service'); // routine_service, repair, incident_repair, towing
            $table->string('title', 150);
            $table->text('description')->nullable();
            $table->string('vendor_name', 100)->nullable();
            $table->decimal('estimated_cost', 15, 2)->default(0.00);
            $table->decimal('actual_cost', 15, 2)->nullable();
            $table->string('receipt_photo', 500)->nullable();
            $table->string('status', 20)->default('open'); // open, in_progress, completed, cancelled
            $table->foreignId('created_by')->constrained('users');
            $table->foreignId('completed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['vehicle_id', 'status']);
        });

        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->foreignId('work_order_id')
                ->nullable()
                ->after('rental_id')
                ->constrained('maintenance_work_orders')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('work_order_id');
        });
        Schema::dropIfExists('maintenance_work_orders');
        Schema::dropIfExists('vehicle_inspections');
    }
};
