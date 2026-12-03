<?php

use App\Models\User;
use App\Support\PermissionCatalog;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_status_check');
            DB::statement('ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_deposit_status_check');
            DB::statement("ALTER TABLE rentals ALTER COLUMN status TYPE VARCHAR(30), ALTER COLUMN status SET DEFAULT 'active'");
            DB::statement("ALTER TABLE rentals ALTER COLUMN deposit_status TYPE VARCHAR(30), ALTER COLUMN deposit_status SET DEFAULT 'held'");
            DB::statement("ALTER TABLE rentals ADD CONSTRAINT rentals_status_check CHECK (status IN ('draft','reserved','active','overdue','completed','cancelled'))");
            DB::statement("ALTER TABLE rentals ADD CONSTRAINT rentals_deposit_status_check CHECK (deposit_status IN ('held','partial_refund','applied','refunded','forfeited'))");
        } else {
            Schema::table('rentals', function (Blueprint $table) {
                $table->string('status', 30)->default('active')->change();
                $table->string('deposit_status', 30)->default('held')->change();
            });
        }

        Schema::table('rentals', function (Blueprint $table) {
            $table->decimal('deposit_applied_amount', 15, 2)->default(0.00);
            $table->decimal('deposit_refunded_amount', 15, 2)->default(0.00);
            $table->decimal('deposit_forfeited_amount', 15, 2)->default(0.00);
            $table->timestamp('deposit_reconciled_at')->nullable();
            $table->foreignId('deposit_reconciled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->index(['vehicle_id', 'status', 'start_date', 'end_date'], 'rentals_schedule_slot_idx');
        });

        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->boolean('is_escrow')->default(false);
            $table->index(['is_escrow', 'approval_status', 'payment_status'], 'fin_tx_escrow_status_idx');
        });

        Schema::table('company_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('min_turnaround_hours')->default(3);
            $table->unsignedSmallInteger('booking_grace_hours')->default(2);
            $table->boolean('require_booking_deposit')->default(true);
            $table->boolean('forfeit_deposit_on_cancel')->default(true);
        });

        Schema::create('deposit_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('rental_id')->constrained('rentals')->cascadeOnDelete();
            $table->string('movement_type', 30); // received | applied | refunded | forfeited
            $table->decimal('amount', 15, 2);
            $table->string('payment_method', 30)->default('cash'); // cash | bank_transfer | qris
            $table->string('reference_number', 100)->nullable();
            $table->string('proof_photo_url', 500)->nullable();
            $table->foreignId('financial_transaction_id')->nullable()->constrained('financial_transactions')->nullOnDelete();
            $table->string('notes', 500)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['rental_id', 'movement_type'], 'deposit_movements_rental_type_idx');
        });

        PermissionCatalog::ensurePermissionsExist();
        $perm = Permission::where('name', 'finance.reconcile_deposit')->where('guard_name', 'web')->first();
        if ($perm) {
            foreach ([User::ROLE_OWNER, User::ROLE_FINANCE, User::ROLE_FLEET_MANAGER] as $roleName) {
                $role = Role::where('name', $roleName)->where('guard_name', 'web')->first();
                if ($role && ! $role->hasPermissionTo($perm)) {
                    $role->givePermissionTo($perm);
                }
            }
        }

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Cache::forget('admin_roles_bundle');
        Cache::forget('company_settings_bundle');
    }

    public function down(): void
    {
        Schema::dropIfExists('deposit_movements');

        Schema::table('company_settings', function (Blueprint $table) {
            $table->dropColumn([
                'min_turnaround_hours',
                'booking_grace_hours',
                'require_booking_deposit',
                'forfeit_deposit_on_cancel',
            ]);
        });

        Schema::table('financial_transactions', function (Blueprint $table) {
            $table->dropIndex('fin_tx_escrow_status_idx');
            $table->dropColumn('is_escrow');
        });

        Schema::table('rentals', function (Blueprint $table) {
            $table->dropIndex('rentals_schedule_slot_idx');
            $table->dropConstrainedForeignId('deposit_reconciled_by');
            $table->dropColumn([
                'deposit_applied_amount',
                'deposit_refunded_amount',
                'deposit_forfeited_amount',
                'deposit_reconciled_at',
            ]);
        });
    }
};
