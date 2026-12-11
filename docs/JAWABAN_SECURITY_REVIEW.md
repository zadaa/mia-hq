# Jawaban & Laporan Penyelesaian Review Keamanan — MIA HQ

**Repositori:** `madoo-tech/mia-hq`  
**Referensi Laporan:** Laporan Review Keamanan — MIA HQ (9 Desember 2026)  
**Tanggal Penyelesaian:** 9 Desember 2026  
**Status Keseluruhan:** **19 / 19 Temuan Selesai (4 Kritis, 6 Tinggi, 6 Sedang, 3 Rendah)**

---

## Ringkasan Eksekutif

Seluruh temuan dari *Laporan Review Keamanan — MIA HQ* di tingkat **Kritis (K1–K4)**, **Tinggi (T1–T6)**, **Sedang (S1–S6)**, dan **Rendah (R1–R3)** telah ditindaklanjuti secara menyeluruh di level kode aplikasi, workflow n8n, database PostgreSQL, container Docker, skrip backup, serta dokumentasi produksi.

Keputusan arsitektur utama:
- **Seluruh kontrol admin Human-in-the-Loop (`/resume`, `/pause`, `/status`)** dipindahkan **100% ke Dashboard Virtual Office terautentikasi** dan dihapus sepenuhnya dari webhook WhatsApp n8n untuk menghilangkan celah spoofing webhook (K2).
- Seluruh API key di n8n (`ANTHROPIC_API_KEY`, `FONNTE_TOKEN`) tidak lagi dibaca dari `$env` (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`), melainkan disimpan di **n8n Credentials** terenkripsi (T2).
- Tersedia file produksi khusus **`docker-compose.prod.yml`** dengan port bind `127.0.0.1`, versi image terkunci (pinned), role DB *least-privilege*, dan nol profil tunnel/ngrok.

---

## Matriks Penyelesaian Temuan

### 1. Temuan Kritis (K1 – K4)

| ID | Temuan | Status | Perbaikan yang Diterapkan | File Terkait |
| :---: | :--- | :---: | :--- | :--- |
| **K1** | Virtual Office tanpa autentikasi | **SELESAI** | Menambahkan autentikasi wajib berbasis `crypto.scryptSync` + `crypto.timingSafeEqual` dengan session cookie bertanda tangan HMAC (`HttpOnly; SameSite=Strict`; `Secure` saat `COOKIE_SECURE=true`), middleware `requireAuth` di seluruh `/api/*` (kecuali `/api/health`, `/api/auth/login`, `/api/auth/me`), Login Overlay + tombol Logout di UI, serta skrip helper `scripts/hash-password.js`. | `virtual-office/server.js`, `virtual-office/public/index.html`, `virtual-office/public/app.js`, `virtual-office/public/style.css`, `scripts/hash-password.js` |
| **K2** | Webhook publik tanpa autentikasi & spoofing perintah admin | **SELESAI** | (1) Path webhook diubah dari `/webhook/fonnte-cs` menjadi path acak `WEBHOOK_SECRET_PATH` (`32+` karakter); (2) Validasi field `body.device === CONFIG.botPhone`; (3) **Menghapus 100%** node perintah admin WA (`/resume`, `/pause`, `/status`) — seluruh kontrol pindah ke Virtual Office terautentikasi; (4) Menambahkan rate limit per nomor WA (`20 pesan/jam`) via query PostgreSQL di node `Cek Rate Limit per Nomor` + `Melebihi Rate Limit?`. | `n8n/workflows/ai-cs-whatsapp-workflow.json`, `.env.example`, `docs/CLOUD-DEPLOYMENT-SPECS.md` |
| **K3** | SSRF pada node `Download Media Fonnte` | **SELESAI** | Menambahkan validator URL ketat `validateSafeMediaUrl()` di `Parse & Validasi Payload`: wajib `https://`, domain allowlist `*.fonnte.com`, menolak username/password URL, port non-443, raw IPv4/IPv6, `localhost`, `*.local`, `*.internal`, dan hostname container internal. Selain itu, opsi **`followRedirects: false`** dan `timeout: 10000` diaktifkan pada node `Download Media Fonnte`. | `n8n/workflows/ai-cs-whatsapp-workflow.json` |
| **K4** | Stored XSS di dashboard Virtual Office (`app.js`) | **SELESAI** | (1) Memperbaiki `escapeHtml()` agar meng-escape kelima karakter berbahaya (`&`, `<`, `>`, `"`, `'`); (2) Menghapus **100%** atribut inline `onclick="..."` dan global `window.__*` di `renderAgentsGrid()`, `renderAnalytics()`, dan `renderSessionsLists()`, menggantinya dengan `data-action` / `data-*` dan satu delegated `document.addEventListener('click', ...)`; (3) Memasang header `Content-Security-Policy` ketat (`script-src 'self'` tanpa `'unsafe-inline'`), memindahkan inline script `deck.html` ke `deck.js`. | `virtual-office/public/app.js`, `virtual-office/server.js`, `virtual-office/public/deck.html`, `virtual-office/public/deck.js` |

---

### 2. Temuan Tinggi (T1 – T6)

| ID | Temuan | Status | Perbaikan yang Diterapkan | File Terkait |
| :---: | :--- | :---: | :--- | :--- |
| **T1** | Port Docker `5678` & `3000` terpapar ke `0.0.0.0` (bypass UFW) | **SELESAI** | Mengikat port di `docker-compose.yml` dan `docker-compose.prod.yml` secara eksplisit ke **`127.0.0.1:5678:5678`** dan **`127.0.0.1:3000:3000`**. Port PostgreSQL `5432` tidak diekspos ke host. | `docker-compose.yml`, `docker-compose.prod.yml` |
| **T2** | Eksposur editor n8n publik & akses `$env` di node n8n | **SELESAI** | (1) Menyetel **`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`** di Compose; (2) Mengganti seluruh `$env.ANTHROPIC_API_KEY` dan `$env.FONNTE_TOKEN` di workflow dengan **n8n Header Auth Credentials** (`Anthropic API Key` & `Fonnte API Token`), serta meniadakan seluruh referensi `$env` dari workflow; (3) Memperbarui contoh `Caddyfile` di dokumentasi & PDF agar **hanya** `POST /webhook/<WEBHOOK_SECRET_PATH>` yang dapat diakses publik, sementara seluruh path lain (`/*` termasuk editor n8n) diblokir `403` (diakses via SSH Tunnel/VPN). | `docker-compose.yml`, `docker-compose.prod.yml`, `n8n/workflows/ai-cs-whatsapp-workflow.json`, `docs/CLOUD-DEPLOYMENT-SPECS.md`, `docs/cloud-spec-print.html` |
| **T3** | Tag image Docker `:latest` / floating minor | **SELESAI** | Mengunci seluruh tag image secara eksak: **`postgres:16.4-alpine`**, **`n8nio/n8n:2.48.5`**, dan **`node:22.12-alpine`**. | `docker-compose.yml`, `docker-compose.prod.yml`, `virtual-office/Dockerfile`, `scripts/backup-for-migration.ps1` |
| **T4** | Prompt injection via `customer_name` di system prompt Claude | **SELESAI** | (1) Menyaring `customer_name` di `Parse & Validasi Payload` (hapus newline/karakter kontrol/simbol non-alfanumerik, maks 40 karakter); (2) Menghapus sepenuhnya interpolasi `${ctx.customer_name}` & `${ctx.session_id}` dari `systemPrompt`; (3) Menempatkan nama tampilan hanya di blok pesan `user` dengan penanda `[Nama Tampilan Pengirim (Data Tidak Tepercaya): ...]` dan menambahkan aturan eksplisit anti-prompt-injection di `systemPrompt`. | `n8n/workflows/ai-cs-whatsapp-workflow.json` |
| **T5** | Satu user DB (`n8n_admin`) mengakses dua database (`n8n` & `cs_support`) | **SELESAI** | Membuat `database/01-init-cs-memory.sh` yang membuat role *least-privilege* **`cs_office_user`** (password `OFFICE_DB_PASSWORD`) khusus untuk `virtual-office` dengan hak hanya pada DB `cs_support`, dan mencabut `CONNECT`/`ALL PRIVILEGES` pada DB `n8n` serta `PUBLIC`. | `database/01-init-cs-memory.sh`, `docker-compose.yml`, `docker-compose.prod.yml`, `.env.example` |
| **T6** | Default kredensial lemah di `docker-compose.yml` | **SELESAI** | Menghapus seluruh fallback password/secret lemah (`changeme_...`) dan menggantinya dengan sintaks fail-fast **`${VAR:?wajib diisi di .env}`**. Backend `server.js` juga menolak start (`process.exit(1)`) jika `OFFICE_ADMIN_USER`, `OFFICE_ADMIN_PASSWORD_HASH`, `OFFICE_SESSION_SECRET` (< 32 char), atau `PGPASSWORD` tidak valid. | `docker-compose.yml`, `docker-compose.prod.yml`, `virtual-office/server.js`, `.env.example` |

---

### 3. Temuan Sedang (S1 – S6)

| ID | Temuan | Status | Perbaikan yang Diterapkan | File Terkait |
| :---: | :--- | :---: | :--- | :--- |
| **S1** | Tidak ada proteksi CSRF pada endpoint mutasi Virtual Office | **SELESAI** | Menerapkan proteksi berlapis: cookie `SameSite=Strict`, validasi header `Origin`/`Referer` terhadap `OFFICE_ALLOWED_ORIGINS`, dan token CSRF per-sesi (`X-CSRF-Token`) yang diverifikasi dengan `crypto.timingSafeEqual` di seluruh `POST`/`PUT`/`DELETE`. | `virtual-office/server.js`, `virtual-office/public/app.js` |
| **S2** | Retensi data chat tidak dibatasi & duplikasi di `n8n` | **SELESAI** | (1) Menyetel `EXECUTIONS_DATA_PRUNE=true`, `EXECUTIONS_DATA_MAX_AGE=24`, `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` (tanpa prefix `N8N_`, perbaikan B.1), dan `saveDataSuccessExecution: "none"` di workflow agar chat pelanggan tidak mengganda di DB `n8n`; (2) Menambahkan job pembersihan otomatis di `server.js` yang menghapus `chat_history` dan `escalation_logs` (resolved) lebih tua dari `CHAT_RETENTION_DAYS` (default `90` hari). | `docker-compose.yml`, `docker-compose.prod.yml`, `n8n/workflows/ai-cs-whatsapp-workflow.json`, `virtual-office/server.js` |
| **S3** | Kebocoran detail error internal (`err.message`) ke klien | **SELESAI** | Mengganti seluruh `res.status(500).json({ error: err.message })` dengan helper `handleInternalError()` yang mencatat stack trace di log server dan hanya mengembalikan pesan generik aman ke klien; menambahkan validasi format `sessionId` (`/^[0-9]{8,16}$/`), batas ukuran payload & KB (200 KB), sanitasi formula CSV injection, dan membersihkan detail internal dari `/api/health`. | `virtual-office/server.js` |
| **S4** | Tidak ada rate limiting di backend Virtual Office & webhook | **SELESAI** | Menambahkan rate limiter sliding-window per IP di `virtual-office/server.js` (login `5/15m`, AI chat `20/15m`, aksi WA/eskalasi `30/15m`, API umum `180/m`) dan rate limiter per nomor WhatsApp (`20 pesan/jam`) di PostgreSQL pada workflow n8n. | `virtual-office/server.js`, `n8n/workflows/ai-cs-whatsapp-workflow.json` |
| **S5** | Skrip backup mengemas `.env` dalam ZIP tanpa enkripsi | **SELESAI** | (1) Memperbarui `scripts/backup-for-migration.ps1` agar **mengecualikan `.env` secara default** (hanya ikut jika operator secara sadar memakai `-IncludeSecrets`); (2) Menyediakan `scripts/backup-prod-db.sh` untuk server cloud yang mengenkripsi dump DB + SOP dengan **AES-256-CBC (PBKDF2)** dan rotasi 14 hari. | `scripts/backup-for-migration.ps1`, `scripts/backup-prod-db.sh`, `docs/CLOUD-DEPLOYMENT-SPECS.md` |
| **S6** | Profil `tunnel` & `ngrok` masih ada di Compose utama | **SELESAI** | Menghapus seluruh service/profil `tunnel` (Cloudflare Quick Tunnel) dan `ngrok` dari `docker-compose.yml` dan `docker-compose.prod.yml`. | `docker-compose.yml`, `docker-compose.prod.yml` |

---

### 4. Temuan Rendah (R1 – R3)

| ID | Temuan | Status | Perbaikan yang Diterapkan | File Terkait |
| :---: | :--- | :---: | :--- | :--- |
| **R1** | Container `virtual-office` berjalan sebagai `root` | **SELESAI** | Menambahkan `RUN chown -R node:node /app` dan **`USER node`** di `virtual-office/Dockerfile`. | `virtual-office/Dockerfile` |
| **R2** | Tidak ada `package-lock.json` di `virtual-office/` | **SELESAI** | Menghasilkan dan meng-commit **`virtual-office/package-lock.json`** (teraudit 0 vulnerabilities) serta memperbarui `Dockerfile` memakai `npm ci --omit=dev`. | `virtual-office/package-lock.json`, `virtual-office/Dockerfile` |
| **R3** | Permintaan eksternal Google Fonts dari dashboard internal | **SELESAI** | Menghapus seluruh `<link href="https://fonts.googleapis.com/...">` dari `index.html` dan `deck.html`, menggantinya dengan stack font lokal/sistem tanpa permintaan jaringan pihak ketiga. | `virtual-office/public/index.html`, `virtual-office/public/style.css`, `virtual-office/public/deck.html` |

---

## Addendum Penyelesaian Re-Review (11 Desember 2026)

Menindaklanjuti **Laporan Review Ulang Keamanan: MIA HQ (11 Desember 2026)** atas commit `104844e`, seluruh bug blokir deploy (**A.1–A.4**) dan perbaikan tambahan (**B.1–B.4**) telah diselesaikan:

| ID | Temuan Re-Review | Status | Perbaikan yang Diterapkan | File Terkait |
| :---: | :--- | :---: | :--- | :--- |
| **A.1** | User DB `cs_office_user` tidak terbuat (`DO $$` gagal ekspansi variabel psql) — T5 | **SELESAI** | Mengganti blok `DO $$` dengan `SELECT format('CREATE ROLE %I LOGIN', :'office_user') WHERE NOT EXISTS (...)\gexec` dan `ALTER ROLE :"office_user" WITH LOGIN PASSWORD :'office_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;`, serta menggunakan `:"n8n_db"` untuk `REVOKE` DB `n8n`. | `database/01-init-cs-memory.sh` |
| **A.2** | Hash `scrypt$<salt>$<hash>` rusak saat dibaca Docker Compose karena interpolasi `$` | **SELESAI** | Mengapit nilai `OFFICE_ADMIN_PASSWORD_HASH` dengan kutip tunggal (`'scrypt$...'`) pada output `scripts/hash-password.js` dan template `.env.example`, disertai catatan wajib kutip tunggal. | `scripts/hash-password.js`, `.env.example` |
| **A.3** | `URL` tidak tersedia di Code node n8n 2.48.5 sehingga semua gambar Fonnte ditolak | **SELESAI** | Mengimpor `const { URL } = require('url');` pada node `Parse & Validasi Payload` dan memperbarui `NODE_FUNCTION_ALLOW_BUILTIN: "fs,url"` pada `docker-compose.yml` & `docker-compose.prod.yml`. Terverifikasi unit test: URL `*.fonnte.com` diterima, URL HTTP/IP/internal/domain lain tetap ditolak. | `n8n/workflows/ai-cs-whatsapp-workflow.json`, `docker-compose.yml`, `docker-compose.prod.yml` |
| **A.4** | Skrip pemindahan data lama ikut merestore DB `n8n`, menghapus grant `cs_office_user`, & masih memakai ngrok | **SELESAI** | Menulis ulang `scripts/restore-on-new-device.sh`, `scripts/restore-on-new-device.ps1`, dan `scripts/backup-for-migration.ps1` agar **hanya** mengekspor & mengimpor `--data-only` (`cs-data.sql`) ke `cs_support` menggunakan `psql -v ON_ERROR_STOP=1 --single-transaction`, menolak dump DDL (`DROP/CREATE TABLE`), tidak pernah menyentuh DB `n8n`/`n8n_data`, dan bebas referensi ngrok. | `scripts/restore-on-new-device.sh`, `scripts/restore-on-new-device.ps1`, `scripts/backup-for-migration.ps1` |
| **B.1** | Nama variabel retensi n8n salah memakai prefix `N8N_` — S2 | **SELESAI** | Memperbaiki variabel lingkungan di kedua Compose menjadi `EXECUTIONS_DATA_PRUNE`, `EXECUTIONS_DATA_MAX_AGE`, dan `EXECUTIONS_DATA_SAVE_ON_SUCCESS` (tanpa prefix `N8N_`). | `docker-compose.yml`, `docker-compose.prod.yml` |
| **B.2** | Validasi `device` dilewati jika `botPhone` masih placeholder `628XXX` — K2 | **SELESAI** | Mengubah validasi menjadi **fail-closed**: menolak seluruh pesan webhook jika `CONFIG.botPhone` belum diisi dengan nomor valid. | `n8n/workflows/ai-cs-whatsapp-workflow.json` |
| **B.3** | Backup hanya tersimpan di server yang sama — S5 | **SELESAI** | Menambahkan dukungan sinkronisasi offsite terenkripsi opsional (`OFFSITE_RSYNC_TARGET` / `OFFSITE_RCLONE_REMOTE`) pada `scripts/backup-prod-db.sh` dengan peringatan eksplisit jika belum diatur. | `scripts/backup-prod-db.sh` |
| **B.4** | Passphrase `openssl` ditulis di argumen `-pass pass:...` (terlihat di daftar proses) — S5 | **SELESAI** | Mengubah `scripts/backup-prod-db.sh` agar wajib membaca passphrase dari file berizin `600` (default `$HOME/.mia-backup-pass`, tanpa perlu `sudo`) dan meneruskannya lewat `-pass "file:${BACKUP_PASSPHRASE_FILE}"`. | `scripts/backup-prod-db.sh` |

---

## Ringkasan Verifikasi

- **Syntax JS**: `node --check` lulus (exit code `0`) pada `virtual-office/server.js`, `virtual-office/public/app.js`, `virtual-office/public/deck.js`, `virtual-office/public/pixel-office.js`, dan `scripts/hash-password.js`.
- **Validasi Workflow n8n**: JSON valid, seluruh koneksi antar-node (22 node) valid, **0 referensi `$env`**, seluruh Code node lulus kompilasi fungsi JS, `followRedirects: false` aktif, dan `saveDataSuccessExecution: "none"` aktif.
- **Audit Dependensi**: `virtual-office/package-lock.json` dibuat dengan `0 vulnerabilities`.
- **Audit Kebocoran Rahasia**: Pemindaian seluruh file tracked & PDF memastikan **0 API key / token / password produksi** tercatat di repositori.
- **Catatan Deploy Cloud**: Sebelum menyalakan produksi, operator wajib mengisi `.env` baru (menggunakan `node scripts/hash-password.js`), membuat 3 n8n Credentials (`PostgreSQL CS Memory`, `Anthropic API Key`, `Fonnte API Token`), memasang path acak `WEBHOOK_SECRET_PATH` di node `Webhook Fonnte` + `Caddyfile` + Dashboard Fonnte, serta menyetel `CONFIG.botPhone` & `CONFIG.adminPhone` di workflow.
