<?php

namespace Database\Seeders;

use App\Models\CompanySetting;
use App\Models\Driver;
use App\Models\DriverPayout;
use App\Models\DriverTripAdvance;
use App\Models\DriverTripExpense;
use App\Models\FinancialTransaction;
use App\Models\Garage;
use App\Models\Geofence;
use App\Models\MaintenanceWorkOrder;
use App\Models\OperationalWallet;
use App\Models\Rental;
use App\Models\RentalInvoice;
use App\Models\RentalLineItem;
use App\Models\RentalVehicleAssignment;
use App\Models\SecurityAuditLog;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleAlert;
use App\Models\VehicleIncident;
use App\Models\VehicleInspection;
use App\Models\VehicleLocation;
use App\Models\VehicleRatePlan;
use App\Models\VehicleStatusLog;
use App\Services\DataMasker;
use App\Support\PermissionCatalog;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\PermissionRegistrar;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        PermissionCatalog::syncDefaults(overwriteCoreRoles: true);

        // 1. Users (All 5 RBAC Roles)
        $users = [
            ['name' => 'Bambang Prakoso (Owner)', 'email' => 'owner@fleet.local', 'role' => User::ROLE_OWNER],
            ['name' => 'Rina Kusuma (Fleet Manager)', 'email' => 'manager@fleet.local', 'role' => User::ROLE_FLEET_MANAGER],
            ['name' => 'Dimas Pratama (Finance)', 'email' => 'finance@fleet.local', 'role' => User::ROLE_FINANCE],
            ['name' => 'Agus Setiawan (Garage Staff)', 'email' => 'garage@fleet.local', 'role' => User::ROLE_GARAGE_STAFF],
            ['name' => 'Dedi Kurniawan (Field Officer)', 'email' => 'field@fleet.local', 'role' => User::ROLE_FIELD_OFFICER],
            ['name' => 'Sari Front Office (Kasir)', 'email' => 'frontoffice@fleet.local', 'role' => User::ROLE_FRONT_OFFICE],
        ];

        $userMap = [];
        foreach ($users as $u) {
            $user = User::updateOrCreate(
                ['email' => $u['email']],
                [
                    'name' => $u['name'],
                    'role' => $u['role'],
                    'password' => Hash::make('password123'),
                ]
            );
            $user->syncRoles([$u['role']]);
            $userMap[$u['role']] = $user;
        }

        $owner = $userMap[User::ROLE_OWNER];
        $manager = $userMap[User::ROLE_FLEET_MANAGER];
        $garage = $userMap[User::ROLE_GARAGE_STAFF];

        // 2. Vehicles (6 units across available, rented, in_garage, alert, and standby states)
        $vehiclesData = [
            [
                'plate_number' => 'B 1234 ABC',
                'brand' => 'Toyota',
                'model' => 'Innova Zenix 2.0 V',
                'year' => 2025,
                'transmission' => 'automatic',
                'color' => 'Putih',
                'chassis_number' => 'MHFXW43G8NJ098112',
                'engine_number' => 'M20A-882104',
                'stnk_expiry_date' => '2027-05-15',
                'last_odometer' => 12450,
                'daily_rate' => 750000,
                'device_imei' => '358899001122334',
                'backup_device_imei' => '867530900011221',
                'status' => Vehicle::STATUS_AVAILABLE,
                'last_latitude' => -6.2088,
                'last_longitude' => 106.8456,
                'last_speed_kmh' => 0,
                'last_seen_at' => now(),
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'none',
            ],
            [
                'plate_number' => 'B 5678 XYZ',
                'brand' => 'Honda',
                'model' => 'HR-V RS',
                'year' => 2024,
                'transmission' => 'automatic',
                'color' => 'Hitam',
                'chassis_number' => 'MHRRU5890RJ112233',
                'engine_number' => 'L15Z-441092',
                'stnk_expiry_date' => '2027-02-20',
                'last_odometer' => 24800,
                'daily_rate' => 650000,
                'device_imei' => '358899001122335',
                'backup_device_imei' => '867530900011222',
                'status' => Vehicle::STATUS_RENTED,
                'last_latitude' => -6.1754,
                'last_longitude' => 106.8272,
                'last_speed_kmh' => 42.5,
                'last_seen_at' => now(),
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'none',
            ],
            [
                'plate_number' => 'B 7781 QW',
                'brand' => 'Toyota',
                'model' => 'Avanza 1.5 G',
                'year' => 2024,
                'transmission' => 'manual',
                'color' => 'Silver',
                'chassis_number' => 'MHKM5FA3JRJ004411',
                'engine_number' => '2NR-993812',
                'stnk_expiry_date' => '2027-08-10',
                'last_odometer' => 31200,
                'daily_rate' => 450000,
                'device_imei' => '358899001122336',
                'backup_device_imei' => '867530900011223',
                'status' => Vehicle::STATUS_RENTED,
                'last_latitude' => -6.3210,
                'last_longitude' => 106.8850,
                'last_speed_kmh' => 0.0,
                'last_seen_at' => now()->subMinutes(2),
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'none',
            ],
            [
                'plate_number' => 'B 8821 PO',
                'brand' => 'Toyota',
                'model' => 'Fortuner 2.8 GR',
                'year' => 2024,
                'transmission' => 'automatic',
                'color' => 'Abu-abu',
                'chassis_number' => 'MHFGB8GS2R0556677',
                'engine_number' => '1GD-773201',
                'stnk_expiry_date' => '2027-11-01',
                'last_odometer' => 18900,
                'daily_rate' => 1200000,
                'device_imei' => '358899001122337',
                'backup_device_imei' => '867530900011224',
                'status' => Vehicle::STATUS_RENTED,
                'last_latitude' => -6.9175,
                'last_longitude' => 107.6191,
                'last_speed_kmh' => 64.0,
                'last_seen_at' => now(),
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'arm_standby',
            ],
            [
                'plate_number' => 'B 2314 TZY',
                'brand' => 'Honda',
                'model' => 'CR-V Turbo',
                'year' => 2023,
                'transmission' => 'automatic',
                'color' => 'Putih',
                'chassis_number' => 'MHRRW1880PJ334455',
                'engine_number' => 'L15B-662019',
                'stnk_expiry_date' => '2026-12-30',
                'last_odometer' => 41500,
                'daily_rate' => 950000,
                'device_imei' => '358899001122338',
                'backup_device_imei' => null,
                'status' => Vehicle::STATUS_RENTED,
                'last_latitude' => -6.2250,
                'last_longitude' => 106.8090,
                'last_speed_kmh' => 2.0,
                'last_seen_at' => now(),
                'engine_cut_off_active' => true,
                'engine_cut_off_mode' => 'immediate',
            ],
            [
                'plate_number' => 'B 9901 EZ',
                'brand' => 'Hyundai',
                'model' => 'Ioniq 5 Prime',
                'year' => 2025,
                'transmission' => 'automatic',
                'color' => 'Matte Silver',
                'chassis_number' => 'KMHKR81EEPU001199',
                'engine_number' => 'EM16-110293',
                'stnk_expiry_date' => '2028-01-18',
                'last_odometer' => 8400,
                'daily_rate' => 1350000,
                'device_imei' => '358899001122339',
                'backup_device_imei' => null,
                'status' => Vehicle::STATUS_IN_GARAGE,
                'last_latitude' => -6.2666,
                'last_longitude' => 106.8912,
                'last_speed_kmh' => 0.0,
                'last_seen_at' => now()->subMinutes(15),
                'engine_cut_off_active' => false,
                'engine_cut_off_mode' => 'none',
            ],
        ];

        $vehicles = [];
        foreach ($vehiclesData as $vData) {
            $vehicles[$vData['plate_number']] = Vehicle::updateOrCreate(
                ['plate_number' => $vData['plate_number']],
                $vData
            );
        }

        // 3. Geofences
        Geofence::updateOrCreate(
            ['name' => 'Jabodetabek Operational Zone'],
            [
                'center_lat' => -6.2088,
                'center_lng' => 106.8456,
                'radius_meters' => 50000,
                'is_active' => true,
            ]
        );
        Geofence::updateOrCreate(
            ['name' => 'Jakarta Core Enclave'],
            [
                'center_lat' => -6.2000,
                'center_lng' => 106.8300,
                'radius_meters' => 15000,
                'is_active' => true,
            ]
        );

        // 4. Route History (Breadcrumbs for Route Replay across multiple vehicles)
        $hrv = $vehicles['B 5678 XYZ'];
        $routeSeeds = [
            'B 5678 XYZ' => [
                [-6.2600, 106.8100, 28.0, 15, true, 13.4, false, 45],
                [-6.2450, 106.8150, 35.5, 18, true, 13.4, false, 40],
                [-6.2300, 106.8200, 48.0, 12, true, 13.5, false, 35],
                [-6.2150, 106.8220, 52.0, 10, true, 13.4, false, 20],
                [-6.1980, 106.8240, 39.0, 8, true, 13.3, false, 15],
                [-6.1850, 106.8260, 44.5, 14, true, 13.4, false, 10],
                [-6.1754, 106.8272, 42.5, 15, true, 13.4, false, 5],
            ],
            'B 8821 PO' => [
                [-6.2400, 106.8700, 55.0, 110, true, 13.6, false, 120],
                [-6.3500, 107.1200, 82.0, 125, true, 13.7, false, 95],
                [-6.5500, 107.3800, 76.0, 135, true, 13.6, false, 65],
                [-6.7800, 107.5100, 68.5, 140, true, 13.5, false, 35],
                [-6.9175, 107.6191, 64.0, 130, true, 13.5, false, 5],
            ],
            'B 7781 QW' => [
                [-6.2300, 106.8550, 40.0, 150, true, 12.8, false, 30],
                [-6.2750, 106.8700, 58.0, 160, true, 12.7, false, 20],
                [-6.3100, 106.8820, 18.0, 165, true, 12.2, false, 10],
                [-6.3210, 106.8850, 0.0, 165, false, 0.0, true, 2],
            ],
            'B 2314 TZY' => [
                [-6.2050, 106.8220, 32.0, 195, true, 12.6, false, 25],
                [-6.2180, 106.8140, 22.0, 200, true, 12.5, false, 15],
                [-6.2250, 106.8090, 2.0, 205, false, 12.4, false, 5],
            ],
        ];

        foreach ($routeSeeds as $plate => $points) {
            $v = $vehicles[$plate];
            if ($v->locations()->count() === 0) {
                foreach ($points as [$lat, $lng, $spd, $heading, $ign, $volt, $powerCut, $minsAgo]) {
                    VehicleLocation::create([
                        'vehicle_id' => $v->id,
                        'device_imei' => $v->device_imei,
                        'latitude' => $lat,
                        'longitude' => $lng,
                        'speed_kmh' => $spd,
                        'heading' => $heading,
                        'ignition' => $ign,
                        'battery_voltage' => $volt,
                        'power_cut' => $powerCut,
                        'recorded_at' => now()->subMinutes($minsAgo),
                    ]);
                }
            }
        }

        // 5. Status Logs (including offline-synced check-in sample)
        $ioniq = $vehicles['B 9901 EZ'];
        if ($ioniq->statusLogs()->count() === 0) {
            VehicleStatusLog::create([
                'vehicle_id' => $ioniq->id,
                'previous_status' => Vehicle::STATUS_RENTED,
                'new_status' => Vehicle::STATUS_IN_GARAGE,
                'notes' => 'Check-in offline di garasi basement Halim. Kondisi mulus, perlu cuci & cek ban.',
                'created_by' => $garage->id,
                'offline_sync_id' => 'b3c8f2a1-9a4e-4e78-90f1-112233445566',
                'client_timestamp' => now()->subHours(2),
            ]);
        }

        // 6. Active Alerts
        $avanza = $vehicles['B 7781 QW'];
        if ($avanza->alerts()->whereNull('resolved_at')->count() === 0) {
            VehicleAlert::create([
                'vehicle_id' => $avanza->id,
                'type' => 'tamper',
                'severity' => 'critical',
                'message' => 'Kabel daya GPS utama diputus (Power Cut) di area Tol Jagorawi!',
                'metadata' => ['device_imei' => $avanza->device_imei, 'battery_voltage' => 0.0],
            ]);
        }

        $fortuner = $vehicles['B 8821 PO'];
        if ($fortuner->alerts()->whereNull('resolved_at')->count() === 0) {
            VehicleAlert::create([
                'vehicle_id' => $fortuner->id,
                'type' => 'geofence_violation',
                'severity' => 'critical',
                'message' => 'Unit keluar dari batas wilayah Jabodetabek (terdeteksi di Bandung).',
                'metadata' => ['latitude' => -6.9175, 'longitude' => 107.6191],
            ]);
            VehicleAlert::create([
                'vehicle_id' => $fortuner->id,
                'type' => 'overdue',
                'severity' => 'warning',
                'message' => 'Keterlambatan pengembalian unit melewati batas kontrak (+2 jam).',
            ]);
        }

        // 7. Rentals (Active, Overdue, Completed)
        $rentalsData = [
            [
                'rental_code' => 'RNT-202612-0001',
                'vehicle_id' => $hrv->id,
                'customer_name' => 'Hendra Setiawan',
                'phone' => '081234567890',
                'ktp' => '3271012345670002',
                'sim' => '901234567890',
                'start_date' => now()->subDay(),
                'end_date' => now()->addDays(2),
                'status' => 'active',
                'total_amount' => 1950000,
                'deposit_amount' => 500000,
                'deposit_status' => 'held',
                'with_driver' => false,
            ],
            [
                'rental_code' => 'RNT-202612-0002',
                'vehicle_id' => $fortuner->id,
                'customer_name' => 'PT Mahakam Nusantara',
                'phone' => '081398761234',
                'ktp' => '3174098765430001',
                'sim' => '881122334455',
                'start_date' => now()->subDays(3),
                'end_date' => now()->subHours(2),
                'status' => 'overdue',
                'total_amount' => 3600000,
                'deposit_amount' => 1000000,
                'deposit_status' => 'held',
                'with_driver' => true,
            ],
            [
                'rental_code' => 'RNT-202611-0098',
                'vehicle_id' => $ioniq->id,
                'customer_name' => 'Siti Aminah',
                'phone' => '081122334455',
                'ktp' => '3275011122220004',
                'sim' => '772233445566',
                'start_date' => now()->subDays(5),
                'end_date' => now()->subDays(3),
                'actual_return_date' => now()->subDays(3),
                'status' => 'completed',
                'total_amount' => 2700000,
                'deposit_amount' => 1000000,
                'deposit_status' => 'refunded',
                'with_driver' => false,
            ],
        ];

        $rentalMap = [];
        foreach ($rentalsData as $r) {
            $rental = Rental::updateOrCreate(
                ['rental_code' => $r['rental_code']],
                [
                    'vehicle_id' => $r['vehicle_id'],
                    'customer_name' => $r['customer_name'],
                    'customer_phone_masked' => DataMasker::maskPhone($r['phone']),
                    'customer_phone_encrypted' => $r['phone'],
                    'identity_card_number_encrypted' => $r['ktp'],
                    'driver_license_encrypted' => $r['sim'],
                    'start_date' => $r['start_date'],
                    'end_date' => $r['end_date'],
                    'actual_return_date' => $r['actual_return_date'] ?? null,
                    'status' => $r['status'],
                    'total_amount' => $r['total_amount'],
                    'deposit_amount' => $r['deposit_amount'],
                    'deposit_status' => $r['deposit_status'],
                    'with_driver' => $r['with_driver'],
                    'created_by' => $manager->id,
                ]
            );
            $rentalMap[$r['rental_code']] = $rental;

            if ($rental->vehicleAssignments()->count() === 0) {
                RentalVehicleAssignment::create([
                    'rental_id' => $rental->id,
                    'vehicle_id' => $r['vehicle_id'],
                    'assigned_from' => $r['start_date'],
                    'assigned_to' => $r['actual_return_date'] ?? null,
                    'assigned_by' => $manager->id,
                ]);
            }
        }

        // 8. Financial Transactions (Income, Expenses, & Pending Adjustment)
        $trxList = [
            [
                'transaction_code' => 'TRX-202612-0001',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 1950000,
                'vehicle_id' => $hrv->id,
                'rental_id' => $rentalMap['RNT-202612-0001']->id,
                'approval_status' => 'approved',
                'notes' => 'Pelunasan sewa 3 hari HR-V RS',
                'days_ago' => 1,
            ],
            [
                'transaction_code' => 'TRX-202612-0002',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 3600000,
                'vehicle_id' => $fortuner->id,
                'rental_id' => $rentalMap['RNT-202612-0002']->id,
                'approval_status' => 'approved',
                'notes' => 'Sewa korporat Fortuner 3 hari',
                'days_ago' => 3,
            ],
            [
                'transaction_code' => 'TRX-202611-0098',
                'type' => 'income',
                'category' => 'rental_fee',
                'amount' => 2700000,
                'vehicle_id' => $ioniq->id,
                'rental_id' => $rentalMap['RNT-202611-0098']->id,
                'approval_status' => 'approved',
                'notes' => 'Sewa Ioniq 5 Prime 2 hari',
                'days_ago' => 5,
            ],
            [
                'transaction_code' => 'TRX-202612-0003',
                'type' => 'expense',
                'category' => 'maintenance',
                'amount' => 450000,
                'vehicle_id' => $ioniq->id,
                'rental_id' => null,
                'approval_status' => 'approved',
                'notes' => 'Detailing & pengecekan ban pasca-sewa',
                'days_ago' => 0,
            ],
            [
                'transaction_code' => 'TRX-202612-0004',
                'type' => 'expense',
                'category' => 'maintenance',
                'amount' => 650000,
                'vehicle_id' => $hrv->id,
                'rental_id' => null,
                'approval_status' => 'pending_approval',
                'notes' => 'Ganti oli & filter udara | Adjustment requested to 580000: Diskon bengkel rekanan',
                'days_ago' => 1,
            ],
            [
                'transaction_code' => 'TRX-202612-0005',
                'type' => 'expense',
                'category' => 'gps_quota',
                'amount' => 300000,
                'vehicle_id' => null,
                'rental_id' => null,
                'approval_status' => 'approved',
                'notes' => 'Perpanjangan paket data M2M 6 unit GPS',
                'days_ago' => 2,
            ],
            [
                'transaction_code' => 'TRX-202612-0006',
                'type' => 'expense',
                'category' => 'general_expense',
                'amount' => 1250000,
                'vehicle_id' => null,
                'rental_id' => null,
                'approval_status' => 'approved',
                'notes' => 'Listrik & Internet Garasi Halim',
                'days_ago' => 2,
            ],
        ];

        foreach ($trxList as $t) {
            FinancialTransaction::updateOrCreate(
                ['transaction_code' => $t['transaction_code']],
                [
                    'type' => $t['type'],
                    'category' => $t['category'],
                    'amount' => $t['amount'],
                    'vehicle_id' => $t['vehicle_id'],
                    'rental_id' => $t['rental_id'],
                    'payment_status' => 'paid',
                    'idempotency_key' => 'SEED-' . $t['transaction_code'],
                    'approval_status' => $t['approval_status'],
                    'notes' => $t['notes'],
                    'transaction_date' => now()->subDays($t['days_ago']),
                    'created_by' => $owner->id,
                ]
            );
        }

        // 9. Security Audit Logs
        if (SecurityAuditLog::count() === 0) {
            SecurityAuditLog::create([
                'vehicle_id' => $fortuner->id,
                'user_id' => $owner->id,
                'action' => 'ENGINE_CUTOFF_BLOCKED_FAILSAFE',
                'reason' => 'Attempted immediate cut-off while moving at 64.0 km/h',
                'payload_before' => ['speed_kmh' => 64.0, 'engine_cut_off_active' => false],
                'ip_address' => '127.0.0.1',
                'user_agent' => 'Seeder/1.0',
                'created_at' => now()->subMinutes(30),
            ]);
            SecurityAuditLog::create([
                'vehicle_id' => $vehicles['B 2314 TZY']->id,
                'user_id' => $manager->id,
                'action' => 'ENGINE_CUTOFF_EXECUTE',
                'reason' => 'Unit standby di area non-izin, kecepatan 2.0 km/h',
                'payload_before' => ['engine_cut_off_active' => false],
                'payload_after' => ['engine_cut_off_active' => true, 'engine_cut_off_mode' => 'immediate'],
                'ip_address' => '127.0.0.1',
                'user_agent' => 'Seeder/1.0',
                'created_at' => now()->subMinutes(15),
            ]);
        }

        // 10. Sample Vehicle Incident
        $field = $userMap[User::ROLE_FIELD_OFFICER];
        VehicleIncident::updateOrCreate(
            ['incident_code' => 'INC-202612-0001'],
            [
                'vehicle_id' => $avanza->id,
                'rental_id' => null,
                'type' => 'breakdown',
                'severity' => 'high',
                'status' => 'rescue_dispatched',
                'latitude' => -6.3210,
                'longitude' => 106.8850,
                'description' => 'Kendaraan mogok di bahu Tol Jagorawi KM 14, kelistrikan padam.',
                'reported_by' => $manager->id,
                'assigned_officer_id' => $field->id,
            ]
        );

        // 11. Sample Inspection & Maintenance Work Orders
        $inspection = VehicleInspection::updateOrCreate(
            ['inspection_code' => 'INS-202612-0001'],
            [
                'vehicle_id' => $ioniq->id,
                'rental_id' => $rentalMap['RNT-202611-0098']->id,
                'inspector_id' => $garage->id,
                'type' => 'post_rental',
                'odometer' => 8400,
                'fuel_level_percent' => 85,
                'exterior_ok' => true,
                'interior_ok' => true,
                'tires_ok' => false,
                'lights_ok' => true,
                'result' => 'needs_repair',
                'notes' => 'Tekanan & alur ban belakang kiri menipis, perlu spooring & ganti ban.',
            ]
        );

        MaintenanceWorkOrder::updateOrCreate(
            ['work_order_code' => 'WO-202612-0001'],
            [
                'vehicle_id' => $ioniq->id,
                'inspection_id' => $inspection->id,
                'type' => 'repair',
                'title' => 'Penggantian Ban Belakang & Spooring',
                'description' => 'Tindak lanjut inspeksi INS-202612-0001',
                'vendor_name' => 'Bengkel Ban Sejahtera Halim',
                'estimated_cost' => 1800000,
                'status' => 'in_progress',
                'created_by' => $garage->id,
            ]
        );

        // 12. Global Company Settings & Multiple Offices/Garages
        if (CompanySetting::count() === 0) {
            CompanySetting::create([
                'company_name' => 'PT AutoFleet Nusantara Rent Car',
                'company_tagline' => 'Enterprise Fleet & Mobility Solutions',
                'company_address' => 'Jl. Halim Perdanakusuma No. 88, Jakarta Timur 13610',
                'company_phone' => '021-8088-9900',
                'company_email' => 'ops@autofleet.local',
                'company_npwp' => '01.234.567.8-009.000',
                'receipt_footer_note' => 'Terima kasih atas kepercayaan Anda. Harap kembalikan unit sesuai waktu kontrak.',
                'default_deposit_amount' => 500000,
            ]);
        }

        Garage::updateOrCreate(
            ['code' => 'GAR-HLM'],
            [
                'name' => 'Kantor Pusat & Pool Halim',
                'address' => 'Jl. Halim Perdanakusuma No. 88, Jakarta Timur',
                'latitude' => -6.2666,
                'longitude' => 106.8912,
                'is_primary' => true,
                'is_active' => true,
            ]
        );

        Garage::updateOrCreate(
            ['code' => 'GAR-BSD'],
            [
                'name' => 'Garasi Cabang BSD City',
                'address' => 'Kawasan Otomotif BSD Sektor 7, Tangerang Selatan',
                'latitude' => -6.3019,
                'longitude' => 106.6527,
                'is_primary' => false,
                'is_active' => true,
            ]
        );

        // 13. Drivers (Permanent vs Freelance)
        $driversSeed = [
            [
                'driver_code' => 'DRV-001',
                'name' => 'Budi Santoso',
                'phone' => '081211112222',
                'license' => '910112345678',
                'license_type' => 'SIM B1',
                'employment_type' => 'permanent',
                'pay_cycle' => 'monthly',
                'base_salary' => 5500000,
                'trip_rate_daily' => 0,
                'trip_rate_hourly' => 0,
                'overtime_rate_per_hour' => 35000,
                'bank' => 'BCA 4455667788',
                'status' => 'available',
            ],
            [
                'driver_code' => 'DRV-002',
                'name' => 'Eko Prasetyo',
                'phone' => '081322223333',
                'license' => '920212345679',
                'license_type' => 'SIM A',
                'employment_type' => 'permanent',
                'pay_cycle' => 'weekly',
                'base_salary' => 1350000,
                'trip_rate_daily' => 0,
                'trip_rate_hourly' => 0,
                'overtime_rate_per_hour' => 30000,
                'bank' => 'Mandiri 1330099887766',
                'status' => 'on_duty',
            ],
            [
                'driver_code' => 'DRV-003',
                'name' => 'Hendri Saputra',
                'phone' => '081533334444',
                'license' => '930312345680',
                'license_type' => 'SIM A',
                'employment_type' => 'freelance',
                'pay_cycle' => 'per_trip',
                'base_salary' => 0,
                'trip_rate_daily' => 200000,
                'trip_rate_hourly' => 30000,
                'overtime_rate_per_hour' => 35000,
                'bank' => 'BRI 00991122334455',
                'status' => 'available',
            ],
        ];

        foreach ($driversSeed as $d) {
            $initials = collect(explode(' ', $d['name']))->take(2)->map(fn ($p) => strtoupper(substr($p, 0, 1)))->implode('');
            $avatarFile = strtolower($d['driver_code']) . '.svg';
            $avatarPath = "uploads/drivers/{$avatarFile}";
            $bgColor = $d['employment_type'] === 'permanent' ? '#0F172A' : '#0284C7';
            $svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"128\" height=\"128\" viewBox=\"0 0 128 128\"><rect width=\"128\" height=\"128\" rx=\"64\" fill=\"{$bgColor}\"/><text x=\"64\" y=\"74\" text-anchor=\"middle\" font-family=\"Arial,sans-serif\" font-size=\"44\" font-weight=\"bold\" fill=\"#FFFFFF\">{$initials}</text></svg>";
            Storage::disk('public')->put($avatarPath, $svg);

            Driver::updateOrCreate(
                ['driver_code' => $d['driver_code']],
                [
                    'name' => $d['name'],
                    'photo_url' => "/api/v1/uploads/drivers/{$avatarFile}",
                    'phone_masked' => DataMasker::maskPhone($d['phone']),
                    'phone_encrypted' => $d['phone'],
                    'license_number_encrypted' => $d['license'],
                    'license_type' => $d['license_type'],
                    'employment_type' => $d['employment_type'],
                    'pay_cycle' => $d['pay_cycle'],
                    'base_salary' => $d['base_salary'],
                    'trip_rate_daily' => $d['trip_rate_daily'],
                    'trip_rate_hourly' => $d['trip_rate_hourly'],
                    'overtime_rate_per_hour' => $d['overtime_rate_per_hour'],
                    'bank_account_info_encrypted' => $d['bank'],
                    'status' => $d['status'],
                ]
            );
        }

        // 14. Vehicle Rate Plans
        foreach ($vehicles as $v) {
            $daily = (float) $v->daily_rate;
            VehicleRatePlan::updateOrCreate(
                ['vehicle_id' => $v->id],
                [
                    'hourly_rate' => round($daily * 0.12, -3),
                    'half_day_rate' => round($daily * 0.65, -3),
                    'daily_rate' => $daily,
                    'weekly_rate' => round($daily * 6, -3),
                    'monthly_rate' => round($daily * 22, -3),
                    'yearly_rate' => round($daily * 220, -3),
                    'overtime_rate_per_hour' => round($daily * 0.1, -3),
                    'driver_daily_surcharge' => 200000,
                    'all_in_daily_surcharge' => 350000,
                    'min_duration_hours' => 6,
                ]
            );
        }

        // 15. Operational Wallets (Cash Box, e-Toll Cards, MyPertamina)
        $walletsSeed = [
            [
                'wallet_code' => 'CASH-OPS-01',
                'type' => 'cash_box',
                'name' => 'Kas Operasional Uang Jalan (Tunai)',
                'card_or_account_number' => null,
                'vehicle_id' => null,
                'current_balance' => 15000000,
            ],
            [
                'wallet_code' => 'ETOLL-001',
                'type' => 'e_toll_card',
                'name' => 'e-Money Mandiri Unit HR-V',
                'card_or_account_number' => '6032-9800-1122-3344',
                'vehicle_id' => $hrv->id,
                'current_balance' => 450000,
            ],
            [
                'wallet_code' => 'ETOLL-002',
                'type' => 'e_toll_card',
                'name' => 'BCA Flazz Unit Fortuner',
                'card_or_account_number' => '0140-5566-7788-9900',
                'vehicle_id' => $fortuner->id,
                'current_balance' => 620000,
            ],
            [
                'wallet_code' => 'MYPERTAMINA-01',
                'type' => 'mypertamina',
                'name' => 'Saldo MyPertamina Korporat',
                'card_or_account_number' => 'MP-CORP-AUTOFLEET',
                'vehicle_id' => null,
                'current_balance' => 8500000,
            ],
        ];

        foreach ($walletsSeed as $w) {
            OperationalWallet::updateOrCreate(['wallet_code' => $w['wallet_code']], $w);
        }

        // 16. Enrich Seeded Rentals with Multi-Service Line Items & Invoices (Tahap 2)
        $ekoDriver = Driver::where('driver_code', 'DRV-002')->first();
        if (isset($rentalMap['RNT-202612-0001'])) {
            $r1 = $rentalMap['RNT-202612-0001'];
            $r1->update([
                'driver_mode' => 'self_drive',
                'service_package' => 'standard',
                'duration_unit' => 'daily',
                'duration_value' => 3,
                'billing_cycle' => 'prepaid',
            ]);
            if ($r1->lineItems()->count() === 0) {
                RentalLineItem::create([
                    'rental_id' => $r1->id,
                    'item_type' => 'base_rental',
                    'description' => 'Sewa Unit Reguler — B 5678 XYZ (3 hari)',
                    'qty' => 3,
                    'unit' => 'hari',
                    'unit_price' => 650000,
                    'subtotal' => 1950000,
                ]);
            }
            RentalInvoice::firstOrCreate(
                ['invoice_number' => 'INV-202612-0001'],
                [
                    'rental_id' => $r1->id,
                    'billing_period_start' => $r1->start_date,
                    'billing_period_end' => $r1->end_date,
                    'due_date' => $r1->start_date,
                    'subtotal' => 1950000,
                    'tax_amount' => 0,
                    'total_amount' => 1950000,
                    'paid_amount' => 1950000,
                    'status' => 'paid',
                    'paid_at' => $r1->start_date,
                    'notes' => 'Pelunasan awal front office',
                    'created_by' => $manager->id,
                ]
            );
        }

        if (isset($rentalMap['RNT-202612-0002'])) {
            $r2 = $rentalMap['RNT-202612-0002'];
            $r2->update([
                'driver_id' => $ekoDriver?->id,
                'driver_mode' => 'with_driver',
                'service_package' => 'all_in',
                'duration_unit' => 'daily',
                'duration_value' => 3,
                'billing_cycle' => 'corporate_po',
                'corporate_reference' => 'PO-MHK-2026-12',
                'route_notes' => 'Rute Jakarta — Bandung (Proyek PT Mahakam Nusantara)',
            ]);
            if ($r2->lineItems()->count() === 0) {
                RentalLineItem::create([
                    'rental_id' => $r2->id,
                    'item_type' => 'base_rental',
                    'description' => 'All-In Full Service — B 8821 PO (3 hari)',
                    'qty' => 3,
                    'unit' => 'hari',
                    'unit_price' => 850000,
                    'subtotal' => 2550000,
                ]);
                RentalLineItem::create([
                    'rental_id' => $r2->id,
                    'item_type' => 'driver_fee',
                    'description' => 'Jasa Pengemudi (3 hari ekv.)',
                    'qty' => 3,
                    'unit' => 'hari',
                    'unit_price' => 200000,
                    'subtotal' => 600000,
                ]);
                RentalLineItem::create([
                    'rental_id' => $r2->id,
                    'item_type' => 'all_in_package',
                    'description' => 'Paket All-In (BBM, Tol, Parkir & Akomodasi Sopir)',
                    'qty' => 3,
                    'unit' => 'hari',
                    'unit_price' => 150000,
                    'subtotal' => 450000,
                ]);
            }
            RentalInvoice::firstOrCreate(
                ['invoice_number' => 'INV-202612-0002'],
                [
                    'rental_id' => $r2->id,
                    'billing_period_start' => $r2->start_date,
                    'billing_period_end' => $r2->end_date,
                    'due_date' => now()->addDays(10),
                    'subtotal' => 3600000,
                    'tax_amount' => 0,
                    'total_amount' => 3600000,
                    'paid_amount' => 0,
                    'status' => 'issued',
                    'notes' => 'Tagihan termin korporat PO-MHK-2026-12',
                    'created_by' => $manager->id,
                ]
            );

            // 17. Seed Trip Advance & Operational Expenses for RNT-202612-0002 (Tahap 3)
            if ($ekoDriver) {
                $cashWallet = OperationalWallet::where('wallet_code', 'CASH-OPS-01')->first();
                $etollWallet = OperationalWallet::where('wallet_code', 'ETOLL-002')->first();
                $fuelWallet = OperationalWallet::where('wallet_code', 'MYPERTAMINA-01')->first();

                $adv = DriverTripAdvance::firstOrCreate(
                    ['advance_code' => 'ADV-202612-0001'],
                    [
                        'rental_id' => $r2->id,
                        'driver_id' => $ekoDriver->id,
                        'cash_wallet_id' => $cashWallet?->id,
                        'etoll_wallet_id' => $etollWallet?->id,
                        'fuel_wallet_id' => $fuelWallet?->id,
                        'estimated_distance_km' => 340,
                        'route_summary' => 'Jakarta — Tol Cipularang — Bandung PP',
                        'cash_advance_amount' => 600000,
                        'etoll_allocated_amount' => 300000,
                        'fuel_allocated_amount' => 500000,
                        'total_cash_spent' => 175000,
                        'total_etoll_spent' => 185000,
                        'total_fuel_spent' => 320000,
                        'status' => 'in_progress',
                        'issued_by' => $manager->id,
                        'notes' => 'Uang jalan awal rute Jakarta–Bandung (tunai makan/parkir + Flazz + MyPertamina)',
                    ]
                );

                if ($adv->expenses()->count() === 0) {
                    DriverTripExpense::create([
                        'trip_advance_id' => $adv->id,
                        'rental_id' => $r2->id,
                        'driver_id' => $ekoDriver->id,
                        'category' => 'toll',
                        'payment_instrument' => 'e_toll',
                        'wallet_id' => $etollWallet?->id,
                        'amount' => 185000,
                        'receipt_reference' => 'GT-PASTEUR-882',
                        'notes' => 'Tol Jakarta–Cikampek–Cipularang–Pasteur',
                        'incurred_at' => now()->subDay(),
                        'recorded_by' => $manager->id,
                    ]);
                    DriverTripExpense::create([
                        'trip_advance_id' => $adv->id,
                        'rental_id' => $r2->id,
                        'driver_id' => $ekoDriver->id,
                        'category' => 'fuel',
                        'payment_instrument' => 'mypertamina',
                        'wallet_id' => $fuelWallet?->id,
                        'amount' => 320000,
                        'receipt_reference' => 'SPBU-34-17502',
                        'notes' => 'Pertamax Turbo KM 57',
                        'incurred_at' => now()->subDay(),
                        'recorded_by' => $manager->id,
                    ]);
                    DriverTripExpense::create([
                        'trip_advance_id' => $adv->id,
                        'rental_id' => $r2->id,
                        'driver_id' => $ekoDriver->id,
                        'category' => 'driver_meal',
                        'payment_instrument' => 'cash_advance',
                        'wallet_id' => null,
                        'amount' => 175000,
                        'receipt_reference' => null,
                        'notes' => 'Uang makan & parkir 2 hari',
                        'incurred_at' => now()->subHours(14),
                        'recorded_by' => $manager->id,
                    ]);
                }
            }
        }

        $budiDriver = Driver::where('driver_code', 'DRV-001')->first();
        if ($budiDriver) {
            DriverPayout::firstOrCreate(
                ['payout_code' => 'PAY-202612-0001'],
                [
                    'driver_id' => $budiDriver->id,
                    'rental_id' => null,
                    'payout_type' => 'monthly_salary',
                    'period_start' => now()->startOfMonth(),
                    'period_end' => now()->endOfMonth(),
                    'base_amount' => 5500000,
                    'overtime_hours' => 6,
                    'overtime_amount' => 210000,
                    'bonus_amount' => 250000,
                    'reimbursement_amount' => 0,
                    'deductions_amount' => 0,
                    'net_payout' => 5960000,
                    'status' => 'pending',
                    'notes' => 'Gaji bulanan supir tetap periode berjalan',
                    'created_by' => $userMap[User::ROLE_FINANCE]->id,
                ]
            );
        }

        $this->call(BillingAndReportsDemoSeeder::class);
    }
}
