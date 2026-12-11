#!/usr/bin/env bash
# ==============================================================================
# MIA HQ — Migrasi Data Chat Aman (Data-Only cs_support — A.4)
#
# PENTING:
# - Skrip ini HANYA mengimpor ISI data (pg_dump --data-only) ke database
#   `cs_support` pada server baru yang sudah diinisialisasi bersih oleh
#   `docker-compose.prod.yml` (sehingga schema & hak akses `cs_office_user`
#   TIDAK terhapus).
# - Database `n8n` dan volume `n8n_data` TIDAK pernah dipulihkan dari laptop
#   lama agar celah workflow lama tidak terbawa ke server produksi.
#
# Cara pakai:
#   1. Di laptop lama:
#      docker exec ai-cs-postgres pg_dump -U n8n_admin --data-only --encoding=UTF8 -f /tmp/cs-data.sql cs_support
#      docker cp ai-cs-postgres:/tmp/cs-data.sql cs-data.sql
#   2. Salin ke server: scp cs-data.sql user@server:~/mia-hq/cs-data.sql
#   3. Di server (saat container sudah jalan via docker-compose.prod.yml & DB cs_support masih kosong):
#      ./scripts/restore-on-new-device.sh ~/mia-hq/cs-data.sql
#   4. Hapus file cs-data.sql di laptop dan server setelah verifikasi selesai!
# ==============================================================================
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_ROOT/.env"
DATA_FILE="${1:-$PROJECT_ROOT/cs-data.sql}"

if [ ! -f "$DATA_FILE" ]; then
  echo "[ERROR] File data-only dump tidak ditemukan: $DATA_FILE" >&2
  echo "Cara pakai: $0 /path/to/cs-data.sql" >&2
  exit 1
fi

# Tolak file dump penuh (CREATE/DROP TABLE) karena akan menghapus grant cs_office_user!
if grep -qiE '^\s*(DROP|CREATE)\s+(TABLE|SCHEMA|DATABASE)\b' "$DATA_FILE"; then
  echo "[ERROR] File $DATA_FILE berisi perintah DDL (DROP/CREATE TABLE)." >&2
  echo "        Untuk keamanan hak akses cs_office_user (A.4), wajib gunakan dump --data-only!" >&2
  exit 1
fi

PG_USER="n8n_admin"
if [ -f "$ENV_FILE" ]; then
  FOUND_USER=$(grep -E '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2- | tr -d '\r' | sed "s/^['\"]//;s/['\"]$//" || true)
  [ -n "$FOUND_USER" ] && PG_USER="$FOUND_USER"
fi

echo "=== MIA HQ — Import Data-Only cs_support (Aman A.4) ==="

STATUS=$(docker inspect -f '{{.State.Health.Status}}' ai-cs-postgres 2>/dev/null || true)
if [ "$STATUS" != "healthy" ]; then
  echo "[ERROR] Container ai-cs-postgres belum healthy. Jalankan dulu:" >&2
  echo "        docker compose -f docker-compose.prod.yml up -d" >&2
  exit 1
fi

EXISTING_ROWS=$(docker exec ai-cs-postgres psql -tAc "SELECT COUNT(*) FROM chat_history;" -U "$PG_USER" -d cs_support | tr -d '[:space:]')
if [ "${EXISTING_ROWS:-0}" != "0" ]; then
  echo "[ERROR] Tabel chat_history di server tidak kosong ($EXISTING_ROWS baris). Import dibatalkan agar tidak bentrok." >&2
  exit 1
fi

echo "[1/2] Mengimpor isi cs_support secara transaksional..."
docker exec -i ai-cs-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U "$PG_USER" -d cs_support < "$DATA_FILE"

echo "[2/2] Memverifikasi jumlah baris terimpor..."
docker exec ai-cs-postgres psql -U "$PG_USER" -d cs_support -c "SELECT (SELECT COUNT(*) FROM chat_sessions) AS sessions, (SELECT COUNT(*) FROM chat_history) AS messages, (SELECT COUNT(*) FROM escalation_logs) AS escalations;"

echo ""
echo "[SELESAI] Data cs_support berhasil dipindahkan tanpa merusak role cs_office_user!"
echo "PENTING: Segera hapus file '$DATA_FILE' di server dan laptop lama (rm -f '$DATA_FILE') karena berisi data chat pelanggan."
