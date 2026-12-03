<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->foreignId('pickup_garage_id')
                ->nullable()
                ->after('vehicle_id')
                ->constrained('garages')
                ->nullOnDelete();
            $table->unsignedInteger('receipt_print_count')->default(0)->after('with_driver');
        });
    }

    public function down(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropConstrainedForeignId('pickup_garage_id');
            $table->dropColumn('receipt_print_count');
        });
    }
};
