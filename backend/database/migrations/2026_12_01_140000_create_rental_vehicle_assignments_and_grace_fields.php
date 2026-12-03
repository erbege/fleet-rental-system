<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->timestamp('grace_until')->nullable()->after('actual_return_date');
            $table->string('delay_reason', 255)->nullable()->after('grace_until');
        });

        Schema::create('rental_vehicle_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->foreignId('vehicle_id')->constrained('vehicles');
            $table->foreignId('incident_id')->nullable()->constrained('vehicle_incidents')->nullOnDelete();
            $table->timestamp('assigned_from');
            $table->timestamp('assigned_to')->nullable();
            $table->string('swap_reason', 500)->nullable();
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['rental_id', 'assigned_to']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rental_vehicle_assignments');
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropColumn(['grace_until', 'delay_reason']);
        });
    }
};
