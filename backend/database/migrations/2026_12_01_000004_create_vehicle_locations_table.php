<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vehicle_locations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
            $table->string('device_imei', 50);
            $table->decimal('latitude', 10, 8);
            $table->decimal('longitude', 11, 8);
            $table->decimal('speed_kmh', 5, 2)->default(0.00);
            $table->integer('heading')->nullable();
            $table->boolean('ignition')->default(false);
            $table->decimal('battery_voltage', 4, 2)->nullable();
            $table->boolean('power_cut')->default(false);
            $table->timestamp('recorded_at');
            $table->timestamps();

            $table->index(['vehicle_id', 'recorded_at']);
        });

        // PostGIS spatial column & GIST index when running on PostgreSQL / Supabase
        if (DB::getDriverName() === 'pgsql') {
            try {
                DB::statement('CREATE EXTENSION IF NOT EXISTS postgis');
            } catch (\Throwable) {
                // Supabase may place postgis in `extensions` schema or require dashboard activation
            }

            $geoType = DB::selectOne(
                "SELECT n.nspname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'geography' LIMIT 1"
            );

            if ($geoType) {
                $schema = $geoType->nspname;
                DB::statement("ALTER TABLE vehicle_locations ADD COLUMN IF NOT EXISTS location {$schema}.geography(Point, 4326)");
                DB::statement('CREATE INDEX IF NOT EXISTS idx_vehicle_locations_spatial ON vehicle_locations USING GIST(location)');
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('vehicle_locations');
    }
};
