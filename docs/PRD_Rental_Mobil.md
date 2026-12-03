# Product Requirement Document (PRD)
## Aplikasi Penyewaan Mobil (Car Rental Management System)


"mcpServers": {
    "stitch": {
      "url": "https://stitch.googleapis.com/mcp",
      "headers": {
        "X-Goog-Api-Key": "AQ.Ab8RN6KCE1a527t4RWtfHZw3exk1N_fM9rtrTS2gct3betx4Ew"
      }
    }
  }

### 1. Dokumen Control & Ringkasan Eksekutif
* **Nama Produk:** Sistem Manajemen Rental Mobil (Car Rental Fleet & Financial System)
* **Target Pengguna:** Pemilik Bisnis Rental, Manajer Armada (*Fleet Manager*), Staf Operasional / Garasi, Kasir / Tim Keuangan.
* **Tujuan Utama:** Membangun platform manajemen rental mobil yang mengintegrasikan pengelolaan inventaris & status kendaraan, pelacakan lokasi real-time via GPS hardware, pencegahan penggelapan/pencurian (*anti-theft & fail-safe engine cut-off*), serta modul akunting otomatis per unit kendaraan.

---

### 2. Sasaran & Parameter Keberhasilan (KPIs)
* **Armada & Inventaris:** Eliminasi 100% resiko *double booking* melalui alur *state machine* status kendaraan yang terstruktur.
* **Keamanan Armada:** Deteksi anomali (keluar *geofence*, pemutusan daya GPS, *overdue*) real-time dengan latency kurang dari 5 detik.
* **Keuangan & Akunting:** Otoromatisasi pencatatan pencatatan jurnal (pemasukan, denda, deposit, pengeluaran unit) berbasis *database transaction* (garansi 0% selisih data kas/bank dengan kontrak sewa).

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
   * **Telemetry Inspector Pengemudi Aktif:** Menampilkan foto profil (`photo_url`), nama, kode/tipe pengemudi (`Supir Tetap` / `Freelance`) untuk sewa *Dengan Sopir*, atau nama penyewa (*Lepas Kunci*) beserta kode kontrak tanpa mengekspos PII sensitif.
2. **Deteksi Anomali / Alerting:**
   * Peringatan otomatis jika: GPS dicabut/power cut (*tamper alert*), kendaraan keluar batas wilayah (*geofence violation*), atau keterlambatan pengembalian (*overdue alert*).
3. **Mekanisme Engine Cut-Off (Anti-Pencurian Aman):**
   * **Fail-Safe Rule:** Perintah pemutusan mesin hanya dieksekusi oleh sistem jika kecepatan kendaraan **0 km/jam** atau `< 5 km/jam` (kondisi berhenti aman).
   * **Mekanisme 2-Tahap:** *Arm/Standby* (mesin akan terkunci saat mati) dan *Immediate Cut-off* (hanya untuk kondisi darurat terverifikasi).
   * **Fitur Restore:** Pemulihan sistem kelistrikan/BBM secara instan via dashboard admin.
   * **Multi-GPS Strategy:** Mendukung penggunaan GPS Utama (*Hardwired* terhubung ke aki & relay cut-off, misal Concox GT06N / Teltonika FMB920) serta GPS Cadangan (*Covert Magnet Tracker* tersembunyi berdaya baterai).

#### C. Modul Akunting & Keuangan (*Financial & Accounting*)
1. **Pemasukan (*Income*):**
   * Biaya sewa utama (per jam, *half-day*, harian, mingguan, bulanan, tahunan), pelunasan sewa, *overtime*, denda keterlambatan, biaya kompensasi kerusakan, paket *All-In*, wisata, dan *shuttle*/proyek.
   * **Skema Tagihan & Piutang:** Mendukung pembayaran *Prepaid Lunas*, *Invoice Bulanan*, dan *Corporate PO* (`rental_invoices`), dengan pemisahan otomatis antara Pemasukan Terealisasi (`paid`) dan Piutang Invoice Belum Lunas (`pending_receivables`) pada laporan Laba/Rugi.
   * **Penanganan Deposit (Titipan):** Pencatatan uang muka/deposit jaminan dipisahkan dari pendapatan bersih sampai kontrak dinyatakan selesai.
2. **Pengeluaran (*Expense*):**
   * Biaya operasional langsung per unit: Servis/oli/ban (`maintenance`), perpanjangan STNK/asuransi, kuota GPS.
   * Biaya perjalanan & sopir otomatis: Pengeluaran Tol, BBM, Parkir, Makan/Akomodasi Sopir (`trip_operational_expense`), Gaji Supir Tetap (`driver_payroll`), dan Fee Trip Supir Non-Tetap (`driver_trip_fee`).
   * Biaya operasional umum: Gaji karyawan, sewa garasi, listrik, internet.
3. **Laporan & Analytics:**
   * Laporan Laba/Rugi (*Profit & Loss*) per periode dilengkapi rekap **Pemasukan & Beban per Kategori** serta filter jurnal transaksi.
   * **Profitability per Mobil:** Rekap real-time pendapatan bersih dikurangi total biaya operasional (termasuk perawatan, biaya perjalanan, dan fee sopir) per unit kendaraan.

#### D. Modul Front Office (POS), Layanan Multi-Model & Cetak Struk Multi-Printer
1. **Layanan Penyewaan Multi-Model (`RentalPricingService` & `VehicleRatePlan`):**
   * **Sistem Pengemudi:** *Lepas Kunci* (`self_drive`) dan *Dengan Sopir* (`with_driver`) dengan penguncian status supir (`available` $\leftrightarrow$ `on_duty`) untuk mencegah *double assignment*.
   * **Variasi Durasi:** Per Jam (`hourly`), *Half-Day* 12 Jam (`half_day`), Harian (`daily`), Mingguan (`weekly`), Bulanan (`monthly`), dan Tahunan (`yearly`).
   * **Paket Layanan:** Reguler (`standard`), *All-In Full Service* (`all_in`), Wisata / *City Tour* (`tour`), *Shuttle* & Proyek Khusus (`shuttle_project`), serta *Carsharing Hub* (`carsharing` dengan opsi garasi ambil dan garasi kembali berbeda).
   * Kalkulator tarif server-side menghasilkan itemisasi biaya (`rental_line_items`) secara transparan sebelum transaksi disimpan.
2. **Front Office POS & Cetak Struk Multi-Printer:**
   * Peran kasir (`front_office`) untuk input transaksi sewa 1-klik sekaligus serah uang jalan dan cetak struk.
   * Mendukung profil cetak **Thermal 58mm**, **Thermal 80mm**, **Dot Matrix (Continuous)**, dan **Inkjet/Laser (A4/A5)**.
   * Setiap pencetakan ulang menaikkan penghitung (`receipt_print_count`), memberi watermark `*** COPY / REPRINT #n ***`, mencatat *Audit Log*, dan tetap menyamarkan PII (HP & No. KTP) di kertas struk.

#### E. Modul Master Supir, Uang Jalan Multi-Instrumen & Payroll
1. **Master Supir Tetap vs Non-Tetap (`drivers`):**
   * **Supir Tetap (`permanent`):** Dibayar secara periodik (bulanan/mingguan) menggunakan gaji pokok + lembur/bonus. Diprioritaskan dalam antrean penugasan sopir.
   * **Supir Non-Tetap / Freelance (`freelance`):** Dibayar *per trip* setelah kontrak sewa selesai berdasarkan tarif harian/per jam + lembur, dengan masking informasi gaji/rekening untuk peran non-Owner/Finance.
2. **Dompet Operasional & Uang Jalan (`operational_wallets` & `driver_trip_advances`):**
   * Mendukung instrumen **Kas Tunai (`cash_box`)**, **Kartu e-Toll (`e_toll_card`)**, dan **Saldo MyPertamina (`mypertamina`)** dengan mekanisme top-up idempoten.
   * Pencairan uang jalan memotong saldo `cash_box` secara atomik, sementara pencatatan biaya lapangan (Tol, BBM, Parkir, Makan, Penginapan) memotong saldo e-Toll/MyPertamina terkait secara real-time.
   * Proses *Settlement Uang Jalan* menghitung pengembalian sisa tunai ke kas atau *reimburse* jika kurang, serta memposting total biaya perjalanan ke Laporan Laba/Rugi.

#### F. Pengaturan Global, Multi-Garasi, Manajemen User/Role, Media Upload & UI
* Konfigurasi identitas perusahaan untuk kop/footer struk (`company_settings`), titik koordinat multi-garasi/pool (`garages`), manajemen pengguna dan Spatie Roles/Permissions khusus `owner`.
* Dropdown avatar pada TopBar (Profil & Ubah Password, Pengaturan Global, Kelola User, Kelola Role, Modal Konfirmasi Logout) serta Theme Switcher (Dark/Light mode).
* **Upload Media Foto (`ImageUploadField`):** Seluruh input foto (profil supir, foto inspeksi/checkpoint armada, temuan inspeksi garasi, foto nota bengkel Work Order, dan foto bukti insiden) menggunakan upload file langsung (bukan input URL teks) yang mendukung **Drag & Drop** pada web desktop serta akses **Galeri & Kamera** langsung (`capture="environment"`) pada browser mobile.

---

### 4. Non-Functional Requirements (NFR)
* **Security & Auditability:** Seluruh aksi sensitif (khususnya *engine cut-off*, *top-up*/settlement dompet, payroll supir, dan cetak struk) wajib mencatat *Audit Log* permanen (User ID, IP Address, Vehicle ID, Alasan, Timestamp, & Device Ack). Otorisasi menggunakan Role-Based Access Control (RBAC) berbasis `spatie/laravel-permission`.
* **Reliability:** Transaksi sewa, pencairan/settlement uang jalan, pelunasan invoice, dan akunting menggunakan *Atomic Database Transaction* (`DB::transaction`) dengan `lockForUpdate()` dan `idempotency_key` untuk mencegah kondisi balap (*race condition*) dan pencatatan ganda.
* **Performance:** Halaman Peta Live sanggup menerima pembaruan posisi tanpa membebani browser melalui teknik throttling/batching broadcast.