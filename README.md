# 🚘 AutoFleet.IQ — Fleet & Telemetry Rental Ops System

> **Enterprise Fleet Management, Live GPS Telemetry, Multi-Service Billing & Financial Governance Platform**  
> *"Kendalikan seluruh armada, kontrak sewa, arus kas escrow, dan analitik profitabilitas dalam satu platform terintegrasi."*

[![PHP Version](https://img.shields.io/badge/PHP-%5E8.3-777BB4?style=flat-square&logo=php)](https://www.php.net/)
[![Laravel](https://img.shields.io/badge/Laravel-13.x-FF2D20?style=flat-square&logo=laravel)](https://laravel.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-4169E1?style=flat-square&logo=postgresql)](https://supabase.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?style=flat-square&logo=vite)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-38B2AC?style=flat-square&logo=tailwind-css)](https://tailwindcss.com/)
[![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?style=flat-square&logo=leaflet)](https://leafletjs.com/)

---

## 📑 Daftar Isi

- [Tentang Proyek](#-tentang-proyek)
- [Fitur-Fitur Unggulan](#-fitur-fitur-unggulan)
- [Arsitektur Sistem & Alur Kerja](#-arsitektur-sistem--alur-kerja)
- [Matriks Peran & Akun Demo](#-matriks-peran--akun-demo)
- [Tech Stacks](#-tech-stacks)
- [Struktur Repositori](#-struktur-repositori)
- [Prasyarat Sistem](#-prasyarat-sistem)
- [Panduan Memulai (Getting Started)](#-panduan-memulai-getting-started)
- [Konfigurasi Environment](#-konfigurasi-environment)
- [Pengujian & Jaminan Mutu](#-pengujian--jaminan-mutu)
- [Dukungan & Donasi](#-dukungan--donasi)

---

## 🌟 Tentang Proyek

**AutoFleet.IQ** adalah sistem operasional rental kendaraan berbasis web yang dirancang untuk perusahaan rental ritel, korporat, *shuttle project*, maupun wisata. Aplikasi ini menggabungkan pelacakan GPS armada secara langsung, operasional garasi & inspeksi, manajemen kontrak multi-layanan, serta tata kelola keuangan berstandar audit.

Dibangun dengan prinsip **Financial Integrity & Operational Traceability**:
1. **Strict Zero-Sum Escrow Accounting:** Deposit jaminan penyewa diisolasi sebagai dana *escrow* (`is_escrow = true`) dan tidak pernah mengotori laporan Laba/Rugi sebelum direkonsiliasi (*apply*, *refund*, atau *forfeit*).
2. **Anti Double-Counting Billing Engine:** Mendukung penuh transaksi *Prepaid*, *Postpaid* (bayar saat unit kembali ke garasi), *Corporate PO*, hingga *Termin Bulanan Otomatis* untuk kontrak sewa tahunan menggunakan relasi deterministik `invoice_id` dan `period_sequence` unik.
3. **Audit-Ready & Keamanan Data:** Dilengkapi *role-based access control* granular (Spatie Permission), enkripsi PII penyewa (*No. HP, KTP, SIM*), sanitasi ekspor CSV anti-*formula injection*, serta kalender & format tanggal Indonesia seragam (**`dd/mm/yyyy HH:mm:ss`**).

---

## 🚀 Fitur-Fitur Unggulan

### 1. 🛰️ Live GPS Telemetry, Geofencing & Anti-Theft
- **Peta Armada Real-Time:** Visualisasi posisi unit aktif berbasis **Leaflet** dengan pembaruan *telemetry tick* ringan (1 SQL *round-trip* pada PostgreSQL).
- **Zona Geofence & Alert Otomatis:** Deteksi pelanggaran keluar/masuk zona *geofence*, *overspeed*, *unexpected stop*, serta baterai perangkat rendah.
- **Remote Engine Cut-Off / Restore:** Pemutusan dan pemulihan mesin jarak jauh dengan otorisasi permission khusus (`vehicles.cutoff`) dan pencatatan alasan di audit log.
- **Manajemen Insiden & Roadside Assistance:** Pelaporan gangguan jalan raya (*breakdown*, *flat tire*, kecelakaan) lengkap dengan *atomic vehicle swap*.

### 2. 🧾 Front Office POS & Multi-Printer Receipt
- **Booking Terjadwal & Immediate Checkout:** Pengecekan ketersediaan slot unit & supir secara otomatis dengan *buffer turnaround* garasi antar kontrak.
- **5 Paket Multi-Layanan:** Mendukung `standard` (Reguler), `all_in` (Full Service + BBM/Tol/Akomodasi), `tour` (Wisata), `shuttle_project`, dan `carsharing` dengan tarif fleksibel (`hourly`, `half_day`, `daily`, `weekly`, `monthly`, `yearly`).
- **Multi-Format Struk Cetak:** Mendukung preview & cetak ke printer **Thermal 58mm**, **Thermal 80mm**, **Dot Matrix**, serta **Inkjet/Laser A4** lengkap dengan pelacakan `REPRINT` dan badge status pembayaran (*LUNAS*, *BELUM LUNAS — POSTPAID*, *TERMIN BULANAN*).

### 3. 💳 Skema Postpaid, Cicilan Parsial & Termin Tahunan Otomatis
- **Tagihan Postpaid (Bayar Setelah Kembali):** Mencatat estimasi proforma (`draft`) saat unit keluar dan mengonsolidasikan sewa pokok + *late fee* + *damage fee* + *extra mileage* saat pengembalian unit (`complete()`), dengan opsi bayar langsung, potong deposit, atau catat sebagai piutang jatuh tempo.
- **Penagihan Bulanan Otomatis (Kontrak Tahunan):** Menerbitkan termin bulanan 1..N secara terjadwal lewat Laravel Scheduler (`rentals:process-billing`) maupun pemicu manual/simulasi di UI, mendukung pola **Advance** (awal bulan) dan **Arrears** (akhir pemakaian + *pro-rata* bila selesai dini) dengan perhitungan tanggal aman `addMonthsNoOverflow()`.
- **Pembayaran Parsial Deterministik:** Setiap cicilan/pelunasan invoice otomatis memecah atau melunaskan jurnal piutang berbasis `invoice_id` tanpa selisih.

### 4. 🔧 Garasi, Inspeksi & Master Operasional
- **Inspeksi Pra/Pasca-Sewa & Work Order (`/garage`):** Checklist kondisi fisik kendaraan, foto temuan, dan pembuatan *Maintenance Work Order* yang terhubung ke pencatatan biaya.
- **Master Supir, Tarif & Uang Jalan (`/master-ops`):** Pengelolaan supir tetap/freelance, *rate plan* per unit, dompet operasional (Kas Tunai, e-Toll, MyPertamina), penyerahan & *settlement* uang jalan, serta *driver payout* per trip atau periodik.

### 5. 💰 Keuangan, Rekonsiliasi Deposit & Modul Pelaporan (`/finance`, `/reports`)
- **Jurnal Keuangan & Approval (`/finance`):** Pengajuan *adjustment*, verifikasi pengeluaran mekanik/operasional, *void* transaksi, serta tab khusus **Rekonsiliasi Deposit Escrow** lengkap dengan modal detail mutasi & foto bukti inspeksi.
- **Laporan & Insight Bisnis Lintas Modul (`/reports`):**
  - *Tab 1 — Ringkasan Eksekutif & Cashflow:* Realized Revenue, Net Profit & Margin, Active Annual MRR, tren arus kas, serta kartu *actionable insights*.
  - *Tab 2 — Utilisasi & ROI Armada:* Persentase hari sewa vs garasi/servis vs *idle*, *RevPAV*, dan status kesehatan unit (`optimal`, `high_cost`, `underutilized`).
  - *Tab 3 — Piutang (AR Aging), Termin Tahunan & Escrow:* Bucket keterlambatan (*Belum Jatuh Tempo*, *1–7 Hari*, *8–30 Hari*, *>30 Hari*), *Collection Rate Postpaid*, jadwal termin kontrak tahunan, dan panel **Simulasi / Eksekusi Cron Billing**.
  - *Tab 4 — Operasional, SDM & Risiko Telemetri:* Audit uang jalan vs pengeluaran aktual supir, rasio keterlambatan & pembatalan, serta peringkat unit risiko tertinggi.

### 6. 🇮🇩 Lokalitas Indonesia & Format Audit
- Seluruh antarmuka pemilih tanggal/waktu menggunakan komponen kustom **`IdDateInput` & `IdDateTimeInput`** dengan kalender berbahasa Indonesia (**Januari–Desember**, **Min–Sab**) dan format **`dd/mm/yyyy`** / **`dd/mm/yyyy HH:mm:ss`** tanpa bergantung pada bahasa OS atau browser pengguna.

---

## 📐 Arsitektur Sistem & Alur Kerja

```mermaid
graph TB
    subgraph Client["🖥️ Client Tier (web/)"]
        SPA["React 19 + TypeScript + Vite"]
        Views["Views: Telemetry, FrontOffice, Rentals, Garage, Finance, Reports"]
        MapUI["Leaflet Live Map & IdDateInput (dd/mm/yyyy)"]
    end

    subgraph Backend["⚙️ Backend API & Scheduler (backend/)"]
        API["Laravel 13 REST API (/api/v1)"]
        Auth["Sanctum Token + Spatie RBAC & Activitylog"]
        Services["Services: RentalPricing, ScheduleAvailability, DepositReconciliation, RecurringInvoice"]
        Cron["Artisan Scheduler: rentals:process-billing (00:15 Daily)"]
    end

    subgraph Storage["💾 Persistence Tier"]
        DB[(PostgreSQL / Supabase & SQLite Test)]
        Uploads[("storage/app/public (Inspection & Proof Photos)")]
    end

    SPA --> Views
    Views --> MapUI
    SPA <-->|HTTPS JSON + Bearer Auth| API
    API --> Auth
    Auth --> Services
    Cron --> Services
    Services <--> DB
    API --> Uploads
```

---

## 👥 Matriks Peran & Akun Demo

Password bawaan untuk seluruh akun hasil seeding (`DatabaseSeeder`): **`password123`**

| Peran (Role) | Email Login | Fokus & Hak Akses Utama |
|---|---|---|
| 👑 **Owner** | `owner@fleet.local` | Akses penuh seluruh modul, approval *adjustment*, *void* transaksi, RBAC, pengaturan perusahaan, & ekspor laporan. |
| 🧭 **Fleet Manager** | `manager@fleet.local` | Manajemen armada, geofence, *engine cut-off*, inspeksi, uang jalan, kontrak sewa, & lihat laporan (`/reports`). |
| 💼 **Finance** | `finance@fleet.local` | Verifikasi jurnal pengeluaran, rekonsiliasi deposit escrow, kelola dompet & payout supir, penagihan invoice, & ekspor laporan. |
| 🔧 **Garage Staff** | `garage@fleet.local` | Transisi status unit garasi, pencatatan inspeksi pra/pasca-sewa, *work order*, serta penanganan insiden unit. |
| 🛣️ **Field Officer** | `field@fleet.local` | Resolusi alert telemetri, tindak lanjut insiden jalan raya, dan *checkpoint* kendaraan lapangan. |
| 🧾 **Front Office** | `frontoffice@fleet.local` | Pembuatan kontrak POS & booking terjadwal, cetak struk multi-printer, serta penyerahan uang jalan awal. |

---

## 💻 Tech Stacks

### Backend (REST API, Business Rules & Scheduler)
- **Framework & Runtime:** [PHP ^8.3](https://www.php.net/), [Laravel ^13.17](https://laravel.com/)
- **Autentikasi & Otorisasi:** [Laravel Sanctum ^4.0](https://laravel.com/docs/sanctum), [Spatie Laravel Permission ^8.5](https://spatie.be/docs/laravel-permission)
- **Audit Trail:** [Spatie Laravel Activitylog ^4.12](https://spatie.be/docs/laravel-activitylog) + `SecurityAuditLog`
- **Database:** PostgreSQL ([Supabase](https://supabase.com/) Session Pooler untuk produksi/dev) & SQLite (`:memory:` untuk PHPUnit)

### Frontend (SPA Dashboard)
- **Framework:** [React ^19.3](https://react.dev/) + [TypeScript ~7.0](https://www.typescriptlang.org/)
- **Build Tool:** [Vite ^8.4](https://vitejs.dev/)
- **Routing & HTTP:** [React Router ^7.18](https://reactrouter.com/), [Axios ^1.21](https://axios-http.com/)
- **UI, Maps & Icons:** [Tailwind CSS ^4.3](https://tailwindcss.com/), [Leaflet ^1.9](https://leafletjs.com/), [Lucide React](https://lucide.dev/)

---

## 📁 Struktur Repositori

```text
fleet-rental-system/
├── backend/                          # Laravel REST API & Scheduler
│   ├── app/
│   │   ├── Console/Commands/         # ProcessRecurringBillingCommand (rentals:process-billing)
│   │   ├── Http/
│   │   │   ├── Controllers/Api/V1/   # Rental, Finance, Report, Garage, Telemetry, MasterOps, Admin
│   │   │   └── Resources/            # API JSON Resources & PII masking
│   │   ├── Models/                   # Eloquent Models (Rental, RentalInvoice, Vehicle, FinancialTransaction, dll.)
│   │   ├── Services/                 # Pricing, Availability, DepositReconciliation, RecurringInvoice, AuditLogger
│   │   └── Support/                  # PermissionCatalog & RBAC helpers
│   ├── database/
│   │   ├── migrations/               # Skema tabel & indeks PostgreSQL/SQLite
│   │   └── seeders/                  # DatabaseSeeder & BillingAndReportsDemoSeeder
│   ├── routes/
│   │   ├── api.php                   # Endpoint API v1 (/api/v1/*)
│   │   └── console.php               # Registrasi schedule harian billing
│   └── tests/Feature/                # PHPUnit Feature Tests (59 tests)
│
├── web/                              # React + TypeScript + Vite Frontend
│   ├── src/
│   │   ├── components/               # Sidebar, TopBar, DateInput (dd/mm/yyyy), PrintableReceipt, Modals
│   │   ├── lib/                      # Axios client, TypeScript DTOs, formatDate, fleetAlerts
│   │   ├── views/                    # Telemetry, FrontOffice, Rentals, Garage, Finance, Reports, MasterOps, dll.
│   │   └── App.tsx                   # Routing & state bootstrap
│   ├── index.html                    # HTML root (lang="id")
│   └── package.json
│
├── docs/                             # Dokumentasi proyek
├── DESIGN.md                         # Panduan desain sistem UI AutoFleet.IQ
└── README.md
```

---

## ⚙️ Prasyarat Sistem

Pastikan perangkat Anda telah terpasang:
- **PHP:** Versi `>= 8.3` (dengan ekstensi `pdo_pgsql` / `pdo_sqlite`, `openssl`, `mbstring`)
- **Composer:** Versi terbaru
- **Node.js & npm:** Node.js `>= 20.x`
- **Database:** PostgreSQL / Supabase (direkomendasikan) atau SQLite

---

## 🏁 Panduan Memulai (Getting Started)

### 1. Klon Repositori
```bash
git clone https://github.com/gunawan830/fleet-rental-system.git
cd fleet-rental-system
```

### 2. Setup Backend (`backend/`)
```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
```

Sesuaikan konfigurasi database di `backend/.env`, lalu jalankan migrasi & seeder:
```bash
php artisan migrate --force
php artisan db:seed
```

*(Opsional)* Jika database sudah memiliki data awal dan hanya ingin mengisi data skenario uji **Postpaid, Kontrak Tahunan, & Laporan `/reports`**:
```bash
php artisan db:seed --class=BillingAndReportsDemoSeeder --force
```

Jalankan server API backend:
```bash
php artisan serve --port=8000
```

### 3. Jalankan Scheduler Invoice Bulanan (Opsional / Produksi)
Penjadwalan otomatis harian (`00:15`) untuk menerbitkan invoice bulanan kontrak tahunan dan menandai invoice jatuh tempo sebagai `overdue`:
```bash
# Worker scheduler lokal
php artisan schedule:work

# Atau jalankan / simulasikan langsung via CLI
php artisan rentals:process-billing
php artisan rentals:process-billing --as-of="2027-02-28 09:00:00"
```
*(Tersedia juga tombol **Jalankan / Simulasi Cron** langsung di halaman **Laporan & Insight → Tab Piutang & Termin Tahunan**).*

### 4. Setup & Jalankan Frontend (`web/`)
Buka terminal baru pada direktori `web/`:
```bash
cd web
npm install
npm run dev
```

Aplikasi dapat diakses melalui:
- **Frontend Dashboard:** [http://localhost:5173](http://localhost:5173)
- **Backend REST API:** `http://localhost:8000/api/v1`

---

## 🔐 Konfigurasi Environment

Contoh konfigurasi utama pada `backend/.env`:

```ini
APP_NAME="AutoFleet.IQ"
APP_ENV=local
APP_DEBUG=true
APP_URL=http://localhost:8000

APP_LOCALE=id
APP_FALLBACK_LOCALE=id
APP_FAKER_LOCALE=id_ID

# Gunakan SQLite atau PostgreSQL (Supabase Session Pooler)
DB_CONNECTION=pgsql
DB_HOST=aws-0-ap-southeast-1.pooler.supabase.com
DB_PORT=5432
DB_DATABASE=postgres
DB_USERNAME=postgres.<your-project-ref>
DB_PASSWORD=<your-database-password>
DB_SSLMODE=require
```

---

## 🧪 Pengujian & Jaminan Mutu

Repositori ini dilengkapi 59 *automated tests* (`631 assertions`) untuk menjamin akurasi bisnis dan keamanan data:

```bash
# Jalankan seluruh PHPUnit Feature & Unit Tests
cd backend
php artisan test

# Type-check TypeScript & build produksi Frontend
cd ../web
npm run build
```

Cakupan pengujian meliputi:
- 💳 **Postpaid & Recurring Billing Test:** Validasi guardrail deposit postpaid, konsolidasi tagihan pengembalian, cicilan invoice parsial *zero-sum*, skema kontrak tahunan 12 termin (`addMonthsNoOverflow`), idempotensi cron, serta *pro-rata arrears*.
- 📊 **Reports & Analytics Test:** Verifikasi RBAC `/reports/*`, perhitungan KPI eksekutif, utilisasi armada, bucket AR Aging, serta proteksi *CSV formula injection*.
- 🏦 **Deposit Escrow & Finance Test:** Rekonsiliasi deposit parsial/penuh, *approval adjustment*, *void* transaksi, dan integritas P&L.
- 🛡️ **RBAC, PII Masking & Security Hardening:** Otorisasi permission granular Spatie, audit log, serta pencegahan konflik jadwal unit/supir.

---

## ☕ Dukungan & Donasi

Jika Anda merasa proyek ini bermanfaat, membantu operasional usaha rental Anda, atau menjadi referensi belajar pengembangan sistem berbasis Laravel & React, Anda dapat memberikan dukungan dan apresiasi kopi melalui tautan berikut:

👉 **[Dukung AutoFleet.IQ di Saweria](https://saweria.co/gunawan830)**  
*(URL: `https://saweria.co/gunawan830`)*

Setiap dukungan sangat berarti untuk kelangsungan pemeliharaan, riset, dan pengembangan fitur-fitur baru ke depannya. Terima kasih banyak atas dukungan Anda! ❤️

---

<p align="center">
  Dibuat dengan ❤️ oleh <b>Pandekode Studio</b><br>
  <i>Precision Fleet Operations, Telemetry & Financial Governance</i>
</p>
#   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 #   f l e e t - r e n t a l - s y s t e m  
 