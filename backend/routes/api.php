<?php

use App\Http\Controllers\Api\V1\AdminController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DriverController;
use App\Http\Controllers\Api\V1\DriverPayoutController;
use App\Http\Controllers\Api\V1\EngineCutOffController;
use App\Http\Controllers\Api\V1\FinanceController;
use App\Http\Controllers\Api\V1\GarageMaintenanceController;
use App\Http\Controllers\Api\V1\IncidentController;
use App\Http\Controllers\Api\V1\MasterOpsController;
use App\Http\Controllers\Api\V1\OfflineSyncController;
use App\Http\Controllers\Api\V1\OperationalWalletController;
use App\Http\Controllers\Api\V1\RatePlanController;
use App\Http\Controllers\Api\V1\RentalController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\TelemetryController;
use App\Http\Controllers\Api\V1\TripAdvanceController;
use App\Http\Controllers\Api\V1\UploadController;
use App\Http\Controllers\Api\V1\VehicleController;
use Illuminate\Support\Facades\Route;
use Spatie\Activitylog\Models\Activity;

Route::prefix('v1')->group(function () {
    // Public auth
    Route::post('/auth/login', [AuthController::class, 'login']);
    Route::get('/uploads/{folder}/{filename}', [UploadController::class, 'show']);

    // Internal GPS hardware listener ingest endpoint (should be protected by internal network/API key in prod)
    Route::post('/telemetry/gps', [TelemetryController::class, 'ingest']);

    Route::middleware('auth:sanctum')->group(function () {
        Route::post('/uploads/image', [UploadController::class, 'uploadImage']);
        Route::get('/dashboard/bootstrap', [DashboardController::class, 'bootstrap']);
        Route::get('/telemetry/tick', [DashboardController::class, 'telemetryTick']);
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::put('/auth/profile', [AuthController::class, 'updateProfile']);
        Route::put('/auth/password', [AuthController::class, 'updatePassword']);
        Route::get('/settings', [AdminController::class, 'getSettings']);

        // Fleet & Inventory
        Route::middleware('permission:vehicles.manage')->group(function () {
            Route::get('/vehicles/archived', [VehicleController::class, 'archived']);
            Route::post('/vehicles/{vehicle}/restore', [VehicleController::class, 'restore']);
            Route::post('/vehicles', [VehicleController::class, 'store']);
            Route::patch('/vehicles/{vehicle}', [VehicleController::class, 'update']);
            Route::delete('/vehicles/{vehicle}', [VehicleController::class, 'destroy']);
        });
        Route::middleware('permission:vehicles.cutoff')->group(function () {
            Route::post('/vehicles/{vehicle}/engine-cutoff', [EngineCutOffController::class, 'cutOff']);
            Route::post('/vehicles/{vehicle}/engine-restore', [EngineCutOffController::class, 'restore']);
        });
        Route::middleware('permission:geofences.manage')->group(function () {
            Route::get('/geofences', [TelemetryController::class, 'geofences']);
            Route::post('/geofences', [TelemetryController::class, 'storeGeofence']);
            Route::patch('/geofences/{geofence}', [TelemetryController::class, 'updateGeofence']);
            Route::delete('/geofences/{geofence}', [TelemetryController::class, 'deleteGeofence']);
        });
        Route::get('/vehicles', [VehicleController::class, 'index']);
        Route::get('/vehicles/{vehicle}', [VehicleController::class, 'show']);
        Route::middleware('permission:vehicles.transition')->group(function () {
            Route::post('/vehicles/{vehicle}/status', [VehicleController::class, 'transitionStatus']);
            Route::post('/vehicles/{vehicle}/checkpoints', [VehicleController::class, 'logCheckpoint']);
        });

        // Live GPS & Alerts
        Route::get('/telemetry/live', [TelemetryController::class, 'livePositions']);
        Route::get('/vehicles/{vehicle}/route', [TelemetryController::class, 'routeHistory']);
        Route::get('/alerts', [TelemetryController::class, 'alerts']);
        Route::middleware('permission:alerts.resolve')->group(function () {
            Route::post('/alerts/{alert}/resolve', [TelemetryController::class, 'resolveAlert']);
        });

        // Incidents & Roadside Assistance
        Route::get('/incidents', [IncidentController::class, 'index']);
        Route::post('/incidents', [IncidentController::class, 'store']);
        Route::middleware('permission:incidents.manage')->group(function () {
            Route::patch('/incidents/{incident}', [IncidentController::class, 'updateStatus']);
        });

        // Drivers, Rate Plans & Operational Wallets (Tahap 1 Multi-Service)
        Route::middleware('permission:master_ops.view')->group(function () {
            Route::get('/master-ops/bootstrap', [MasterOpsController::class, 'bootstrap']);
        });
        Route::get('/drivers', [DriverController::class, 'index']);
        Route::middleware('permission:drivers.manage')->group(function () {
            Route::get('/drivers/archived', [DriverController::class, 'archived']);
            Route::post('/drivers/{driver}/restore', [DriverController::class, 'restore']);
            Route::post('/drivers', [DriverController::class, 'store']);
            Route::patch('/drivers/{driver}', [DriverController::class, 'update']);
            Route::delete('/drivers/{driver}', [DriverController::class, 'destroy']);
        });

        Route::get('/rate-plans', [RatePlanController::class, 'index']);
        Route::middleware('permission:rate_plans.manage')->group(function () {
            Route::put('/vehicles/{vehicle}/rate-plan', [RatePlanController::class, 'upsert']);
        });

        Route::middleware('permission:wallets.view')->group(function () {
            Route::get('/wallets', [OperationalWalletController::class, 'index']);
        });
        Route::middleware('permission:wallets.manage')->group(function () {
            Route::post('/wallets', [OperationalWalletController::class, 'store']);
            Route::patch('/wallets/{wallet}', [OperationalWalletController::class, 'update']);
            Route::post('/wallets/{wallet}/topup', [OperationalWalletController::class, 'topUp']);
        });
        Route::middleware('permission:trip_advances.manage')->group(function () {
            Route::get('/trip-advances', [TripAdvanceController::class, 'index']);
            Route::post('/trip-advances', [TripAdvanceController::class, 'store']);
            Route::post('/trip-advances/{advance}/expenses', [TripAdvanceController::class, 'recordExpense']);
        });
        Route::middleware('permission:trip_advances.settle')->group(function () {
            Route::post('/trip-advances/{advance}/settle', [TripAdvanceController::class, 'settle']);
        });
        Route::middleware('permission:payouts.view')->group(function () {
            Route::get('/drivers/payouts', [DriverPayoutController::class, 'index']);
        });
        Route::middleware('permission:payouts.generate_per_trip')->group(function () {
            Route::post('/drivers/payouts/per-trip', [DriverPayoutController::class, 'generatePerTrip']);
        });
        Route::middleware('permission:payouts.manage')->group(function () {
            Route::post('/drivers/payouts/periodic', [DriverPayoutController::class, 'generatePeriodic']);
            Route::post('/drivers/payouts/{payout}/pay', [DriverPayoutController::class, 'pay']);
        });

        // Rentals & Front Office Receipt Printing
        Route::middleware('permission:rentals.create')->group(function () {
            Route::get('/rentals/availability', [RentalController::class, 'availability']);
            Route::post('/rentals/calculate-quote', [RentalController::class, 'calculateQuote']);
            Route::post('/rentals', [RentalController::class, 'store']);
            Route::post('/invoices/{invoice}/pay', [RentalController::class, 'payInvoice']);
        });
        Route::middleware('permission:rentals.create|rentals.complete')->group(function () {
            Route::post('/rentals/{rental}/activate', [RentalController::class, 'activate']);
        });
        Route::get('/rentals', [RentalController::class, 'index']);
        Route::get('/rentals/{rental}', [RentalController::class, 'show']);
        Route::middleware('permission:rentals.print_receipt')->group(function () {
            Route::post('/rentals/{rental}/print-receipt', [RentalController::class, 'printReceipt']);
        });
        Route::middleware('permission:rentals.complete')->group(function () {
            Route::patch('/rentals/{rental}', [RentalController::class, 'update']);
            Route::post('/rentals/{rental}/cancel', [RentalController::class, 'cancel']);
            Route::post('/rentals/{rental}/complete', [RentalController::class, 'complete']);
            Route::post('/rentals/{rental}/swap-vehicle', [RentalController::class, 'swapVehicle']);
            Route::post('/rentals/{rental}/grace-period', [RentalController::class, 'applyGracePeriod']);
            Route::post('/rentals/{rental}/invoices', [RentalController::class, 'issueInvoice']);
        });
        Route::middleware('permission:rentals.complete|finance.verify')->group(function () {
            Route::post('/rentals/process-billing', [RentalController::class, 'processRecurringBilling']);
            Route::post('/rentals/{rental}/reconcile-deposit', [RentalController::class, 'reconcileDeposit']);
            Route::post('/rentals/{rental}/generate-next-invoice', [RentalController::class, 'generateNextInvoice']);
        });

        // Garage Inspections & Maintenance Work Orders
        Route::middleware('permission:vehicles.transition')->group(function () {
            Route::get('/garage/queue', [GarageMaintenanceController::class, 'queue']);
            Route::post('/garage/inspections', [GarageMaintenanceController::class, 'storeInspection']);
            Route::post('/garage/work-orders', [GarageMaintenanceController::class, 'storeWorkOrder']);
            Route::patch('/garage/work-orders/{workOrder}', [GarageMaintenanceController::class, 'updateWorkOrder']);
            Route::patch('/garage/work-orders/{workOrder}/status', [GarageMaintenanceController::class, 'updateWorkOrderStatus']);
            Route::get('/garage/vehicles/{vehicle}/audit-history', [GarageMaintenanceController::class, 'auditHistory']);
        });

        // Finance & Accounting
        Route::middleware('permission:finance.view')->group(function () {
            Route::get('/finance/transactions', [FinanceController::class, 'index']);
            Route::get('/finance/reports/profit-loss', [FinanceController::class, 'profitLossReport']);
            Route::get('/finance/vehicles/{vehicle}/audit', [FinanceController::class, 'vehicleAudit']);
            Route::get('/finance/deposits/reconciliation', [FinanceController::class, 'depositReconciliationQueue']);
        });
        Route::middleware('permission:finance.create')->group(function () {
            Route::post('/finance/transactions', [FinanceController::class, 'store']);
        });
        Route::middleware('permission:finance.request_adjustment')->group(function () {
            Route::post('/finance/transactions/{transaction}/request-adjustment', [FinanceController::class, 'requestAdjustment']);
        });
        Route::middleware('permission:finance.verify')->group(function () {
            Route::post('/finance/transactions/{transaction}/verify', [FinanceController::class, 'verifyPendingExpense']);
        });
        Route::middleware('permission:finance.export')->group(function () {
            Route::get('/finance/export', [FinanceController::class, 'exportReport']);
        });
        Route::middleware('permission:finance.approve_adjustment')->group(function () {
            Route::post('/finance/transactions/{transaction}/approve-adjustment', [FinanceController::class, 'approveAdjustment']);
        });
        Route::middleware('permission:finance.void')->group(function () {
            Route::post('/finance/transactions/{transaction}/void', [FinanceController::class, 'voidTransaction']);
        });

        // Dedicated Cross-Module Reporting & Business Insights
        Route::middleware('permission:reports.view')->group(function () {
            Route::get('/reports/executive', [ReportController::class, 'executive']);
            Route::get('/reports/fleet-utilization', [ReportController::class, 'fleetUtilization']);
            Route::get('/reports/receivables-escrow', [ReportController::class, 'receivablesEscrow']);
            Route::get('/reports/operations-risk', [ReportController::class, 'operationsRisk']);
        });
        Route::middleware('permission:reports.export')->group(function () {
            Route::get('/reports/export', [ReportController::class, 'export']);
        });

        // Audit Trail & Administration
        Route::middleware('permission:audit.view')->group(function () {
            Route::get('/activity-logs', [AuditLogController::class, 'index']);
        });
        Route::middleware('permission:settings.manage')->group(function () {
            Route::put('/admin/settings', [AdminController::class, 'updateSettings']);
            Route::get('/admin/garages/archived', [AdminController::class, 'archivedGarages']);
            Route::post('/admin/garages/{garage}/restore', [AdminController::class, 'restoreGarage']);
            Route::post('/admin/garages', [AdminController::class, 'storeGarage']);
            Route::patch('/admin/garages/{garage}', [AdminController::class, 'updateGarage']);
            Route::delete('/admin/garages/{garage}', [AdminController::class, 'deleteGarage']);
        });
        Route::middleware('permission:users.manage')->group(function () {
            Route::get('/admin/users/archived', [AdminController::class, 'archivedUsers']);
            Route::post('/admin/users/{user}/restore', [AdminController::class, 'restoreUser']);
            Route::get('/admin/users', [AdminController::class, 'listUsers']);
            Route::post('/admin/users', [AdminController::class, 'storeUser']);
            Route::patch('/admin/users/{user}', [AdminController::class, 'updateUser']);
            Route::patch('/admin/users/{user}/role', [AdminController::class, 'updateUserRole']);
            Route::delete('/admin/users/{user}', [AdminController::class, 'deleteUser']);
        });
        Route::middleware('permission:roles.manage')->group(function () {
            Route::get('/admin/roles', [AdminController::class, 'listRoles']);
            Route::post('/admin/roles', [AdminController::class, 'storeRole']);
            Route::patch('/admin/roles/{role}/permissions', [AdminController::class, 'updateRolePermissions']);
            Route::delete('/admin/roles/{role}', [AdminController::class, 'deleteRole']);
        });

        // Offline-First Batch Sync Engine
        Route::post('/sync/push', [OfflineSyncController::class, 'push']);
    });
});
