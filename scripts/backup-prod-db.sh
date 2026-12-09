#!/usr/bin/env bash
# ==============================================================================
# MIA HQ — Production Encrypted Database & SOP Backup Script (S5)
# Menjalankan backup harian database PostgreSQL (cs_support & n8n) + SOP .md
# dengan enkripsi AES-256-CBC (PBKDF2) dan retensi otomatis 14 hari.
#
# Contoh penggunaan via cron (crontab -e):
#   0 2 * * * BACKUP_PASSPHRASE_FILE=/root/.mia-backup-pass /opt/mia-hq/scripts/backup-prod-db.sh >> /var/log/mia-backup.log 2>&1
# ==============================================================================
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/opt/mia-hq}"
BACKUP_ROOT="${BACKUP_ROOT:-/opt/mia-backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PG_USER="${POSTGRES_USER:-n8n_admin}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
WORK_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

mkdir -p "${BACKUP_ROOT}"
chmod 700 "${BACKUP_ROOT}"

# Ambil passphrase enkripsi dari file aman (mode 600) atau env var
PASSPHRASE=""
if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" && -f "${BACKUP_PASSPHRASE_FILE}" ]]; then
  PASSPHRASE="$(cat "${BACKUP_PASSPHRASE_FILE}")"
elif [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  PASSPHRASE="${BACKUP_PASSPHRASE}"
else
  echo "[ERROR] BACKUP_PASSPHRASE atau BACKUP_PASSPHRASE_FILE wajib diisi agar backup terenkripsi (S5)." >&2
  exit 1
fi

echo "[$(date -Iseconds)] Memulai backup terenkripsi MIA HQ..."

# 1. Dump database cs_support dan n8n
docker exec ai-cs-postgres pg_dump -U "${PG_USER}" --clean --if-exists --encoding=UTF8 cs_support > "${WORK_DIR}/cs_support.sql"
docker exec ai-cs-postgres pg_dump -U "${PG_USER}" --clean --if-exists --encoding=UTF8 n8n > "${WORK_DIR}/n8n.sql"

# 2. Salin Knowledge Base SOP (tanpa .env!)
if [[ -f "${PROJECT_DIR}/knowledge-base/sop-knowledge-base.md" ]]; then
  cp "${PROJECT_DIR}/knowledge-base/sop-knowledge-base.md" "${WORK_DIR}/sop-knowledge-base.md"
fi

# 3. Kompres + Enkripsi AES-256-CBC dengan PBKDF2
OUT_FILE="${BACKUP_ROOT}/mia-hq-backup-${STAMP}.tar.gz.enc"
tar -czf - -C "${WORK_DIR}" . | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 -pass "pass:${PASSPHRASE}" -out "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

# 4. Hapus arsip backup lebih tua dari RETENTION_DAYS
find "${BACKUP_ROOT}" -type f -name "mia-hq-backup-*.tar.gz.enc" -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date -Iseconds)] Backup terenkripsi selesai: ${OUT_FILE}"
echo "# Cara dekripsi saat restore:"
echo "# openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in ${OUT_FILE} -pass file:/root/.mia-backup-pass | tar -xzf - -C /tmp/restore"
