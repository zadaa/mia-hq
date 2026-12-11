# Spesifikasi Kebutuhan & Panduan Migrasi Cloud Server — MIA HQ (Hardened v2.0)

Dokumen ini merinci kebutuhan **hardware, software, jaringan, keamanan (hardening penuh K1–R3), domain/SSL, estimasi biaya, dan langkah migrasi** untuk menjalankan sistem **MIA HQ (Virtual AI Customer Support: Fonnte + Claude API + n8n + PostgreSQL + 2D Virtual Office)** di server cloud produksi 24/7.

---

## 1. Arsitektur Produksi di Cloud Server (Hardened)

Saat berjalan di Cloud VPS yang memiliki **IP Publik statis + Domain**, layanan **ngrok / Cloudflare Quick Tunnel dihapus sepenuhnya** (S6). Trafik HTTPS ditangani langsung oleh **Reverse Proxy (Caddy 2 / Nginx + Let's Encrypt)** dengan isolasi ketat:
- **Hanya** `POST /webhook/<WEBHOOK_SECRET_PATH>` yang dapat diakses publik dari Fonnte.
- **Editor n8n (`/`) ditutup dari internet publik** (diakses hanya via SSH Tunnel / WireGuard / Tailscale VPN).
- **Dashboard Virtual Office** wajib login (scrypt + signed `HttpOnly; SameSite=Strict; Secure` cookie + CSRF token + rate limiting), dan dapat dilapisi IP Allowlist / VPN / Caddy Basic Auth.

```text
                        ┌────────────────────────────────────────────────────────────┐
                        │                 CLOUD SERVER (VPS — Hardened)              │
                        │                                                            │
  WhatsApp / Fonnte ──► │  Reverse Proxy (Caddy 2 :443 Auto-HTTPS)                   │
  (Secret Path Only)    │   ├── webhook.domainanda.com                               │
                        │   │     • /webhook/<SECRET_32+> ─► 127.0.0.1:5678 (n8n)    │
                        │   │     • /* (Editor n8n)       ─► 403 Blocked (VPN only)  │
  Browser Admin     ──► │   └── office.domainanda.com     ─► 127.0.0.1:3000 (HQ)     │
  (Login + CSRF)        │            │                            │                  │
                        │            │ (n8n_admin)                │ (cs_office_user) │
                        │            └─────────────┬──────────────┘                  │
                        │                          ▼                                 │
                        │        PostgreSQL 16.4 (ai-cs-postgres :5432 internal)     │
                        │        ├── DB: n8n        (hanya n8n_admin)                │
                        │        └── DB: cs_support (n8n_admin + cs_office_user)     │
                        └────────────────────────────────────────────────────────────┘
                                       │                         │
                                       ▼ (HTTPS 443)             ▼ (HTTPS 443)
                               Anthropic Claude API        Fonnte REST & Media (*.fonnte.com)
```

---

## 2. Spesifikasi Hardware Server (Compute, RAM, & Storage)

### Estimasi Pemakaian Resource per Container
| Komponen | RAM Normal | RAM Peak (Vision / Load) | Catatan |
| :--- | :---: | :---: | :--- |
| `ai-cs-postgres` (`postgres:16.4-alpine`) | 100 – 200 MB | 350 MB | Menyimpan `n8n` + `cs_support` (role terpisah) |
| `ai-cs-n8n` (`n8nio/n8n:2.48.5`) | 350 – 550 MB | 900 MB | Webhook, Rate Limit, Vision Base64, Claude API |
| `ai-cs-office` (`node:22.12-alpine`, non-root) | 70 – 120 MB | 200 MB | UI 2D HQ, Auth, KPI Meter, Reports CSV/PDF |
| Reverse Proxy (Caddy 2 / Nginx) | 25 – 50 MB | 80 MB | Terminasi SSL HTTPS & isolasi path webhook |
| OS Linux (Ubuntu) + Docker Daemon | 250 – 350 MB | 400 MB | Overhead sistem operasi |
| **Total Estimasi** | **~0,9 – 1,3 GB** | **~1,9 GB** | *RAM 2 GB wajib tambah Swap; 4 GB jauh lebih lega* |

### Rekomendasi Tier Spesifikasi VPS / Cloud Instance
| Parameter | Minimum (Low Traffic) | **Rekomendasi Produksi (24/7)** | Scale / High Traffic |
| :--- | :--- | :--- | :--- |
| **Target Trafik** | < 500 pesan / hari | **500 – 5.000 pesan / hari** | > 5.000 pesan / hari |
| **CPU** | 1 – 2 vCPU | **2 vCPU** | 4 vCPU |
| **RAM** | 2 GB *(+ 2 GB Swap wajib)* | **4 GB RAM** *(+ 2 GB Swap)* | 8 GB RAM |
| **Storage** | 20 GB SSD | **40 GB NVMe SSD** | 80+ GB NVMe SSD |
| **Arsitektur CPU** | `amd64` / `arm64` | **`amd64 (x86_64)` / `arm64`** | `amd64` / `arm64` |
| **Bandwidth** | 1 TB / bulan | **2+ TB / bulan (Unmetered)** | 4+ TB / bulan |
| **Lokasi Region Ideal** | Singapura / Jakarta | **Jakarta (ID) atau Singapura (SG)** | Jakarta / Singapura |

---

## 3. Kebutuhan Sistem Operasi & Software

| Komponen | Versi Pinned / Rekomendasi | Keterangan |
| :--- | :--- | :--- |
| **Operating System** | **Ubuntu 24.04 LTS** / **22.04 LTS** (64-bit) | Stabil, dukungan Docker resmi & jangka panjang |
| **Docker Engine & Compose** | Docker `>= 24.0` + Compose Plugin v2 | Gunakan `docker-compose.prod.yml` |
| **Pinned Docker Images (T3)** | `postgres:16.4-alpine`, `n8nio/n8n:2.48.5`, `node:22.12-alpine` | Mencegah konflik migrasi skema & supply-chain drift |
| **Reverse Proxy + SSL** | **Caddy 2** *(rekomendasi)* atau **Nginx + Certbot** | SSL HTTPS otomatis + isolasi endpoint n8n |
| **Timezone OS** | `Asia/Jakarta` (WIB / UTC+7) | Akurasi laporan & retensi data |
| **Utilitas Keamanan** | `ufw`, `fail2ban`, `openssl`, `cron` | Firewall, anti-bruteforce SSH, & backup terenkripsi |

---

## 4. Kebutuhan Jaringan, Firewall, & DNS

### A. Port Firewall (UFW / Cloud Security Group)
| Arah | Port | Protokol | Sumber / Tujuan | Status & Fungsi |
| :--- | :---: | :---: | :--- | :--- |
| **Inbound** | `22` | TCP | IP Admin / VPN *(SSH Key only)* | Manajemen server & SSH Tunnel editor n8n |
| **Inbound** | `80` | TCP | `0.0.0.0/0` (Publik) | Tantangan SSL Let's Encrypt & redirect HTTPS |
| **Inbound** | `443` | TCP | `0.0.0.0/0` (Publik) | HTTPS untuk Webhook rahasia Fonnte & Virtual Office |
| **Inbound** | `5678`, `3000`, `5432` | TCP | **TUTUP dari Publik** | Bind eksplisit `127.0.0.1` di Docker Compose (T1) |
| **Outbound** | `443` | TCP | `api.anthropic.com`, `*.fonnte.com` | Claude API & Fonnte API/Media (SSRF allowlist K3) |

### B. Konfigurasi DNS Domain (2 Subdomain)
| Subdomain | Tipe | Target | Fungsi & Proteksi |
| :--- | :---: | :--- | :--- |
| `webhook.domainanda.com` | `A` | `<IP_PUBLIK_VPS>` | **HANYA** `POST /webhook/<WEBHOOK_SECRET_PATH>` publik; seluruh path lain (`/` editor n8n) diblokir `403` (T2) |
| `office.domainanda.com` | `A` | `<IP_PUBLIK_VPS>` | Dashboard **MIA HQ** dengan Login wajib (scrypt + HttpOnly cookie + CSRF + Rate Limit) |

---

## 5. Kontrol Keamanan Produksi (Ringkasan Hardening K1–R3)

1. **Autentikasi Wajib & CSRF di Virtual Office (K1, S1, S4)**:
   - Seluruh endpoint `/api/*` (kecuali `/api/health`, `/api/auth/login`, `/api/auth/me`) dilindungi session cookie bertanda tangan HMAC (`HttpOnly; SameSite=Strict; Secure`).
   - Seluruh aksi `POST`/`PUT`/`DELETE` memverifikasi `Origin` (`OFFICE_ALLOWED_ORIGINS`) dan header `X-CSRF-Token`.
   - Rate limit terpasang di backend (login `5/15m`, AI chat `20/15m`, aksi WA `30/15m`, umum `180/m`).
2. **Keamanan Webhook & Anti-Abuse (K2, K3, T4)**:
   - Path webhook acak `32+` karakter (`WEBHOOK_SECRET_PATH`), validasi `device === BOT_WHATSAPP`, dan rate limit `20 pesan/jam` per nomor WA di PostgreSQL.
   - Perintah admin via WhatsApp (`/resume`, `/pause`, `/status`) **dihapus total** — seluruh kontrol dikelola via Dashboard Web terautentikasi.
   - Unduhan media Vision memvalidasi `https://`, domain allowlist `*.fonnte.com`, menolak IP mentah/host internal/port non-443, dan mematikan HTTP redirect (`followRedirects: false`).
   - `customer_name` disanitasi ketat (maks 40 karakter) dan dipindahkan keluar dari `systemPrompt` Claude untuk mencegah Prompt Injection.
3. **Isolasi Infrastruktur & Rahasia (T1, T2, T5, T6, R1–R3)**:
   - Port `5678` dan `3000` terikat `127.0.0.1` di `docker-compose.prod.yml` sehingga Docker tidak mem-bypass UFW.
   - `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`: seluruh API key di n8n disimpan di **n8n Credentials** (`Anthropic API Key` & `Fonnte API Token`), bukan dibaca dari `$env`.
   - Role PostgreSQL terpisah: `virtual-office` memakai `cs_office_user` yang hanya berhak atas DB `cs_support` (hak ke DB `n8n` dicabut).
   - Container `virtual-office` berjalan sebagai non-root `USER node`, mengunci dependensi dengan `package-lock.json`, dan tidak memuat Google Fonts eksternal.
4. **Retensi Data & Backup Terenkripsi (S2, S5)**:
   - `EXECUTIONS_DATA_PRUNE=true`, `EXECUTIONS_DATA_MAX_AGE=24`, & `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` (tidak menumpuk riwayat chat pelanggan di DB `n8n`).
   - Pembersihan otomatis `chat_history` & `escalation_logs` yang telah selesai setelah `CHAT_RETENTION_DAYS` (default `90` hari).
   - Backup harian memakai `scripts/backup-prod-db.sh` dengan enkripsi **AES-256-CBC (PBKDF2)** memakai `-pass file:$HOME/.mia-backup-pass` (tanpa `pass:` di argumen proses), mendukung salinan offsite (`OFFSITE_RSYNC_TARGET` / `OFFSITE_RCLONE_REMOTE`), dan tidak pernah menyertakan `.env`.

---

## 6. Contoh Konfigurasi Reverse Proxy (`/etc/caddy/Caddyfile` — Hardened T2)

```caddyfile
webhook.domainanda.com {
    # Hanya izinkan endpoint webhook rahasia dari Fonnte (T2 & K2)
    @fonnte_webhook {
        method POST
        path /webhook/GANTI_DENGAN_WEBHOOK_SECRET_PATH_32CHAR
    }
    handle @fonnte_webhook {
        reverse_proxy 127.0.0.1:5678
    }

    # Blokir editor n8n & path lain dari internet publik!
    # Akses editor n8n melalui SSH Tunnel: ssh -L 5678:127.0.0.1:5678 user@<IP_VPS>
    handle {
        respond "Forbidden" 403
    }
}

office.domainanda.com {
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "same-origin"
    }
    # Opsional (defense-in-depth): batasi IP kantor/VPN dengan @allowed remote_ip ...
    reverse_proxy 127.0.0.1:3000
}
```

---

## 7. Urutan Deployment & Migrasi Produksi

1. **Siapkan Cloud VPS** (Ubuntu 24.04 LTS, 2 vCPU / 4 GB RAM, 40 GB NVMe) → pasang Docker Engine, Compose v2, Caddy 2, UFW (`22`, `80`, `443`), Fail2ban, & Swap 2 GB.
2. **Arahkan DNS** `webhook.domainanda.com` dan `office.domainanda.com` ke IP Publik server.
3. **Clone repo & siapkan `.env` baru** (jangan salin kredensial lemah lama; **wajib apit `OFFICE_ADMIN_PASSWORD_HASH` dengan kutip tunggal `'...'`**):
   ```bash
   git clone https://github.com/madoo-tech/mia-hq.git ~/mia-hq
   cd ~/mia-hq
   cp .env.example .env
   docker run --rm -v "$(pwd)/scripts:/scripts" node:22.12-alpine node /scripts/hash-password.js "PasswordKuatAdminMin12Char!"
   # Isi semua secret acak (POSTGRES_PASSWORD, OFFICE_DB_PASSWORD, N8N_ENCRYPTION_KEY,
   # WEBHOOK_SECRET_PATH, OFFICE_ADMIN_PASSWORD_HASH='scrypt$...', OFFICE_SESSION_SECRET,
   # OFFICE_ALLOWED_ORIGINS=https://<domain-anda>, COOKIE_SECURE=true)
   chmod 600 .env
   ```
   *(Jika menjalankan container non-root `USER node` dan ingin dashboard bisa mengedit SOP, beri izin ACL pada folder `knowledge-base` sesuai UID container, misalnya `setfacl -R -m u:166535:rwX -m d:u:166535:rwX knowledge-base`.)*
4. **Jalankan stack produksi**:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
   *(Jika memindahkan riwayat chat lama dari laptop, gunakan HANYA dump `--data-only` `cs_support` via `./scripts/restore-on-new-device.sh ~/mia-hq/cs-data.sql`, lalu hapus file dump tersebut.)*
5. **Konfigurasi n8n via SSH Tunnel** (`ssh -L 5678:127.0.0.1:5678 user@<IP_VPS>` lalu buka `http://localhost:5678`):
   - Buat 3 n8n Credentials: `PostgreSQL CS Memory`, `Anthropic API Key` (`x-api-key`), `Fonnte API Token` (`Authorization`).
   - Impor `n8n/workflows/ai-cs-whatsapp-workflow.json`, set `Webhook Fonnte` path = `<WEBHOOK_SECRET_PATH>`, isi `CONFIG.botPhone` (wajib diisi — fail-closed) & `CONFIG.adminPhone`, lalu aktifkan workflow.
6. **Pasang reverse proxy** (atau gunakan reverse proxy yang sudah disiapkan server) dan arahkan **Dashboard Fonnte** ke `https://<domain-anda>/webhook/<WEBHOOK_SECRET_PATH>`.
7. **Aktifkan Cron Backup Terenkripsi** (jam 02:00 WIB setiap hari, tanpa `sudo`):
   ```bash
   openssl rand -base64 32 > "$HOME/.mia-backup-pass" && chmod 600 "$HOME/.mia-backup-pass"
   chmod +x ~/mia-hq/scripts/backup-prod-db.sh
   # Tambahkan ke crontab -e (opsional tambahkan OFFSITE_RSYNC_TARGET atau OFFSITE_RCLONE_REMOTE):
   # 0 2 * * * $HOME/mia-hq/scripts/backup-prod-db.sh >> $HOME/mia-backups/backup.log 2>&1
   ```
