<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->foreignId('driver_id')
                ->nullable()
                ->after('pickup_garage_id')
                ->constrained('drivers')
                ->nullOnDelete();
            $table->foreignId('return_garage_id')
                ->nullable()
                ->after('driver_id')
                ->constrained('garages')
                ->nullOnDelete();
            $table->string('driver_mode', 20)->default('self_drive')->after('with_driver');
            $table->string('service_package', 30)->default('standard')->after('driver_mode');
            $table->string('duration_unit', 20)->default('daily')->after('service_package');
            $table->unsignedInteger('duration_value')->default(1)->after('duration_unit');
            $table->string('billing_cycle', 20)->default('prepaid')->after('duration_value');
            $table->string('corporate_reference', 100)->nullable()->after('billing_cycle');
            $table->text('route_notes')->nullable()->after('corporate_reference');

            $table->index(['service_package', 'duration_unit']);
        });

        Schema::create('rental_line_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->string('item_type', 40);
            $table->string('description', 160);
            $table->decimal('qty', 10, 2)->default(1);
            $table->string('unit', 20)->default('unit');
            $table->decimal('unit_price', 15, 2)->default(0);
            $table->decimal('subtotal', 15, 2)->default(0);
            $table->timestamps();
        });

        Schema::create('rental_invoices', function (Blueprint $table) {
            $table->id();
            $table->string('invoice_number', 50)->unique();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->timestamp('billing_period_start')->nullable();
            $table->timestamp('billing_period_end')->nullable();
            $table->timestamp('due_date')->nullable();
            $table->decimal('subtotal', 15, 2)->default(0);
            $table->decimal('tax_amount', 15, 2)->default(0);
            $table->decimal('total_amount', 15, 2)->default(0);
            $table->decimal('paid_amount', 15, 2)->default(0);
            $table->string('status', 20)->default('paid');
            $table->timestamp('paid_at')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['status', 'due_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rental_invoices');
        Schema::dropIfExists('rental_line_items');

        Schema::table('rentals', function (Blueprint $table) {
            $table->dropIndex(['service_package', 'duration_unit']);
            $table->dropConstrainedForeignId('driver_id');
            $table->dropConstrainedForeignId('return_garage_id');
            $table->dropColumn([
                'driver_mode',
                'service_package',
                'duration_unit',
                'duration_value',
                'billing_cycle',
                'corporate_reference',
                'route_notes',
            ]);
        });
    }
};
