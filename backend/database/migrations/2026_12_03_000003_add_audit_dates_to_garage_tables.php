<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('vehicle_inspections', function (Blueprint $table) {
            $table->timestamp('inspected_at')->nullable()->after('result');
        });

        Schema::table('maintenance_work_orders', function (Blueprint $table) {
            $table->timestamp('work_date')->nullable()->after('status');
            $table->timestamp('started_at')->nullable()->after('work_date');
        });
    }

    public function down(): void
    {
        Schema::table('vehicle_inspections', function (Blueprint $table) {
            $table->dropColumn('inspected_at');
        });

        Schema::table('maintenance_work_orders', function (Blueprint $table) {
            $table->dropColumn(['work_date', 'started_at']);
        });
    }
};
