# Spesifikasi Kebutuhan & Panduan Migrasi Cloud Server — MIA HQ

Dokumen ini merinci kebutuhan **hardware, software, jaringan, keamanan, domain/SSL, estimasi biaya, dan langkah migrasi** untuk memindahkan sistem **MIA HQ (Virtual AI Customer Support: Fonnte + Claude API + n8n + PostgreSQL + 2D Virtual Office)** ke server cloud produksi 24/7.

---

## 1. Arsitektur Produksi di Cloud Server

Saat berjalan di Cloud VPS yang memiliki **IP Publik statis + Domain**, layanan **ngrok / Cloudflare Quick Tunnel tidak lagi diperlukan**. Trafik HTTPS ditangani langsung oleh **Reverse Proxy (Caddy atau Nginx + Let's Encrypt)** di depan container Docker.

```text
                        ┌──────────────────────────────────────────────────────┐
                        │                 CLOUD SERVER (VPS)                   │
                        │                                                      │
  WhatsApp / Fonnte ──► │  Reverse Proxy (Caddy/Nginx :443 Auto-HTTPS)         │
  Browser Admin     ──► │   ├── webhook.domainanda.com ─► 127.0.0.1:5678 (n8n) │
                        │   └── office.domainanda.com  ─► 127.0.0.1:3000 (HQ)  │
                        │            │                        │                │
                        │            └───────────┬────────────┘                │
                        │                        ▼                             │
                        │        PostgreSQL 16 (ai-cs-postgres :5432 internal) │
                        │        ├── DB: n8n        (workflow & credential)    │
                        │        └── DB: cs_support (chat, KPI, reports)       │
                        └──────────────────────────────────────────────────────┘
                                     │                         │
                                     ▼ (HTTPS 443)             ▼ (HTTPS 443)
                             Anthropic Claude API        Fonnte WhatsApp API
```

---

## 2. Spesifikasi Hardware Server (Compute, RAM, & Storage)

### Estimasi Pemakaian Resource per Container
| Komponen | RAM Normal | RAM Peak (Vision / Load) | Catatan |
| :--- | :---: | :---: | :--- |
| `ai-cs-postgres` (PostgreSQL 16) | 100 – 200 MB | 350 MB | Menyimpan `n8n` + `cs_support` |
| `ai-cs-n8n` (n8n Workflow Engine) | 350 – 550 MB | 900 MB | Memproses webhook, Base64 gambar Vision, & log |
| `ai-cs-office` (Node.js 22 Virtual Office) | 70 – 120 MB | 200 MB | UI 2D HQ, KPI Meter, Reports CSV/PDF |
| Reverse Proxy (Caddy / Nginx) | 25 – 50 MB | 80 MB | Terminasi SSL HTTPS & proteksi Basic Auth |
| OS Linux (Ubuntu) + Docker Daemon | 250 – 350 MB | 400 MB | Overhead sistem operasi |
| **Total Estimasi** | **~0,9 – 1,3 GB** | **~1,9 GB** | *RAM 2 GB wajib tambah Swap; 4 GB jauh lebih lega* |

### Rekomendasi Tier Spesifikasi VPS / Cloud Instance
| Parameter | Minimum (Low Traffic) | **Rekomendasi Produksi (24/7)** | Scale / High Traffic |
| :--- | :--- | :--- | :--- |
| **Target Trafik** | < 500 pesan / hari | **500 – 5.000 pesan / hari** | > 5.000 pesan / hari |
| **CPU** | 1 – 2 vCPU | **2 vCPU** | 4 vCPU |
| **RAM** | 2 GB *(+ 2 GB Swap wajib)* | **4 GB RAM** *(+ 2 GB Swap)* | 8 GB RAM |
| **Storage** | 20 GB SSD | **40 GB NVMe SSD** | 80+ GB NVMe SSD |
| **Arsitektur CPU** | `x86_64 (amd64)` atau `arm64` | **`x86_64 (amd64)` / `arm64`** | `x86_64 (amd64)` / `arm64` |
| **Bandwidth** | 1 TB / bulan | **2+ TB / bulan (Unmetered)** | 4+ TB / bulan |
| **Lokasi Region Ideal** | Singapura / Jakarta | **Jakarta (ID) atau Singapura (SG)** | Jakarta / Singapura |

> **Catatan Region**: Pilih region **Jakarta** atau **Singapura** agar latensi webhook ke server Fonnte (Indonesia) dan koneksi API tetap rendah (< 30 ms).

---

## 3. Kebutuhan Sistem Operasi & Software

| Komponen | Versi Minimum / Rekomendasi | Keterangan |
| :--- | :--- | :--- |
| **Operating System** | **Ubuntu 24.04 LTS** atau **22.04 LTS** (64-bit) | Stabil, dukungan Docker resmi & jangka panjang |
| **Docker Engine** | `>= 24.0` | Instal via repositori resmi `get.docker.com` |
| **Docker Compose** | **Compose Plugin v2** (`docker compose`) | Termasuk dalam paket `docker-compose-plugin` |
| **Reverse Proxy + SSL** | **Caddy 2** *(rekomendasi)* atau **Nginx + Certbot** | SSL HTTPS otomatis (Let's Encrypt) wajib untuk Webhook Fonnte |
| **Timezone OS** | `Asia/Jakarta` (WIB / UTC+7) | Agar laporan Daily/Weekly/Monthly dan timestamp DB akurat |
| **Utilitas Dasar** | `curl`, `git`, `ufw`, `cron` | Untuk verifikasi healthcheck, firewall, dan backup otomatis |

---

## 4. Kebutuhan Jaringan, Firewall, & DNS

### A. Port Firewall (UFW / Cloud Security Group)
| Arah | Port | Protokol | Sumber / Tujuan | Status & Fungsi |
| :--- | :---: | :---: | :--- | :--- |
| **Inbound** | `22` | TCP | IP Admin *(atau SSH Key only)* | Akses SSH manajemen server |
| **Inbound** | `80` | TCP | `0.0.0.0/0` (Publik) | Tantangan SSL Let's Encrypt & redirect ke HTTPS |
| **Inbound** | `443` | TCP | `0.0.0.0/0` (Publik) | HTTPS untuk Webhook Fonnte, n8n, & Virtual Office |
| **Inbound** | `5678`, `3000`, `5432` | TCP | **TUTUP dari Publik** | Bind hanya ke `127.0.0.1` / jaringan internal Docker |
| **Outbound** | `443` | TCP | `api.anthropic.com`, `api.fonnte.com`, Docker Hub | Pemanggilan Claude API, kirim/unduh media WA, pull image |

### B. Konfigurasi DNS Domain (2 Subdomain)
Arahkan **A Record** berikut ke **IP Publik Cloud Server** Anda:

| Subdomain | Tipe | Target | Fungsi |
| :--- | :---: | :--- | :--- |
| `webhook.domainanda.com` | `A` | `<IP_PUBLIK_VPS>` | Endpoint Webhook Fonnte (`https://webhook.domainanda.com/webhook/fonnte-cs`) & Editor n8n |
| `office.domainanda.com` | `A` | `<IP_PUBLIK_VPS>` | Dashboard **MIA HQ Virtual Office**, KPI Meter, Eskalasi Manual, Editor SOP, & Reports |

---

## 5. Keamanan & Praktik Terbaik Produksi

1. **Bind Port Docker ke Localhost Saja** di `docker-compose.yml` pada cloud server:
   - Ubah `5678:5678` menjadi **`127.0.0.1:5678:5678`**
   - Ubah `3000:3000` menjadi **`127.0.0.1:3000:3000`**
   *(Sehingga port aplikasi tidak bisa ditembak langsung lewat IP mentah tanpa melalui HTTPS Reverse Proxy.)*
2. **Lindungi Virtual Office dengan Login (Basic Auth)** di Reverse Proxy:
   - Karena `office.domainanda.com` memiliki fitur **kirim balasan WA manual**, **eskalasi manual**, dan **edit SOP**, wajib pasang proteksi password di Caddy/Nginx atau batasi akses via IP/VPN.
   - Sebaliknya, endpoint **`/webhook/fonnte-cs`** di `webhook.domainanda.com` **JANGAN** diberi Basic Auth karena Fonnte harus bisa mengirim POST webhook secara langsung.
3. **Kunci Versi Image `n8n` (Jangan Pakai `:latest` di Produksi)**:
   - Gunakan tag versi spesifik di `docker-compose.yml` (misalnya `n8nio/n8n:2.48.5`) agar tidak pernah terjadi error bentrok migrasi skema database saat server restart atau migrasi.
4. **Backup Otomatis Harian (Cron)**:
   - Jadwalkan `pg_dump` harian untuk database `cs_support` (riwayat chat, kategori, eskalasi) & `n8n`, plus salinan `knowledge-base/sop-knowledge-base.md` ke folder backup / object storage (S3/Google Drive).
5. **Kredensial `.env` Wajib**:
   - `POSTGRES_USER`, `POSTGRES_PASSWORD` (acak kuat 32+ karakter)
   - `N8N_ENCRYPTION_KEY` (acak kuat 32+ karakter — **jangan sampai hilang**)
   - `WEBHOOK_URL=https://webhook.domainanda.com/`
   - `FONNTE_TOKEN`, `BOT_WHATSAPP`, `ADMIN_WHATSAPP`
   - `ANTHROPIC_API_KEY`, `CLAUDE_MODEL=claude-sonnet-4-6`
   - `BRAND_NAME=MIA`, `MEMORY_WINDOW_SIZE=10`, `ESCALATION_PAUSE_MINUTES=60`

---

## 6. Contoh Konfigurasi Reverse Proxy (`Caddyfile` — Auto HTTPS)

Dengan **Caddy**, sertifikat SSL Let's Encrypt dibuat dan diperpanjang **100% otomatis**:

```caddyfile
webhook.domainanda.com {
    reverse_proxy 127.0.0.1:5678
}

office.domainanda.com {
    basic_auth {
        # Generate hash dengan perintah: caddy hash-password --plaintext 'PasswordKuatAnda'
        admin $2a$14$GANTI_DENGAN_HASH_PASSWORD_CADDY
    }
    reverse_proxy 127.0.0.1:3000
}
```

---

## 7. Estimasi Biaya Operasional Bulanan

| Komponen | Estimasi Biaya / Bulan | Keterangan |
| :--- | :--- | :--- |
| **Cloud VPS (2 vCPU, 4 GB RAM, 40 GB SSD)** | **Rp100.000 – Rp250.000** (~$6–$15) | DigitalOcean, Hetzner, Vultr, Biznet Gio, IDCloudHost, atau Rumahweb VPS |
| **Fonnte WhatsApp Gateway (Paket Super)** | Sesuai paket aktif Fonnte | Wajib Paket Super untuk dukungan Webhook + Media |
| **Anthropic Claude API (`claude-sonnet-4-6`)** | **Pay-as-you-go** (~$5–$25 / 1.000–5.000 chat) | Sangat hemat berkat *Windowing 10 pesan*; bisa pakai `claude-haiku-4-5-20251001` jika ingin lebih hemat |
| **SSL & Reverse Proxy (Caddy + Let's Encrypt)** | **Rp0 (Gratis)** | Otomatis & permanen tanpa ngrok |

---

## 8. Ringkasan Urutan Migrasi ke Cloud Server

1. **Siapkan Cloud VPS** (Ubuntu 24.04 LTS, 2 vCPU / 4 GB RAM) → install **Docker + Docker Compose + Caddy** → aktifkan UFW (`22`, `80`, `443`).
2. **Arahkan DNS** `webhook.domainanda.com` & `office.domainanda.com` ke IP Publik server.
3. **Backup data terbaru dari PC 24/7** (`backups/db-cs_support.sql` + folder proyek + `.env`) lalu transfer via `scp` / SFTP ke server cloud.
4. **Update `.env` di Cloud Server**:
   - Ubah `WEBHOOK_URL=https://webhook.domainanda.com/`
   - Hapus/kosongkan `NGROK_AUTHTOKEN` (tidak dipakai lagi)
5. **Jalankan stack tanpa ngrok**:
   ```bash
   docker compose up -d --build
   ```
   *(Restore `db-cs_support.sql` ke `cs_support`, lalu impor credential Postgres & `ai-cs-whatsapp-workflow.json` bersih ke `n8n` agar cocok 100% dengan versi `n8n` di server cloud.)*
6. **Update 1 baris di Dashboard Fonnte (`md.fonnte.com`)**:
   - Ubah Webhook URL menjadi: `https://webhook.domainanda.com/webhook/fonnte-cs` → **Save**.
7. **Matikan container di PC lokal lama** (`docker compose --profile ngrok down`) dan verifikasi chat WhatsApp live + `https://office.domainanda.com`!
