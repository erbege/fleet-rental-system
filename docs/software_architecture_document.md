# Software Architecture Document (SAD) & Engineering Requirement Document (ERD)
## Aplikasi Penyewaan Mobil (Car Rental Management System)

### 1. Arsitektur System & Tech Stack

#### A. Tech Stack Utama
* **Backend API:** Laravel 12 (REST API, Queue Worker, Field-Level Encryption via Spatie CipherSweet / Native Crypt)
* **Database Relasional:** PostgreSQL dengan ekstensi **PostGIS** (data spasial koordinat GPS, geofence, & histori rute).
* **Cache & In-Memory Store:** Redis (menyimpan *last known position* GPS, session, dan queue caching).
* **Realtime Streaming:** Laravel Reverb (WebSocket Server) atau MQTT Broker untuk ingest data GPS hardware.
* **Frontend Web:** React.js (Vite) + Tailwind CSS + Mapbox GL JS / Leaflet.js.
* **Mobile App (Offline-First):** React Native (Expo SDK 54) + **WatermelonDB / SQLite** (Local Reactive Database & Persistent Offline Queue) + EAS CLI.

#### B. Pipeline Telemetri GPS (End-to-End)
1. **GPS Hardware $\rightarrow$ TCP/UDP Listener:** Perangkat GPS (Concox GT06N / Teltonika Codec 8) mengirim packet biner via TCP/UDP Socket ke port terpisah (bukan Nginx/PHP-FPM langsung).
2. **Parsing $\rightarrow$ REST API Internal:** Listener menerjemahkan biner menjadi JSON standar lalu mengirimkan HTTP POST terproteksi ke internal Laravel API (`/api/v1/telemetry/gps`).
3. **Queue Processing & Redis Update:** Laravel Queue Job menyimpan koordinat terakhir di Redis `vehicles:live_positions`, mencatat ke PostGIS `vehicle_locations`, dan mengevaluasi aturan geofence/kecepatan.
4. **WebSocket Broadcast:** Event `VehicleLocationUpdated` disiarkan melalui Laravel Reverb ke private channel `private-fleet.live`.

---

### 2. Entity Relationship Diagram (ERD) & Database Schema Design

#### A. Tabel Master & Operasional Kendaraan

```sql
-- Tabel Master Kendaraan
CREATE TABLE vehicles (
    id BIGSERIAL PRIMARY KEY,
    plate_number VARCHAR(20) UNIQUE NOT NULL,
    brand VARCHAR(50) NOT NULL,
    model VARCHAR(50) NOT NULL,
    year INT NOT NULL,
    transmission VARCHAR(20) CHECK (transmission IN ('manual', 'automatic')),
    status VARCHAR(20) DEFAULT 'available' CHECK (status IN ('available', 'rented', 'in_garage')),
    last_latitude DECIMAL(10, 8),
    last_longitude DECIMAL(11, 8),
    last_speed_kmh DECIMAL(5, 2) DEFAULT 0.0,
    last_seen_at TIMESTAMP WITH TIME ZONE,
    engine_cut_off_active BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Log Perubahan Status Kendaraan
CREATE TABLE vehicle_status_logs (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id BIGINT REFERENCES vehicles(id) ON DELETE CASCADE,
    previous_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    notes TEXT,
    created_by BIGINT NOT NULL,
    offline_sync_id UUID NULL, -- ID Unik dari mobile saat dibuat dalam kondisi offline
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Log Telemetri / Koordinat GPS (PostGIS)
CREATE TABLE vehicle_locations (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id BIGINT REFERENCES vehicles(id) ON DELETE CASCADE,
    device_imei VARCHAR(50) NOT NULL,
    latitude DECIMAL(10, 8) NOT NULL,
    longitude DECIMAL(11, 8) NOT NULL,
    location GEOGRAPHY(Point, 4326), -- PostGIS Spatial Field
    speed_kmh DECIMAL(5, 2) DEFAULT 0.0,
    heading INT,
    ignition BOOLEAN DEFAULT FALSE,
    battery_voltage DECIMAL(4, 2),
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_vehicle_locations_spatial ON vehicle_locations USING GIST(location);
CREATE INDEX idx_vehicle_locations_recorded ON vehicle_locations(vehicle_id, recorded_at DESC);
```

#### B. Tabel Transaksi Sewa & Akunting (Dengan Security & Enkripsi)

```sql
-- Tabel Kontrak Sewa (Multi-Layanan, Multi-Durasi & Multi-Garasi)
CREATE TABLE rentals (
    id BIGSERIAL PRIMARY KEY,
    rental_code VARCHAR(50) UNIQUE NOT NULL,
    vehicle_id BIGINT REFERENCES vehicles(id),
    pickup_garage_id BIGINT NULL REFERENCES garages(id) ON DELETE SET NULL,
    driver_id BIGINT NULL REFERENCES drivers(id) ON DELETE SET NULL,
    return_garage_id BIGINT NULL REFERENCES garages(id) ON DELETE SET NULL,
    customer_name VARCHAR(100) NOT NULL,
    customer_phone_masked VARCHAR(20) NOT NULL,
    customer_phone_encrypted TEXT NOT NULL, -- AES-256 Field-Level Encrypted
    identity_card_number_encrypted TEXT NOT NULL, -- AES-256 Field-Level Encrypted
    driver_license_encrypted TEXT NULL,
    start_date TIMESTAMP WITH TIME ZONE NOT NULL,
    end_date TIMESTAMP WITH TIME ZONE NOT NULL,
    actual_return_date TIMESTAMP WITH TIME ZONE,
    grace_until TIMESTAMP WITH TIME ZONE NULL,
    delay_reason VARCHAR(255) NULL,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('draft', 'active', 'overdue', 'completed', 'cancelled')),
    total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    deposit_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    deposit_status VARCHAR(20) DEFAULT 'held' CHECK (deposit_status IN ('held', 'applied', 'refunded')),
    with_driver BOOLEAN DEFAULT FALSE,
    driver_mode VARCHAR(20) DEFAULT 'self_drive', -- 'self_drive', 'with_driver'
    service_package VARCHAR(30) DEFAULT 'standard', -- 'standard', 'all_in', 'tour', 'shuttle_project', 'carsharing'
    duration_unit VARCHAR(20) DEFAULT 'daily', -- 'hourly', 'half_day', 'daily', 'weekly', 'monthly', 'yearly'
    duration_value INT DEFAULT 1,
    billing_cycle VARCHAR(20) DEFAULT 'prepaid', -- 'prepaid', 'monthly_invoice', 'corporate_po'
    corporate_reference VARCHAR(100) NULL,
    route_notes TEXT NULL,
    receipt_print_count INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Itemisasi Biaya Layanan Sewa
CREATE TABLE rental_line_items (
    id BIGSERIAL PRIMARY KEY,
    rental_id BIGINT REFERENCES rentals(id) ON DELETE CASCADE,
    item_type VARCHAR(40) NOT NULL, -- 'base_rental', 'driver_fee', 'all_in_package', 'tour_addon', 'late_fee', 'damage_fee', 'discount'
    description VARCHAR(160) NOT NULL,
    qty DECIMAL(10, 2) DEFAULT 1,
    unit VARCHAR(20) DEFAULT 'unit',
    unit_price DECIMAL(15, 2) DEFAULT 0.00,
    subtotal DECIMAL(15, 2) DEFAULT 0.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Tagihan & Termin Invoice Kontrak
CREATE TABLE rental_invoices (
    id BIGSERIAL PRIMARY KEY,
    invoice_number VARCHAR(50) UNIQUE NOT NULL,
    rental_id BIGINT REFERENCES rentals(id) ON DELETE CASCADE,
    billing_period_start TIMESTAMP WITH TIME ZONE NULL,
    billing_period_end TIMESTAMP WITH TIME ZONE NULL,
    due_date TIMESTAMP WITH TIME ZONE NULL,
    subtotal DECIMAL(15, 2) DEFAULT 0.00,
    tax_amount DECIMAL(15, 2) DEFAULT 0.00,
    total_amount DECIMAL(15, 2) DEFAULT 0.00,
    paid_amount DECIMAL(15, 2) DEFAULT 0.00,
    status VARCHAR(20) DEFAULT 'paid', -- 'draft', 'issued', 'partial', 'paid', 'overdue', 'void'
    paid_at TIMESTAMP WITH TIME ZONE NULL,
    notes TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Transaksi Akunting (Pemasukan & Pengeluaran)
CREATE TABLE financial_transactions (
    id BIGSERIAL PRIMARY KEY,
    transaction_code VARCHAR(50) UNIQUE NOT NULL,
    type VARCHAR(10) CHECK (type IN ('income', 'expense')),
    category VARCHAR(50) NOT NULL, -- e.g., 'rental_fee', 'late_fee', 'maintenance', 'stnk_tax', 'general_expense'
    amount DECIMAL(15, 2) NOT NULL,
    bank_account_info_encrypted TEXT NULL, -- AES-256 Encrypted
    vehicle_id BIGINT NULL REFERENCES vehicles(id) ON DELETE SET NULL, -- Null jika pengeluaran umum
    rental_id BIGINT NULL REFERENCES rentals(id) ON DELETE SET NULL,   -- Null jika bukan transaksi sewa
    payment_status VARCHAR(20) DEFAULT 'paid' CHECK (payment_status IN ('pending', 'partial', 'paid')),
    idempotency_key VARCHAR(100) UNIQUE NULL, -- Menghindari pencatatan transaksi ganda dari offline sync
    notes TEXT,
    transaction_date TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Audit Log Keamanan & Finansial
CREATE TABLE security_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id BIGINT NULL REFERENCES vehicles(id),
    user_id BIGINT NOT NULL,
    action VARCHAR(50) NOT NULL, -- e.g., 'ENGINE_CUTOFF_EXECUTE', 'FINANCIAL_ADJUSTMENT', 'SENSITIVE_DATA_VIEW'
    reason TEXT NOT NULL,
    payload_before JSONB NULL, -- Capture state sebelum diubah
    payload_after JSONB NULL,  -- Capture state setelah diubah
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

#### C. Tabel Supir, Paket Tarif, Dompet Operasional, Uang Jalan & Payroll

```sql
-- Pengaturan Global Perusahaan & Multi-Garasi
CREATE TABLE company_settings (
    id BIGSERIAL PRIMARY KEY,
    company_name VARCHAR(150) NOT NULL,
    company_tagline VARCHAR(150) NULL,
    company_address TEXT NULL,
    company_phone VARCHAR(40) NULL,
    company_email VARCHAR(100) NULL,
    company_npwp VARCHAR(50) NULL,
    receipt_footer_note TEXT NULL,
    default_deposit_amount DECIMAL(15, 2) DEFAULT 500000.00
);

CREATE TABLE garages (
    id BIGSERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    address TEXT NULL,
    latitude DECIMAL(10, 7) NOT NULL,
    longitude DECIMAL(10, 7) NOT NULL,
    is_primary BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE
);

-- Master Supir (Tetap / Permanent vs Non-Tetap / Freelance)
CREATE TABLE drivers (
    id BIGSERIAL PRIMARY KEY,
    driver_code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    photo_url VARCHAR(500) NULL,
    phone_masked VARCHAR(25) NOT NULL,
    phone_encrypted TEXT NOT NULL,
    license_number_encrypted TEXT NOT NULL,
    license_type VARCHAR(20) DEFAULT 'SIM A',
    employment_type VARCHAR(20) DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'freelance')),
    pay_cycle VARCHAR(20) DEFAULT 'monthly' CHECK (pay_cycle IN ('monthly', 'weekly', 'per_trip')),
    base_salary DECIMAL(15, 2) DEFAULT 0.00,
    trip_rate_daily DECIMAL(15, 2) DEFAULT 0.00,
    trip_rate_hourly DECIMAL(15, 2) DEFAULT 0.00,
    overtime_rate_per_hour DECIMAL(15, 2) DEFAULT 0.00,
    bank_account_info_encrypted TEXT NULL,
    status VARCHAR(20) DEFAULT 'available' CHECK (status IN ('available', 'on_duty', 'on_leave', 'inactive'))
);

-- Paket Tarif Multi-Durasi & All-In per Kendaraan
CREATE TABLE vehicle_rate_plans (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id BIGINT UNIQUE REFERENCES vehicles(id) ON DELETE CASCADE,
    hourly_rate DECIMAL(15, 2) DEFAULT 0.00,
    half_day_rate DECIMAL(15, 2) DEFAULT 0.00,
    daily_rate DECIMAL(15, 2) DEFAULT 0.00,
    weekly_rate DECIMAL(15, 2) DEFAULT 0.00,
    monthly_rate DECIMAL(15, 2) DEFAULT 0.00,
    yearly_rate DECIMAL(15, 2) DEFAULT 0.00,
    overtime_rate_per_hour DECIMAL(15, 2) DEFAULT 0.00,
    driver_daily_surcharge DECIMAL(15, 2) DEFAULT 150000.00,
    all_in_daily_surcharge DECIMAL(15, 2) DEFAULT 250000.00,
    min_duration_hours INT DEFAULT 6
);

-- Dompet Operasional & Kartu Prabayar (Kas Tunai, e-Toll Card, MyPertamina)
CREATE TABLE operational_wallets (
    id BIGSERIAL PRIMARY KEY,
    wallet_code VARCHAR(40) UNIQUE NOT NULL,
    type VARCHAR(20) CHECK (type IN ('cash_box', 'e_toll_card', 'mypertamina')),
    name VARCHAR(100) NOT NULL,
    card_or_account_number VARCHAR(60) NULL,
    vehicle_id BIGINT NULL REFERENCES vehicles(id) ON DELETE SET NULL,
    current_balance DECIMAL(15, 2) DEFAULT 0.00,
    is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE wallet_topups (
    id BIGSERIAL PRIMARY KEY,
    wallet_id BIGINT REFERENCES operational_wallets(id) ON DELETE CASCADE,
    amount DECIMAL(15, 2) NOT NULL,
    source_account VARCHAR(100) NULL,
    idempotency_key VARCHAR(100) UNIQUE NULL,
    notes TEXT NULL,
    created_by BIGINT NULL
);

-- Uang Jalan Trip, Pengeluaran Multi-Instrumen & Payroll/Fee Supir
CREATE TABLE driver_trip_advances (
    id BIGSERIAL PRIMARY KEY,
    advance_code VARCHAR(40) UNIQUE NOT NULL,
    rental_id BIGINT REFERENCES rentals(id) ON DELETE CASCADE,
    driver_id BIGINT REFERENCES drivers(id) ON DELETE CASCADE,
    cash_wallet_id BIGINT NULL REFERENCES operational_wallets(id) ON DELETE SET NULL,
    etoll_wallet_id BIGINT NULL REFERENCES operational_wallets(id) ON DELETE SET NULL,
    fuel_wallet_id BIGINT NULL REFERENCES operational_wallets(id) ON DELETE SET NULL,
    estimated_distance_km INT DEFAULT 0,
    route_summary VARCHAR(255) NULL,
    cash_advance_amount DECIMAL(15, 2) DEFAULT 0.00,
    etoll_allocated_amount DECIMAL(15, 2) DEFAULT 0.00,
    fuel_allocated_amount DECIMAL(15, 2) DEFAULT 0.00,
    total_cash_spent DECIMAL(15, 2) DEFAULT 0.00,
    total_etoll_spent DECIMAL(15, 2) DEFAULT 0.00,
    total_fuel_spent DECIMAL(15, 2) DEFAULT 0.00,
    cash_returned_amount DECIMAL(15, 2) DEFAULT 0.00,
    cash_reimbursed_amount DECIMAL(15, 2) DEFAULT 0.00,
    status VARCHAR(20) DEFAULT 'issued', -- 'issued', 'in_progress', 'settled'
    idempotency_key VARCHAR(100) UNIQUE NULL,
    settled_at TIMESTAMP WITH TIME ZONE NULL
);

CREATE TABLE driver_trip_expenses (
    id BIGSERIAL PRIMARY KEY,
    trip_advance_id BIGINT REFERENCES driver_trip_advances(id) ON DELETE CASCADE,
    rental_id BIGINT REFERENCES rentals(id) ON DELETE CASCADE,
    driver_id BIGINT REFERENCES drivers(id) ON DELETE CASCADE,
    category VARCHAR(30) NOT NULL, -- 'toll', 'parking', 'fuel', 'driver_meal', 'lodging', 'other'
    payment_instrument VARCHAR(30) NOT NULL, -- 'cash_advance', 'e_toll', 'mypertamina', 'driver_personal'
    wallet_id BIGINT NULL REFERENCES operational_wallets(id) ON DELETE SET NULL,
    amount DECIMAL(15, 2) NOT NULL,
    receipt_reference VARCHAR(100) NULL,
    incurred_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE TABLE driver_payouts (
    id BIGSERIAL PRIMARY KEY,
    payout_code VARCHAR(40) UNIQUE NOT NULL,
    driver_id BIGINT REFERENCES drivers(id) ON DELETE CASCADE,
    rental_id BIGINT NULL REFERENCES rentals(id) ON DELETE SET NULL,
    payout_type VARCHAR(20) NOT NULL, -- 'monthly_salary', 'weekly_salary', 'per_trip'
    period_start TIMESTAMP WITH TIME ZONE NULL,
    period_end TIMESTAMP WITH TIME ZONE NULL,
    base_amount DECIMAL(15, 2) DEFAULT 0.00,
    overtime_hours DECIMAL(8, 2) DEFAULT 0.00,
    overtime_amount DECIMAL(15, 2) DEFAULT 0.00,
    bonus_amount DECIMAL(15, 2) DEFAULT 0.00,
    reimbursement_amount DECIMAL(15, 2) DEFAULT 0.00,
    deductions_amount DECIMAL(15, 2) DEFAULT 0.00,
    net_payout DECIMAL(15, 2) DEFAULT 0.00,
    status VARCHAR(20) DEFAULT 'pending', -- 'pending', 'approved', 'paid'
    paid_at TIMESTAMP WITH TIME ZONE NULL
);
```

---

### 3. Arsitektur Keamanan Data Finansial & Operasional

#### A. Enkripsi Data Sensitif (Field-Level Encryption)
* **Data at Rest:** Identitas pribadi (No KTP, No SIM) dan data perbankan disimpan dalam format terenkripsi AES-256-GCM pada PostgreSQL menggunakan Spatie CipherSweet / Laravel Encrypted Casts.
* **Data in Transit:** Menggunakan TLS 1.3 murni untuk HTTP API & WSS (WebSocket Secure).
* **Key Management:** Master Key (`APP_KEY`) dikelola secara aman via Environment Variable / AWS Secrets Manager dengan periodic key rotation capability.

#### B. Data Masking pada Layer Serializer (Laravel API Resources)
```php
// Contoh Data Masking pada Response API Non-Admin
public function toArray($request)
{
    $isAdmin = $request->user()->hasRole(['owner', 'finance']);
    return [
        'id' => $this->id,
        'rental_code' => $this->rental_code,
        'customer_name' => $this->customer_name,
        'customer_phone' => $isAdmin ? $this->decryptPhone() : $this->customer_phone_masked,
        'total_amount' => $isAdmin ? $this->total_amount : null, // Masked untuk staf garasi
        'status' => $this->status,
    ];
}
```

---

### 4. Arsitektur Sinkronisasi Data Offline (Offline-First Protocol)

#### A. Architecture Flow Mobile App (React Native + WatermelonDB)
```
[User Action (Offline)] 
       │
       ▼
[Local Database (WatermelonDB / SQLite)] ──(Instant UI Update)
       │
       ▼
[Persistent Offline Queue (Sync Queue Table)]
       │
 [Network Monitor (Online Trigger)]
       │
       ▼
[Batch Push Engine (POST /api/v1/sync/push)]
       │
       ▼
[Laravel Backend (Transaction & Conflict Resolver)] ──(Response Ack)
       │
       ▼
[Mark Sync Complete in Local Database]
```

#### B. API Contract Batch Offline Sync Engine
`POST /api/v1/sync/push`
* **Request Payload (Batch Sync Request):**
```json
{
  "device_id": "MOB-DEV-98124",
  "synced_at": "2026-12-01T15:30:00+07:00",
  "mutations": [
    {
      "offline_sync_id": "b3c8f2a1-9a4e-4e78-90f1-112233445566",
      "entity": "vehicle_status_logs",
      "action": "CREATE",
      "client_timestamp": "2026-12-01T14:15:10+07:00",
      "data": {
        "vehicle_id": 14,
        "previous_status": "rented",
        "new_status": "in_garage",
        "notes": "Check-in offline di garasi basement. Kondisi mulus."
      }
    },
    {
      "offline_sync_id": "c4d9f3b2-1b5f-5f89-01a2-223344556677",
      "entity": "financial_transactions",
      "action": "CREATE",
      "idempotency_key": "IDEM-OFFLINE-20261201-001",
      "client_timestamp": "2026-12-01T14:16:00+07:00",
      "data": {
        "type": "expense",
        "category": "maintenance",
        "amount": 50000.00,
        "vehicle_id": 14,
        "notes": "Cuci mobil pasca-sewa (Struk Offline)"
      }
    }
  ]
}
```
* **Response Payload (200 OK - Batch Sync Result):**
```json
{
  "success": true,
  "processed_at": "2026-12-01T15:30:02+07:00",
  "results": [
    {
      "offline_sync_id": "b3c8f2a1-9a4e-4e78-90f1-112233445566",
      "status": "SUCCESS",
      "server_id": 892
    },
    {
      "offline_sync_id": "c4d9f3b2-1b5f-5f89-01a2-223344556677",
      "status": "SUCCESS",
      "server_id": 4102
    }
  ]
}
```

#### C. Penanganan Resolusi Konflik (Conflict Resolution Strategy)
1. **Idempotency Key Verification:** Setiap transaksi finansial offline membawa `idempotency_key` unik (UUID/Hash). Server menjamin pencatatan tidak ganda meskipun antrean push terkirim berkali-kali akibat sinyal tidak stabil.
2. **Server-Authoritative State Check:** Untuk perubahan status kendaraan (`status_logs`), jika server telah mengubah status mobil menjadi `rented` melalui transaksi sewa online lain, server akan menolak transisi offline yang konflik dan mengembalikan *Sync Conflict Error* beserta status server terkini untuk direconcile oleh aplikasi mobile.

---

### 5. Ringkasan Endpoint API Multi-Layanan, Front Office, Dompet & Payroll (`/api/v1`)
* **Front Office & Multi-Service Rentals:**
  * `POST /rentals/calculate-quote` (`owner|fleet_manager|finance|front_office`) — Menghitung rincian item layanan (`RentalPricingService`) sesuai `VehicleRatePlan`, satuan durasi, mode supir, dan paket layanan.
  * `POST /rentals` — Transaksi atomik: lock kendaraan (`available` $\rightarrow$ `rented`), lock supir (`available` $\rightarrow$ `on_duty`), tulis `rental_line_items`, terbitkan `rental_invoices` (`paid` untuk `prepaid`, `issued` untuk `monthly_invoice` / `corporate_po`).
  * `POST /rentals/{rental}/print-receipt` — Cetak struk multi-printer (`thermal_58`, `thermal_80`, `dot_matrix`, `inkjet_a4`) dengan *reprint watermark*, masking PII, rincian `line_items`, info supir, dan audit log.
  * `POST /invoices/{invoice}/pay` & `POST /rentals/{rental}/invoices` — Pelunasan tagihan termin/PO dan penerbitan tagihan periode berikutnya.
* **Drivers, Rate Plans & Operational Wallets:**
  * `GET /drivers`, `POST /drivers`, `PATCH /drivers/{driver}` — Pengurutan prioritas supir `permanent` terlebih dahulu dengan masking gaji/rekening di `DriverResource`.
  * `GET /rate-plans`, `PUT /vehicles/{vehicle}/rate-plan` — Sinkronisasi tarif harian ke `vehicles.daily_rate`.
  * `GET /wallets`, `POST /wallets`, `POST /wallets/{wallet}/topup` — Top-up idempoten dompet kas tunai, e-Toll, dan MyPertamina dengan `lockForUpdate()`.
* **Trip Advances, Expenses, Payouts & Finance P&L:**
  * `GET /trip-advances`, `POST /trip-advances`, `POST /trip-advances/{advance}/expenses`, `POST /trip-advances/{advance}/settle` — Pencairan kas uang jalan, pemotongan saldo e-Toll/MyPertamina saat catat biaya, pengembalian/reimburse selisih kas, dan posting beban `trip_operational_expense`.
  * `GET /drivers/payouts`, `POST /drivers/payouts/per-trip`, `POST /drivers/payouts/periodic`, `POST /drivers/payouts/{payout}/pay` — Hitung fee per-trip (*freelance*) dan gaji periodik (*permanent*), memposting `driver_trip_fee` / `driver_payroll` saat dibayar.
  * `GET /finance/reports/profit-loss` — Laporan Laba/Rugi terealisasi (`approval_status = 'approved'` & `payment_status = 'paid'`), piutang invoice (`pending_receivables`), `pending_payables`, `by_category`, dan `per_vehicle`.
* **Media Upload & Telemetry Driver Inspector:**
  * `POST /uploads/image` (`auth:sanctum`) & `GET /uploads/{folder}/{filename}` — Unggah dan sajikan gambar aman (`jpg,jpeg,png,webp,gif,svg`, maks 5MB) pada folder whitelist (`drivers`, `inspections`, `receipts`, `incidents`, `misc`) melalui `Storage::disk('public')` tanpa ketergantungan symlink OS.
  * `GET /telemetry/live` & `GET /vehicles` — Eager-load `activeRental` (`active`/`overdue`) dan `activeRental.driver` (`driver_code`, `name`, `photo_url`, `employment_type`) dengan proyeksi non-PII untuk panel Telemetry Inspector.