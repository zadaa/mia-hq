# Virtual AI Customer Support System — MIA HQ (Hardened Edition)

Implementasi produksi **Virtual AI Customer Support & Helpdesk System (MIA HQ)** berbasis Docker, PostgreSQL 16, n8n, Fonnte WhatsApp Gateway, Anthropic Claude API (termasuk **Claude Vision**), dan **2D Pixel Virtual Office Dashboard** dengan **KPI Meter**, **Klasifikasi Otomatis (Bugs / Data / Human Error)**, **Eskalasi Manual**, serta **Daily / Weekly / Monthly Reports**.

> **Status Keamanan**: Telah melalui *Security Hardening* penuh mencakup autentikasi wajib Virtual Office (K1), proteksi webhook & rate limit (K2), proteksi SSRF + anti-redirect (K3), eliminasi Stored XSS & CSP ketat (K4), isolasi port localhost & non-root container (T1, R1), blokir `$env` di node n8n + n8n Credentials (T2), image pinning (T3), mitigasi Prompt Injection (T4), pemisahan role PostgreSQL `cs_office_user` (T5), fail-fast secrets (T6), CSRF token (S1), retensi data otomatis (S2), dan backup terenkripsi (S5). Lihat detail lengkap di [docs/JAWABAN_SECURITY_REVIEW.md](docs/JAWABAN_SECURITY_REVIEW.md).

---

## Arsitektur Sistem (Hardened)

```text
Customer WhatsApp ──► Fonnte (POST /webhook/<WEBHOOK_SECRET_PATH>)
                                │
                      Caddy / Nginx (:443 TLS)
                  (Hanya path webhook rahasia publik;
                   Editor n8n ditutup dari publik!)
                                │
                                ▼
                    n8n Workflow (127.0.0.1:5678)
          ┌─────────────────────┼─────────────────────┐
          ▼                     ▼                     ▼
  Validasi Ketat         PostgreSQL (cs_support)  Claude API (Vision + JSON)
  • device == BOT_WA     • Rate limit 20 msg/jam  • Credential Header Auth
  • Anti-Loop & Sanitasi • chat_history (10 msg)  • Prompt Injection Guard
  • SSRF Allowlist       • chat_sessions (Pause)  • SOP Knowledge Base (.md)
    (*.fonnte.com only)  • escalation_logs        • Sentimen & Kategori
                                                      │
                                ┌─────────────────────┘
                                ▼
                    Kirim Balasan via Fonnte (Header Auth)
                                │
                (Jika Komplain Berat / Minta Admin)
                                ▼
             Pause Bot + Alert WA Admin (Kelola dari MIA HQ Web)
```

---

## Struktur Proyek

| File / Folder | Fungsi |
| :--- | :--- |
| `docker-compose.yml` | Stack lokal ter-hardening (`127.0.0.1` bind, pinned images, `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, role DB terpisah) |
| `docker-compose.prod.yml` | Stack produksi Cloud VPS (`COOKIE_SECURE=true`, log rotation, zero tunnel/ngrok) |
| `.env.example` | Template seluruh variabel wajib (fail-fast tanpa fallback lemah) |
| `database/01-init-cs-memory.sh` | Inisialisasi otomatis DB `cs_support` + pembuatan role *least-privilege* `cs_office_user` (T5) |
| `knowledge-base/sop-knowledge-base.md` | SOP & FAQ rujukan anti-halusinasi AI (live sync dengan Virtual Office) |
| `n8n/workflows/ai-cs-whatsapp-workflow.json` | Workflow n8n ter-hardening (secret path, rate limit, SSRF guard, n8n Credentials, zero WA admin cmd) |
| `virtual-office/` | Dashboard 2D Virtual Office (Auth scrypt + HttpOnly cookie, CSRF token, rate limit, CSP, non-root `USER node`) |
| `scripts/hash-password.js` | Generator `OFFICE_ADMIN_PASSWORD_HASH` (scrypt) dan `OFFICE_SESSION_SECRET` |
| `scripts/backup-prod-db.sh` | Backup harian terenkripsi AES-256-CBC untuk server produksi Linux |
| `scripts/backup-for-migration.ps1` | Paket migrasi lokal (mengecualikan `.env` secara default) |
| `docs/CLOUD-DEPLOYMENT-SPECS.md` | Spesifikasi lengkap server cloud & panduan hardening Caddy/UFW |
| `docs/MIA-HQ-Cloud-Server-Specification.pdf` | Versi PDF siap cetak/bagikan untuk tim infrastruktur |
| `docs/JAWABAN_SECURITY_REVIEW.md` | Matriks penyelesaian seluruh temuan review keamanan (K1–R3) |

---

## Panduan Setup Cepat & Aman

### 1. Siapkan `.env` dan Password Hash Virtual Office

```powershell
Copy-Item .env.example .env
node scripts/hash-password.js "GantiPasswordKuatMin12Char!"
```

Isi variabel wajib di `.env` (sistem akan **fail-fast** jika ada rahasia yang kosong):
- `POSTGRES_PASSWORD`, `OFFICE_DB_PASSWORD`, `N8N_ENCRYPTION_KEY` (masing-masing acak kuat 32+ karakter)
- `WEBHOOK_SECRET_PATH` (path webhook acak 32+ karakter, misal `openssl rand -hex 24`)
- `OFFICE_ADMIN_USER`, `OFFICE_ADMIN_PASSWORD_HASH`, `OFFICE_SESSION_SECRET`, `OFFICE_ALLOWED_ORIGINS`
- `FONNTE_TOKEN`, `BOT_WHATSAPP`, `ADMIN_WHATSAPP`, `ANTHROPIC_API_KEY`

### 2. Jalankan Container

- **Lokal**:
  ```powershell
  docker compose up -d --build
  ```
- **Cloud Produksi**:
  ```bash
  docker compose -f docker-compose.prod.yml up -d --build
  ```

### 3. Konfigurasi n8n Credentials & Workflow (Tanpa `$env`)

Karena `N8N_BLOCK_ENV_ACCESS_IN_NODE=true` aktif, semua API key di n8n wajib disimpan sebagai **n8n Credentials** terenkripsi:

1. Buka editor n8n (lokal `http://localhost:5678`, atau via SSH tunnel / VPN di cloud).
2. Buat 3 Credentials berikut:
   - **Postgres** → Name: `PostgreSQL CS Memory` (`host=postgres`, `database=cs_support`, `user=n8n_admin`, `password=<POSTGRES_PASSWORD>`)
   - **Header Auth** → Name: `Anthropic API Key` (Header Name: `x-api-key`, Value: `<ANTHROPIC_API_KEY>`)
   - **Header Auth** → Name: `Fonnte API Token` (Header Name: `Authorization`, Value: `<FONNTE_TOKEN>`)
3. Import `n8n/workflows/ai-cs-whatsapp-workflow.json`:
   - Pada node **`Webhook Fonnte`**, ganti `path` menjadi nilai `WEBHOOK_SECRET_PATH` acak Anda.
   - Pada node **`Parse & Validasi Payload`**, ubah `CONFIG.botPhone` dan `CONFIG.adminPhone` sesuai nomor WhatsApp Anda.
   - Pastikan credential sudah terhubung pada node Postgres, `Panggil Claude API`, `Kirim Balasan ke Customer (Fonnte)`, dan `Notifikasi WA Darurat ke Admin (Fonnte)`.
   - **Save** dan aktifkan workflow (**Active**).
4. Di **Dashboard Fonnte** (`md.fonnte.com`), atur Webhook URL ke:
   ```text
   https://<DOMAIN_WEBHOOK_ANDA>/webhook/<WEBHOOK_SECRET_PATH>
   ```

### 4. Operasional Human-in-the-Loop (100% via Dashboard Terautentikasi)

Perintah admin lewat WhatsApp (`/resume`, `/pause`, `/status`) telah **dihapus sepenuhnya** untuk mencegah risiko spoofing webhook (K2). Admin cukup login ke **MIA HQ Virtual Office** (`http://localhost:3000` atau `https://office.domainanda.com`) untuk:
- Membalas WhatsApp pelanggan secara manual (**Live WA**)
- Melakukan **Eskalasi Manual** atau klik **Pause AI / Resume AI**
- Mengedit **SOP & Knowledge Base** secara langsung
- Memantau **KPI Meter** & mengunduh/mengirim **Daily / Weekly / Monthly Reports**
