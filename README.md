# Virtual AI Customer Support System (Fonnte + Claude API + n8n)

Implementasi lengkap dari **Blueprint Teknis Pembangunan Virtual AI Customer Support System** berbasis Docker, PostgreSQL, n8n, Fonnte WhatsApp Gateway, dan Anthropic Claude API (termasuk dukungan **Vision** dan **Human-in-the-Loop Escalation**).

---

## Arsitektur Sistem

```text
Customer WhatsApp ──► Fonnte (Webhook POST) ──► n8n Workflow
                                                   │
         ┌─────────────────────────────────────────┼──────────────────────────────────┐
         ▼                                         ▼                                  ▼
  Anti-Loop & Admin Cmd                  PostgreSQL (cs_support)             Claude API (Vision + JSON)
  • Tolak pesan bot/grup                 • chat_history (Windowing 10 msg)   • SOP Knowledge Base (.md)
  • /resume, /pause, /status             • chat_sessions (Status Pause)      • Guardrails Anti-Halusinasi
                                         • escalation_logs (Audit)           • Analisa Sentimen & Gambar
                                                                                      │
                                                   ┌──────────────────────────────────┘
                                                   ▼
                                       Kirim Balasan via Fonnte
                                                   │
                                   (Jika Komplain Berat / Minta Admin)
                                                   ▼
                                Pause Bot di DB + Alert WA Darurat ke Admin
```

---

## Struktur Proyek

| File / Folder | Tahap Blueprint | Fungsi |
| :--- | :--- | :--- |
| `docker-compose.yml` | Tahap 1.1 | Orkestrasi kontainer **n8n**, **PostgreSQL 16**, dan opsional **Cloudflare Tunnel** |
| `.env.example` | Tahap 1.2 | Template kredensial Fonnte, Claude API, nomor Bot/Admin, & pengaturan memori |
| `knowledge-base/sop-knowledge-base.md` | Tahap 1.3 | SOP, katalog produk, harga, & FAQ (rujukan mutlak anti-halusinasi AI) |
| `knowledge-base/system-prompt.md` | Tahap 4.2 | Dokumentasi guardrail System Prompt & kontrak output JSON Claude |
| `database/init.sql` | Tahap 2.1 – 2.3 | Skema database `cs_support`: `chat_history`, `chat_sessions`, `escalation_logs` |
| `n8n/workflows/ai-cs-whatsapp-workflow.json` | Tahap 3 – 6 | Workflow n8n siap-impor (Webhook, Windowing, Vision, Claude, Escalation, Admin Cmd) |
| `scripts/test-webhook.ps1` | Tahap 6 | Simulator payload Fonnte untuk uji coba lokal (normal, vision, eskalasi, anti-loop, resume) |
| `scripts/check-db.ps1` | Tahap 6 | Cek cepat isi riwayat chat & status eskalasi di PostgreSQL |

---

## Panduan Instalasi & Konfigurasi (Tahap 1 – Tahap 6)

### Tahap 1: Persiapan Infrastruktur, Kredensial, & Knowledge Base

1. **Siapkan Docker**: Pastikan Docker Desktop (lokal) atau Docker + Docker Compose (VPS) sudah terinstal.
2. **Buat file `.env`**:
   ```powershell
   Copy-Item .env.example .env
   ```
   Buka `.env` dan isi minimal variabel berikut:
   - `POSTGRES_PASSWORD` & `N8N_ENCRYPTION_KEY` (string acak yang kuat)
   - `FONNTE_TOKEN` (Token perangkat Fonnte Paket Super)
   - `BOT_WHATSAPP` (Nomor WA yang tertaut ke Fonnte, format `628xxx`)
   - `ADMIN_WHATSAPP` (Nomor WA admin penerima alert eskalasi, format `628xxx`)
   - `ANTHROPIC_API_KEY` (API Key dari [Anthropic Console](https://console.anthropic.com/))
3. **Sesuaikan Knowledge Base**: Edit file `knowledge-base/sop-knowledge-base.md` sesuai daftar produk, harga, rekening, dan FAQ bisnis Anda.
4. **Jalankan kontainer**:
   - **Mode lokal biasa**:
     ```powershell
     docker compose up -d
     ```
   - **Mode lokal + HTTPS publik otomatis (Cloudflare Tunnel)** agar bisa langsung dihubungkan ke Fonnte tanpa VPS:
     ```powershell
     docker compose --profile tunnel up -d
     docker logs ai-cs-tunnel
     ```
     Salin URL `https://xxxx.trycloudflare.com` dari log tersebut, lalu masukkan ke `WEBHOOK_URL` di `.env` dan jalankan ulang `docker compose up -d n8n`.

---

### Tahap 2: Verifikasi Database Memori (PostgreSQL)

Database `cs_support` beserta tabel `chat_history`, `chat_sessions`, dan `escalation_logs` dibuat **otomatis** saat pertama kali kontainer `postgres` menyala.

1. Buka n8n di browser: `http://localhost:5678` dan buat akun owner n8n.
2. Di n8n, buka **Credentials → Create New Credential → Postgres**:
   - **Name**: `PostgreSQL CS Memory`
   - **Host**: `postgres`
   - **Database**: `cs_support`
   - **User**: *(sama dengan `POSTGRES_USER` di `.env`, default `n8n_admin`)*
   - **Password**: *(sama dengan `POSTGRES_PASSWORD` di `.env`)*
   - **Port**: `5432`
   - Klik **Save** (pastikan muncul status *Connection tested successfully*).

---

### Tahap 3: Impor Workflow & Konfigurasi Webhook Fonnte

1. Di n8n, klik **Workflows → Add Workflow → Menu (⋮) → Import from File**.
2. Pilih file `n8n/workflows/ai-cs-whatsapp-workflow.json`.
3. Hubungkan credential **`PostgreSQL CS Memory`** pada 6 node Postgres berikut (klik tiap node lalu pilih credential yang baru dibuat):
   - `Eksekusi Perintah Admin (DB)`
   - `Cek & Upsert Status Sesi`
   - `Simpan Pesan User ke DB`
   - `Ambil Riwayat Chat (Windowing)`
   - `Simpan Respon AI ke DB`
   - `Pause Bot & Catat Eskalasi (DB)`
4. Klik **Save**, lalu aktifkan toggle **Active** di kanan atas agar endpoint produksi aktif.
5. **Konfigurasi Dashboard Fonnte (Tahap 3.2)**:
   - Masuk ke [Dashboard Fonnte](https://md.fonnte.com/) → menu **Device** → pilih perangkat Anda → **Edit**.
   - Isi kolom **Webhook URL** dengan:
     ```text
     https://<DOMAIN_ATAU_TUNNEL_ANDA>/webhook/fonnte-cs
     ```
   - Pastikan opsi **Autoreply / Webhook** aktif dan **Save**.

---

### Tahap 4 & 5: Fitur AI, Vision, & Eskalasi Human-in-the-Loop

- **Memori Windowing**: Secara otomatis mengambil `10` pesan terakhir (`MEMORY_WINDOW_SIZE`) dari PostgreSQL dan merapikan urutan role `user`/`assistant` sebelum dikirim ke Claude API.
- **Claude Vision**: Jika pelanggan mengirim gambar/screenshot (bukti transfer, foto produk rusak, screenshot error), n8n otomatis mengunduh gambar tersebut, mengonversinya ke Base64, dan mengirimkannya ke Claude Vision.
- **Anti-Infinite Loop**: Pesan dari nomor bot sendiri (`BOT_WHATSAPP`), `fromMe: true`, pesan grup WhatsApp, dan broadcast otomatis disaring di node `Parse & Validasi Payload`.
- **Eskalasi 2 Lapis**:
  1. **Keyword Cepat**: Langsung mendeteksi permintaan manusia/komplain keras tanpa membuang token AI.
  2. **Sentimen AI**: Claude menganalisis konteks & sentimen (`positive | neutral | negative | angry`) dan menandai `escalate: true` bila mendeteksi kemarahan, permintaan refund, bukti transfer, atau pertanyaan di luar Knowledge Base.
- **Kontrol Admin via WhatsApp** (kirim langsung dari nomor `ADMIN_WHATSAPP` ke nomor bot):
  - `/resume 628123456789` → Mengaktifkan kembali AI CS untuk nomor tersebut setelah admin selesai menangani.
  - `/pause 628123456789` → Menghentikan sementara AI CS untuk nomor tersebut (24 jam) agar admin bisa membalas manual.
  - `/status 628123456789` → Mengecek apakah AI CS sedang aktif atau di-pause untuk nomor tersebut.

---

### Tahap 6: Uji Coba, Monitoring Visual, & Debugging

1. **Simulasi Lokal Tanpa Harus Chat WhatsApp**:
   Jalankan script uji coba (gunakan `/webhook/fonnte-cs` jika workflow **Active**, atau `/webhook-test/fonnte-cs` saat klik **Test workflow**):
   ```powershell
   # Tes chat normal
   .\scripts\test-webhook.ps1 -Scenario normal -WebhookUrl "http://localhost:5678/webhook/fonnte-cs"

   # Tes Claude Vision (lampiran gambar)
   .\scripts\test-webhook.ps1 -Scenario vision -WebhookUrl "http://localhost:5678/webhook/fonnte-cs"

   # Tes eskalasi & pause bot otomatis
   .\scripts\test-webhook.ps1 -Scenario escalate -WebhookUrl "http://localhost:5678/webhook/fonnte-cs"

   # Tes proteksi anti-infinite loop (harus terhenti di node Filter Pesan Valid)
   .\scripts\test-webhook.ps1 -Scenario antiloop -WebhookUrl "http://localhost:5678/webhook/fonnte-cs"

   # Tes perintah admin /resume
   .\scripts\test-webhook.ps1 -Scenario resume -WebhookUrl "http://localhost:5678/webhook/fonnte-cs"
   ```
2. **Monitoring Visual (Execution History)**:
   Buka menu **Executions** di n8n (`http://localhost:5678`) untuk meninjau setiap eksekusi secara visual: payload Fonnte, riwayat windowing, prompt yang dikirim ke Claude, respon JSON AI, hingga status pengiriman Fonnte.
3. **Inspeksi Database**:
   ```powershell
   .\scripts\check-db.ps1
   ```
