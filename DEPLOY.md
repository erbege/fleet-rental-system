# 🚀 Panduan Deploy Lokal ke Publik via Cloudflare Tunnel (`pandekode-tunnel`)

Panduan ini menjelaskan langkah demi langkah deployment **AutoFleet.IQ** (`backend/` Laravel + `web/` React Vite) pada server lokal / VPS yang sudah terpasang **Nginx** dan **PM2**, untuk diakses dari jaringan luar secara aman melalui **Cloudflare Tunnel (`pandekode-tunnel`)** pada domain **`https://fleet.pandekode.my.id`**.

---

## 1. Arsitektur Jaringan & Routing

```text
Internet (HTTPS)
   │
   ▼
Cloudflare Edge (fleet.pandekode.my.id)
   │  [Encrypted Tunnel: pandekode-tunnel]
   ▼
cloudflared daemon (di server lokal/VPS)
   │  http://127.0.0.1:8080
   ▼
Nginx (Single Entry Point — Same-Origin, bebas masalah CORS)
   ├── /            ──▶  web/dist/ (Static React SPA + try_files fallback)
   ├── /api/*       ──▶  backend/public/index.php (PHP-FPM)
   └── /storage/*   ──▶  backend/public/storage/ (Foto inspeksi & bukti deposit)

PM2 Process Manager
   ├── autofleet-scheduler  ──▶  php artisan schedule:work (Cron invoice bulanan)
   ├── autofleet-queue      ──▶  php artisan queue:work
   └── pandekode-tunnel     ──▶  cloudflared tunnel run pandekode-tunnel (opsional jika tidak pakai systemd)
```

> **Mengapa menggunakan Nginx sebagai satu pintu?**  
> Frontend `web/src/lib/api.ts` menggunakan `baseURL: '/api/v1'` (relative path). Dengan Nginx melayani `web/dist` sekaligus meneruskan `/api` ke Laravel pada domain yang sama (`https://fleet.pandekode.my.id`), aplikasi berjalan **same-origin** tanpa perlu konfigurasi CORS lintas domain.

---

## 2. Prasyarat Server Lokal / VPS

Pastikan komponen berikut sudah tersedia di server (Ubuntu/Debian Linux):
- **Nginx** (sudah terpasang)
- **PM2** (`npm install -g pm2`, sudah terpasang)
- **PHP 8.3+** beserta **PHP-FPM** dan ekstensi wajib:
  ```bash
  sudo apt update
  sudo apt install -y php8.3-fpm php8.3-cli php8.3-pgsql php8.3-sqlite3 php8.3-mbstring php8.3-xml php8.3-curl php8.3-zip php8.3-bcmath unzip
  ```
- **Composer** & **Node.js 20+**
- **cloudflared** (Cloudflare Tunnel CLI) dengan tunnel bernama **`pandekode-tunnel`**

---

## 3. Persiapan Aplikasi (`backend` & `web`)

### A. Klon & Tempatkan Proyek
```bash
sudo mkdir -p /var/www/fleet-rental-system
sudo chown -R $USER:$USER /var/www/fleet-rental-system
git clone https://github.com/erbege/fleet-rental-system.git /var/www/fleet-rental-system
cd /var/www/fleet-rental-system
```

### B. Setup Backend Laravel (`backend/`)
```bash
cd /var/www/fleet-rental-system/backend
composer install --no-dev --optimize-autoloader
cp .env.example .env
php artisan key:generate
```

Edit `backend/.env` untuk lingkungan produksi:
```ini
APP_NAME="AutoFleet.IQ"
APP_ENV=production
APP_KEY=base64:... # otomatis terisi oleh key:generate
APP_DEBUG=false
APP_URL=https://fleet.pandekode.my.id

APP_LOCALE=id
APP_FALLBACK_LOCALE=id
APP_FAKER_LOCALE=id_ID

# Database PostgreSQL (Supabase Session Pooler / PostgreSQL Lokal)
DB_CONNECTION=pgsql
DB_HOST=aws-0-ap-southeast-1.pooler.supabase.com
DB_PORT=5432
DB_DATABASE=postgres
DB_USERNAME=postgres.<project-ref>
DB_PASSWORD=<password-database>
DB_SSLMODE=require
```

Jalankan migrasi, seeder (jika database masih kosong), storage symlink, dan cache konfigurasi:
```bash
php artisan migrate --force
# Jalankan seeder hanya saat inisialisasi awal:
# php artisan db:seed --force

php artisan storage:link
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

Atur kepemilikan folder agar PHP-FPM (`www-data`) dapat menulis log, cache, dan upload foto:
```bash
sudo chown -R www-data:www-data /var/www/fleet-rental-system/backend/storage /var/www/fleet-rental-system/backend/bootstrap/cache
sudo chmod -R 775 /var/www/fleet-rental-system/backend/storage /var/www/fleet-rental-system/backend/bootstrap/cache
```

### C. Build Produksi Frontend (`web/`)
```bash
cd /var/www/fleet-rental-system/web
npm ci
npm run build
```
Hasil build statis siap saji akan berada di `/var/www/fleet-rental-system/web/dist`.

---

## 4. Konfigurasi Nginx

Buat berkas site baru `/etc/nginx/sites-available/fleet.pandekode.my.id`:

```bash
sudo nano /etc/nginx/sites-available/fleet.pandekode.my.id
```

Isi dengan konfigurasi berikut (mendengarkan di `127.0.0.1:8080` agar hanya menerima trafik dari Cloudflare Tunnel, tidak mengekspos port secara langsung ke internet):

```nginx
server {
    listen 127.0.0.1:8080;
    server_name fleet.pandekode.my.id;

    root /var/www/fleet-rental-system/web/dist;
    index index.html;

    client_max_body_size 20M;

    # Header keamanan dasar
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;

    # 1. Teruskan seluruh request API Laravel (/api/*) ke PHP-FPM
    location ^~ /api {
        try_files $uri $uri/ @laravel_api;
    }

    location @laravel_api {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME /var/www/fleet-rental-system/backend/public/index.php;
        fastcgi_param SCRIPT_NAME /index.php;
        fastcgi_param REQUEST_URI $request_uri;
        fastcgi_pass unix:/run/php/php8.3-fpm.sock;
        fastcgi_read_timeout 60s;
    }

    # 2. Akses berkas upload foto inspeksi & bukti deposit (/storage/*)
    location ^~ /storage {
        alias /var/www/fleet-rental-system/backend/public/storage;
        expires 30d;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # 3. Cache aset statis hasil build Vite
    location ^~ /assets {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # 4. Fallback React Router SPA
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

> **Catatan:** Periksa nama socket PHP-FPM di server Anda dengan `ls /run/php/`. Jika versi PHP berbeda (misal `php8.4-fpm.sock`), sesuaikan baris `fastcgi_pass`.

Aktifkan konfigurasi dan reload Nginx:
```bash
sudo ln -s /etc/nginx/sites-available/fleet.pandekode.my.id /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

---

## 5. Konfigurasi PM2 (Scheduler, Queue & Tunnel)

Buat berkas `/var/www/fleet-rental-system/ecosystem.config.cjs`:

```javascript
module.exports = {
  apps: [
    {
      name: 'autofleet-scheduler',
      cwd: '/var/www/fleet-rental-system/backend',
      script: 'php',
      args: 'artisan schedule:work',
      interpreter: 'none',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,
    },
    {
      name: 'autofleet-queue',
      cwd: '/var/www/fleet-rental-system/backend',
      script: 'php',
      args: 'artisan queue:work --sleep=3 --tries=3 --timeout=90',
      interpreter: 'none',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,
    },
    // Aktifkan blok di bawah ini HANYA jika cloudflared dijalankan via PM2 (bukan systemd service)
    // {
    //   name: 'pandekode-tunnel',
    //   script: 'cloudflared',
    //   args: 'tunnel run pandekode-tunnel',
    //   interpreter: 'none',
    //   autorestart: true,
    //   restart_delay: 5000,
    // },
  ],
};
```

Jalankan & simpan konfigurasi PM2 agar otomatis aktif saat server restart:
```bash
cd /var/www/fleet-rental-system
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

---

## 6. Konfigurasi Cloudflare Tunnel (`pandekode-tunnel`)

### A. Daftarkan Route DNS Subdomain
Jalankan perintah berikut di server (atau atur via Cloudflare Zero Trust Dashboard → *Networks → Tunnels → pandekode-tunnel → Public Hostname*):
```bash
cloudflared tunnel route dns pandekode-tunnel fleet.pandekode.my.id
```

### B. Tambahkan Ingress Rule pada Config Tunnel
Edit file konfigurasi tunnel (biasanya `/etc/cloudflared/config.yml` atau `~/.cloudflared/config.yml`):

```yaml
tunnel: pandekode-tunnel
credentials-file: /root/.cloudflared/<TUNNEL-UUID>.json

ingress:
  - hostname: fleet.pandekode.my.id
    service: http://127.0.0.1:8080
    originRequest:
      noTLSVerify: true
      httpHostHeader: fleet.pandekode.my.id

  # Pertahankan hostname lain yang sudah ada di pandekode-tunnel di sini...

  # Wajib: catch-all rule di baris paling bawah
  - service: http_status:404
```

Restart service `cloudflared` (atau `pm2 restart pandekode-tunnel` jika memakai PM2):
```bash
sudo systemctl restart cloudflared
sudo systemctl status cloudflared
```

> **Penting (Anti Redirect Loop):**  
> Karena Nginx mendengarkan HTTP lokal (`127.0.0.1:8080`) di belakang tunnel terenkripsi Cloudflare, **jangan** menambahkan paksaan redirect HTTP → HTTPS di blok `server` Nginx tersebut. Trafik dari pengguna ke Cloudflare Edge tetap otomatis menggunakan **HTTPS**.

---

## 7. Verifikasi Pasca-Deploy

1. **Cek Layanan Lokal:**
   ```bash
   curl -I http://127.0.0.1:8080
   curl -s http://127.0.0.1:8080/api/v1/auth/me -H "Accept: application/json"
   ```
   *(Endpoint `/auth/me` tanpa token harus merespons `401 Unauthenticated` JSON, bukan `404` atau `502`).*

2. **Cek Proses PM2:**
   ```bash
   pm2 status
   pm2 logs autofleet-scheduler --lines 20
   ```

3. **Cek Akses Publik via Cloudflare Tunnel:**
   - Buka **`https://fleet.pandekode.my.id`** di browser.
   - Uji login, muat peta Live GPS (`/telemetry`), halaman `/reports`, dan uji upload foto pada inspeksi garasi.

---

## 8. Alur Update Aplikasi ke Versi Terbaru

Setiap kali ada pembaruan kode dari repositori:

```bash
cd /var/www/fleet-rental-system
git pull origin main

# Update backend
cd backend
composer install --no-dev --optimize-autoloader
php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan view:cache

# Rebuild frontend
cd ../web
npm ci
npm run build

# Restart worker PM2 & reload Nginx
pm2 restart autofleet-scheduler autofleet-queue
sudo systemctl reload nginx
```
