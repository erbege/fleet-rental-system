<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('company_settings', function (Blueprint $table) {
            $table->id();
            $table->string('company_name', 120);
            $table->string('company_tagline', 150)->nullable();
            $table->text('company_address')->nullable();
            $table->string('company_phone', 40)->nullable();
            $table->string('company_email', 100)->nullable();
            $table->string('company_npwp', 50)->nullable();
            $table->text('receipt_footer_note')->nullable();
            $table->decimal('default_deposit_amount', 15, 2)->default(500000);
            $table->timestamps();
        });

        Schema::create('garages', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();
            $table->string('name', 100);
            $table->text('address')->nullable();
            $table->decimal('latitude', 10, 8);
            $table->decimal('longitude', 11, 8);
            $table->boolean('is_primary')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('garages');
        Schema::dropIfExists('company_settings');
    }
};
