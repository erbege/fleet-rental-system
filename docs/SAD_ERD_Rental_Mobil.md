# Software Architecture Document (SAD) & Engineering Requirement Document (ERD)
## Aplikasi Penyewaan Mobil (Car Rental Management System)

### 1. Arsitektur System & Tech Stack

#### A. Tech Stack Utama
* **Backend API:** Laravel 12 (REST API, Queue Worker, Broadcast)
* **Database Relasional:** PostgreSQL dengan ekstensi **PostGIS** (data spasial koordinat GPS, geofence, & histori rute).
* **Cache & In-Memory Store:** Redis (menyimpan *last known position* GPS, session, dan queue caching).
* **Realtime Streaming:** Laravel Reverb (WebSocket Server) atau MQTT Broker untuk ingest data GPS hardware.
* **Frontend Web:** React.js (Vite) + Tailwind CSS + Mapbox GL JS / Leaflet.js.
* **Mobile App:** React Native (Expo) + EAS CLI + react-native-maps (Cross-platform Android & iOS).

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

#### B. Tabel Transaksi Sewa & Akunting

```sql
-- Tabel Kontrak Sewa
CREATE TABLE rentals (
    id BIGSERIAL PRIMARY KEY,
    rental_code VARCHAR(50) UNIQUE NOT NULL,
    vehicle_id BIGINT REFERENCES vehicles(id),
    customer_name VARCHAR(100) NOT NULL,
    customer_phone VARCHAR(20) NOT NULL,
    start_date TIMESTAMP WITH TIME ZONE NOT NULL,
    end_date TIMESTAMP WITH TIME ZONE NOT NULL,
    actual_return_date TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('draft', 'active', 'overdue', 'completed', 'cancelled')),
    total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    deposit_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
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
    vehicle_id BIGINT NULL REFERENCES vehicles(id) ON DELETE SET NULL, -- Null jika pengeluaran umum
    rental_id BIGINT NULL REFERENCES rentals(id) ON DELETE SET NULL,   -- Null jika bukan transaksi sewa
    payment_status VARCHAR(20) DEFAULT 'paid' CHECK (payment_status IN ('pending', 'partial', 'paid')),
    notes TEXT,
    transaction_date TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabel Audit Log Keamanan & Cut-Off
CREATE TABLE security_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id BIGINT REFERENCES vehicles(id),
    user_id BIGINT NOT NULL,
    action VARCHAR(50) NOT NULL, -- e.g., 'ENGINE_CUTOFF_EXECUTE', 'ENGINE_RESTORE'
    reason TEXT NOT NULL,
    speed_at_execution DECIMAL(5, 2),
    device_ack_status VARCHAR(20),
    ip_address VARCHAR(45),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

### 3. API Contract Specifications

#### A. Ingest Telemetri GPS (Internal Gateway $\rightarrow$ Backend)
`POST /api/v1/telemetry/gps`
* **Request Payload:**
```json
{
  "device_imei": "864219041234567",
  "recorded_at": "2026-12-01T15:08:20+07:00",
  "latitude": -6.836412,
  "longitude": 108.227845,
  "speed_kmh": 0.0,
  "heading": 142,
  "ignition": true,
  "power_source": "external_battery",
  "battery_voltage": 12.7,
  "odometer_km": 48215.8
}
```

#### B. Broadcast Payload Real-time WebSocket
* **Channel:** `private-fleet.live`
* **Event:** `VehicleLocationUpdated`
```json
{
  "vehicle_id": 14,
  "plate_number": "E 1234 AB",
  "model": "Toyota Avanza 1.5 G",
  "status": "rented",
  "active_rental_code": "RNT-20261201-009",
  "latitude": -6.836412,
  "longitude": 108.227845,
  "speed_kmh": 0.0,
  "heading": 142,
  "ignition": true,
  "engine_cut_off_active": false,
  "recorded_at": "2026-12-01T15:08:20+07:00"
}
```

#### C. Engine Cut-Off Security Endpoint
`POST /api/v1/vehicles/{id}/engine-cutoff`
* **Request Payload:**
```json
{
  "reason": "Kendaraan keluar dari geofence tanpa konfirmasi dan penyewa tidak dapat dihubungi.",
  "confirm_safety_override": true
}
```
* **Response (200 OK):**
```json
{
  "success": true,
  "message": "Sinyal Engine Cut-off berhasil dikirim ke perangkat GPS.",
  "data": {
    "vehicle_id": 14,
    "status": "command_queued",
    "executed_at": "2026-12-01T15:10:00+07:00"
  }
}
```

#### D. Ekstensi Skema & API Multi-Layanan, Front Office, Dompet Operasional & Payroll Supir
Lihat detail lengkap ERD (`company_settings`, `garages`, `drivers`, `vehicle_rate_plans`, `operational_wallets`, `wallet_topups`, `rental_line_items`, `rental_invoices`, `driver_trip_advances`, `driver_trip_expenses`, `driver_payouts`) serta kontrak REST API pada [software_architecture_document.md](file:///d:/01%20BEGE/99%20DEVS/LARAVEL/RENTAL/fleet-rental-system/docs/software_architecture_document.md).

#### E. Ringkasan Alur Transaksi Atomik Baru
* **Multi-Service Checkout (`POST /api/v1/rentals`):** Kalkulasi harga melalui `RentalPricingService` + penguncian `Vehicle` & `Driver` via `lockForUpdate()` + pembuatan `RentalLineItem` dan `RentalInvoice`.
* **Cetak Struk Multi-Printer (`POST /api/v1/rentals/{rental}/print-receipt`):** Output payload terstruktur untuk Thermal 58/80mm, Dot Matrix, dan Inkjet A4 dengan watermark *reprint* dan penyamaran KTP/HP.
* **Uang Jalan & Settlement (`POST /api/v1/trip-advances/...`):** Pengeluaran tol (`e_toll`) dan BBM (`mypertamina`) memotong saldo dompet secara atomik; proses *settle* mengembalikan/menutup selisih kas tunai dan membukukan beban `trip_operational_expense`.
* **Payroll Supir (`POST /api/v1/drivers/payouts/...`):** Memisahkan perhitungan gaji periodik supir tetap (`driver_payroll`) dari komisi/fee per trip supir freelance (`driver_trip_fee`).
* **Telemetry Active Driver & Media Upload (`GET /api/v1/telemetry/live`, `POST /api/v1/uploads/image`):** Menyematkan `activeRental` + profil pengemudi (`name`, `photo_url`) ke inspektor telemetri serta mengelola upload gambar drag-and-drop / kamera-galeri ke penyimpanan `uploads/{folder}`.