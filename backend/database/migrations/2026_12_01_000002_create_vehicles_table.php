<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vehicles', function (Blueprint $table) {
            $table->id();
            $table->string('plate_number', 20)->unique();
            $table->string('brand', 50);
            $table->string('model', 50);
            $table->integer('year');
            $table->enum('transmission', ['manual', 'automatic'])->default('automatic');
            $table->string('color', 30)->nullable();
            $table->string('chassis_number', 50)->nullable();
            $table->string('engine_number', 50)->nullable();
            $table->date('stnk_expiry_date')->nullable();
            $table->unsignedInteger('last_odometer')->default(0);
            $table->decimal('daily_rate', 15, 2)->default(0);
            $table->string('device_imei', 50)->nullable()->unique();
            $table->string('backup_device_imei', 50)->nullable();
            $table->enum('status', ['available', 'rented', 'in_garage'])->default('available');
            $table->decimal('last_latitude', 10, 8)->nullable();
            $table->decimal('last_longitude', 11, 8)->nullable();
            $table->decimal('last_speed_kmh', 5, 2)->default(0.00);
            $table->timestamp('last_seen_at')->nullable();
            $table->boolean('engine_cut_off_active')->default(false);
            $table->enum('engine_cut_off_mode', ['none', 'arm_standby', 'immediate'])->default('none');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('vehicles');
    }
};
