# Product Requirement Document (PRD)
## Aplikasi Penyewaan Mobil (Car Rental Management System)

### 1. Dokumen Control & Ringkasan Eksekutif
* **Nama Produk:** Sistem Manajemen Rental Mobil (Car Rental Fleet & Financial System)
* **Target Pengguna:** Pemilik Bisnis Rental, Manajer Armada (*Fleet Manager*), Staf Operasional / Garasi, Kasir / Tim Keuangan, dan Petugas Lapangan.
* **Tujuan Utama:** Membangun platform manajemen rental mobil yang mengintegrasikan pengelolaan inventaris & status kendaraan, pelacakan lokasi real-time via GPS hardware, pencegahan penggelapan/pencurian (*anti-theft & fail-safe engine cut-off*), modul akunting otomatis per unit kendaraan, keamanan data tingkat tinggi, serta kapabilitas kerja offline (*offline-first mobile app*).

---

### 2. Sasaran & Parameter Keberhasilan (KPIs)
* **Armada & Inventaris:** Eliminasi 100% resiko *double booking* melalui alur *state machine* status kendaraan yang terstruktur.
* **Keamanan Armada:** Deteksi anomali (keluar *geofence*, pemutusan daya GPS, *overdue*) real-time dengan latency kurang dari 5 detik.
* **Keuangan & Akunting:** Otomatisasi pencatatan pencatatan jurnal (pemasukan, denda, deposit, pengeluaran unit) berbasis *database transaction* (garansi 0% selisih data kas/bank dengan kontrak sewa).
* **Proteksi Data & Privasi:** Enkripsi data sensitif (KTP/Identitas Penyewaan & Rekening Finansial) 100% *encrypted at rest* (AES-256) dan penyembunyian (*masking*) pada UI non-otorisasi.
* **Resiliensi Operasional Offline:** Staf lapangan/garasi tetap dapat melakukan *check-in*, inspeksi kondisi unit, dan mencatat pengeluaran lokal saat jaringan internet terputus tanpa ada data yang hilang (*zero data loss*).

---

### 3. Modul & Fitur Utama

#### A. Modul Inventaris & Status Armada (*Fleet & Inventory Management*)
1. **Master Data Kendaraan:**
   * Informasi detail: Plat Nomor, Merk/Model, Tahun, Transmisi, Warna, No. Rangka/Mesin, Masa STNK/Pajak, Odometer Terakhir.
2. **State Machine Status Kendaraan:**
   * `Tersedia` (*Available*): Siap disewakan, lolos pengecekan inspeksi.
   * `Disewa` (*Rented*): Aktif dalam masa sewa (lepas kunci atau dengan driver).
   * `Di Garasi` (*In Garage / Maintenance*): Dalam perawatan, servis rutin, pembersihan, atau cuci/inspeksi pasca-sewa.
3. **Workflow Transisi Status:**
   * Perubahan status dilakukan melalui checkpoint terstruktur (disertai timestamp, log petugas, dan lampiran foto kondisi/inspeksi).

#### B. Modul Pelacakan GPS & Antisipasi Pencurian (*GPS Tracking & Anti-Theft*)
1. **Pelacakan Real-time:**
   * Pemantauan lokasi armada pada peta interaktif berbasis WebSocket streaming.
   * Menyimpan histori perjalanan (*route replay*) dan telemetry (kecepatan, heading, status ACC/mesin, tegangan aki).
   * **Telemetry Inspector Pengemudi Aktif:** Panel inspektor unit menampilkan foto profil (`photo_url`), nama pengemudi, kode/status kepegawaian (*Supir Tetap* / *Freelance*) pada sewa *Dengan Sopir*, atau identitas penyewa (*Lepas Kunci*) dan kode kontrak aktif tanpa mengekspos nomor HP/KTP.
2. **Deteksi Anomali / Alerting:**
   * Peringatan otomatis jika: GPS dicabut/power cut (*tamper alert*), kendaraan keluar batas wilayah (*geofence violation*), atau keterlambatan pengembalian (*overdue alert*).
3. **Mekanisme Engine Cut-Off (Anti-Pencurian Aman):**
   * **Fail-Safe Rule:** Perintah pemutusan mesin hanya dieksekusi oleh sistem jika kecepatan kendaraan **0 km/jam** atau `< 5 km/jam` (kondisi berhenti aman).
   * **Mekanisme 2-Tahap:** *Arm/Standby* (mesin akan terkunci saat mati) dan *Immediate Cut-off* (hanya untuk kondisi darurat terverifikasi).
   * **Fitur Restore:** Pemulihan sistem kelistrikan/BBM secara instan via dashboard admin.
   * **Multi-GPS Strategy:** Mendukung penggunaan GPS Utama (*Hardwired* terhubung ke aki & relay cut-off, misal Concox GT06N / Teltonika FMB920) serta GPS Cadangan (*Covert Magnet Tracker* tersembunyi berdaya baterai).

#### C. Modul Akunting & Keuangan (*Financial & Accounting*)
1. **Pemasukan (*Income*) & Tagihan Multi-Skema:**
   * Biaya sewa multi-durasi (per jam, *half-day*, harian, mingguan, bulanan, tahunan), paket *All-In*, wisata, *shuttle*/proyek, *carsharing*, denda keterlambatan, dan klaim kerusakan.
   * **Skema Pembayaran (`billing_cycle`):** Mendukung *Prepaid Lunas*, *Invoice Bulanan* (`monthly_invoice`), dan *Corporate PO* (`corporate_po`) melalui `rental_invoices`, dengan pemisahan real-time antara pemasukan terealisasi (`paid`) dan piutang belum lunas (`pending_receivables`) pada P&L.
   * **Penanganan Deposit (Titipan):** Pencatatan uang muka/deposit jaminan dipisahkan dari pendapatan bersih sampai kontrak dinyatakan selesai (`held` $\rightarrow$ `refunded`/`applied`).
2. **Pengeluaran (*Expense*):**
   * Biaya perawatan langsung per unit: *Maintenance Work Order* (servis/oli/ban/perbaikan), perpanjangan STNK/asuransi, kuota GPS.
   * Biaya perjalanan & supir terotomasi: Settlement pengeluaran tol, BBM, parkir, & akomodasi supir (`trip_operational_expense`), gaji supir tetap (`driver_payroll`), dan fee trip supir *freelance* (`driver_trip_fee`).
   * Biaya operasional umum: Gaji staf, sewa garasi, listrik, internet.
3. **Laporan & Analytics:**
   * Laporan Laba/Rugi (*Profit & Loss*) per periode lengkap dengan **Rekap Pemasukan & Beban per Kategori** serta filter jurnal transaksi.
   * **Profitability per Mobil:** Rekap real-time pendapatan terealisasi dikurangi total biaya operasional per unit kendaraan.

#### D. Modul Front Office (POS), Layanan Multi-Model & Cetak Struk
1. **Layanan Penyewaan Multi-Model (`RentalPricingService` & `VehicleRatePlan`):**
   * **Sistem Pengemudi:** *Lepas Kunci* (`self_drive`) dan *Dengan Sopir* (`with_driver`, memprioritaskan penugasan supir tetap dan mengunci status `on_duty` $\leftrightarrow$ `available`).
   * **Variasi Durasi:** Per Jam (`hourly`), Setengah Hari 12 Jam (`half_day`), Harian (`daily`), Mingguan (`weekly`), Bulanan (`monthly`), dan Tahunan (`yearly`).
   * **Paket Layanan:** Reguler (`standard`), *All-In Full Service* (`all_in`), Wisata / *City Tour* (`tour`), *Shuttle* & Proyek Khusus (`shuttle_project`), serta *Carsharing Hub* (`carsharing` dengan opsi garasi ambil & kembali berbeda).
   * Rincian tarif dihitung di backend ke dalam `rental_line_items` secara transparan sebelum transaksi dikunci.
2. **Front Office POS & Cetak Struk Multi-Printer:**
   * Peran kasir (`front_office`) untuk checkout 1-klik (termasuk opsional pencairan uang jalan sopir) dan cetak struk instan.
   * Mendukung format **Thermal 58mm**, **Thermal 80mm**, **Dot Matrix (Continuous)**, dan **Inkjet/Laser (A4/A5)**.
   * Setiap pencetakan ulang menaikkan `receipt_print_count`, menampilkan tanda `*** COPY / REPRINT #n ***`, mencatat *Audit Log*, serta tetap menyamarkan PII penyewa di struk.

#### E. Modul Supir, Dompet Operasional, Uang Jalan & Payroll
1. **Manajemen Supir Tetap & Non-Tetap (`drivers`):**
   * **Supir Tetap (`permanent`):** Digaji periodik bulanan/mingguan (`base_salary` + lembur/bonus) dan diprioritaskan pada antrean penugasan sopir.
   * **Supir Non-Tetap / Freelance (`freelance`):** Dibayar per trip saat sewa selesai berdasarkan tarif trip harian/per jam dan jam lembur (`trip_rate_daily`, `trip_rate_hourly`, `overtime_rate_per_hour`).
   * Data sensitif supir (Telepon, No. SIM, Rekening, dan Gaji) terenkripsi dan di-masking untuk akun non-Owner/Finance.
2. **Dompet Operasional & Uang Jalan (`operational_wallets`, `driver_trip_advances`, `driver_trip_expenses`):**
   * Mendukung **Kas Tunai (`cash_box`)**, **Kartu e-Toll (`e_toll_card`)**, dan **Akun MyPertamina (`mypertamina`)** dengan fitur top-up idempoten.
   * Pencairan uang jalan memotong saldo `cash_box` secara atomik; pencatatan biaya tol/BBM/parkir/makan lapangan memotong saldo `e_toll_card` atau `mypertamina` secara langsung; settlement mengembalikan sisa kas atau membayar *reimburse* dan memposting biaya operasional ke Laba/Rugi.

#### F. Pengaturan Global Perusahaan, Multi-Garasi, Media Upload & Tata Kelola Akses
* Pengelolaan profil perusahaan untuk struk (`company_settings`), titik koordinat multi-garasi (`garages`), manajemen pengguna & *Spatie Roles/Permissions* khusus `owner`, dropdown profil/ubah password, modal konfirmasi logout, serta *Theme Switcher* (Dark/Light Mode).
* **Upload Media Foto Terpadu (`ImageUploadField`):** Penggantian seluruh input URL gambar menjadi unggah berkas (`multipart/form-data` ke `/api/v1/uploads/image`) dengan fitur **Drag & Drop** untuk versi web desktop serta tombol pilih **Galeri & Kamera Langsung** (`capture="environment"`) untuk perangkat mobile pada profil supir, foto checkpoint/inspeksi unit, nota Work Order, dan bukti insiden.

---

### 4. Keamanan Data Finansial & Operasional

1. **Enkripsi Data Sensitif (Data at Rest & In Transit):**
   * Data finansial (nomor rekening, bukti transfer) dan data identitas pelanggan (No. KTP, SIM, Foto Dokumen) dienkripsi menggunakan standar **AES-256-GCM** sebelum disimpan ke database backend (*Field-Level Encryption*).
   * Seluruh komunikasi data REST API dan WebSocket wajib menggunakan **TLS 1.3 / HTTPS**.
2. **Data Masking & Privacy (Role-Based Display):**
   * Petugas Garasi/Lapangan tidak dapat melihat rincian nominal pembayaran, margin profit, atau data finansial penyewa (hanya melihat status sewa & unit).
   * Nomor telepon dan dokumen identitas disamarkan (contoh: `3271******0002` / `0812****890`) untuk akun pengguna non-admin/owner.
3. **Keamanan Transaksi Finansial:**
   * Pembatalan/penyesuaian (*adjustment*) catatan keuangan yang sudah lunas membutuhkan persetujuan (*approval*) dari Super Admin/Owner.
   * Pencegahan transaksi ganda (*Idempotency Key*) pada setiap request HTTP POST pencatatan pembayaran/sewa.
4. **Audit Trail Komprehensif:**
   * Sistem mencatat log immutable untuk setiap aksi baca/tulis/ubah (*CRUD*) data finansial dan status keamanan kendaraan (User ID, Timestamp, IP Address, Device Fingerprint, Old Value, New Value).

---

### 5. Strategi & Kapabilitas Sinkronisasi Data Offline (*Offline-First*)

1. **Kasus Penggunaan Operasional Offline (Mobile App Petugas Garasi/Driver):**
   * Melakukan check-in/check-out unit di lokasi tanpa sinyal internet (garasi bawah tanah / daerah terpencil).
   * Pencatatan inspeksi fisik, upload foto kondisi unit lokal, pencatatan biaya operasional mendadak (misal: BBM/E-toll), dan pembacaan data unit tercache.
2. **Mekanisme Antrean Lokal (*Offline Queue & Store-and-Forward*):**
   * Semua aksi pengguna saat offline disimpan dalam database lokal terenkripsi pada perangkat mobile (SQLite / WatermelonDB).
   * Aksi ditandai dengan status `pending_sync` dan dimasukkan ke dalam antrean *Persistent Task Queue*.
3. **Autosinkronisasi Latar Belakang (*Background Auto-Sync*):**
   * Ketika perangkat mendeteksi koneksi internet kembali aktif (*network listener trigger*), antrean lokal akan dikirim secara berurutan ke backend server.
   * Setiap request offline disertai `offline_transaction_id` (UUID v4) dan `client_timestamp` asli saat aksi dilakukan.
4. **Strategi Resolusi Konflik (*Conflict Resolution*):**
   * **Aturan Status Unit (State Machine):** Server memvalidasi timestamp dan integritas transisi status. Jika ada perbedaan, server menggunakan pendekatan *Last-Write-Wins (LWW)* untuk inspeksi, tetapi *Server-Authoritative Override* untuk status sewa (mencegah bentrok sewa).
   * **Tampilan Status Sync:** UI aplikasi mobile menampilkan indikator badge `Belum Tersinkronkan (Pending Sync)` untuk memberi transparansi kepada petugas.

---

### 6. Non-Functional Requirements (NFR)
* **Security & Auditability:** Seluruh aksi sensitif (khususnya *engine cut-off* & perubahan jurnal) wajib mencatat *Audit Log* permanen (User ID, IP Address, Vehicle ID, Alasan, Timestamp, & Device Ack). Otorisasi menggunakan Role-Based Access Control (RBAC).
* **Reliability:** Transaksi sewa dan akunting menggunakan *Atomic Database Transaction* (`DB::transaction`) untuk mencegah inkonsistensi data.
* **Performance:** Halaman Peta Live sanggup menerima pembaruan posisi tanpa membebani browser melalui teknik throttling/batching broadcast.
* **Resiliency:** Aplikasi mobile dapat beroperasi tanpa internet hingga 72 jam secara kontinu tanpa kehilangan data transaksi lokal.