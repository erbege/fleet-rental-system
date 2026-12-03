<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vehicle_incidents', function (Blueprint $table) {
            $table->id();
            $table->string('incident_code', 50)->unique();
            $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
            $table->foreignId('rental_id')->nullable()->constrained('rentals')->nullOnDelete();
            $table->string('type', 30); // breakdown, accident, flat_tire, towing
            $table->string('severity', 20)->default('medium'); // low, medium, high, critical
            $table->string('status', 30)->default('reported'); // reported, rescue_dispatched, vehicle_swapped, towed_to_garage, resolved
            $table->decimal('latitude', 10, 8)->nullable();
            $table->decimal('longitude', 11, 8)->nullable();
            $table->text('description');
            $table->json('evidence_photos')->nullable();
            $table->string('insurance_claim_number', 80)->nullable();
            $table->foreignId('reported_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('assigned_officer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['vehicle_id', 'status']);
        });

        // Extend vehicle_alerts.type to support unexpected_stop & low_battery
        if (DB::getDriverName() === 'sqlite') {
            Schema::create('vehicle_alerts_tmp', function (Blueprint $table) {
                $table->id();
                $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
                $table->string('type', 40);
                $table->string('severity', 20)->default('warning');
                $table->string('message');
                $table->json('metadata')->nullable();
                $table->timestamp('resolved_at')->nullable();
                $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['vehicle_id', 'type', 'resolved_at']);
            });

            DB::statement('INSERT INTO vehicle_alerts_tmp SELECT * FROM vehicle_alerts');
            Schema::drop('vehicle_alerts');
            Schema::rename('vehicle_alerts_tmp', 'vehicle_alerts');
        } elseif (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE vehicle_alerts DROP CONSTRAINT IF EXISTS vehicle_alerts_type_check');
            DB::statement('ALTER TABLE vehicle_alerts ALTER COLUMN type TYPE VARCHAR(40)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('vehicle_incidents');
    }
};
