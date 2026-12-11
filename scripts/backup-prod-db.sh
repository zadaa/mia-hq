#!/usr/bin/env bash
# ==============================================================================
# MIA HQ — Production Encrypted Database & SOP Backup Script (S5, B.3, B.4, E)
# Menjalankan backup harian database PostgreSQL (cs_support & n8n) + SOP .md
# dengan enkripsi AES-256-CBC (PBKDF2), membaca passphrase dari FILE (-pass file:...)
# agar tidak pernah tampil di daftar proses server (B.4), mendukung salinan
# offsite terenkripsi (B.3), serta retensi otomatis 14 hari.
#
# Setup awal di server (tanpa sudo — Section E):
#   openssl rand -base64 32 > "$HOME/.mia-backup-pass" && chmod 600 "$HOME/.mia-backup-pass"
#   chmod +x "$HOME/mia-hq/scripts/backup-prod-db.sh"
#
# Contoh cron (crontab -e):
#   0 2 * * * $HOME/mia-hq/scripts/backup-prod-db.sh >> $HOME/mia-backups/backup.log 2>&1
#
# Opsional offsite (B.3) — tambahkan env di baris cron untuk salinan luar server:
#   OFFSITE_RSYNC_TARGET="backupuser@backup-host:/backups/mia-hq/"
#   atau OFFSITE_RCLONE_REMOTE="gdrive-encrypted:mia-hq-backups"
# ==============================================================================
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$HOME/mia-hq}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/mia-backups}"
BACKUP_PASSPHRASE_FILE="${BACKUP_PASSPHRASE_FILE:-$HOME/.mia-backup-pass}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
ENV_FILE="${PROJECT_DIR}/.env"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
WORK_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

mkdir -p "${BACKUP_ROOT}"
chmod 700 "${BACKUP_ROOT}"

# B.4: Wajib membaca passphrase dari file (mode 600) agar tidak terlihat di `ps aux`
if [[ ! -f "${BACKUP_PASSPHRASE_FILE}" ]]; then
  echo "[ERROR] File passphrase tidak ditemukan: ${BACKUP_PASSPHRASE_FILE}" >&2
  echo "        Buat sekali dengan: openssl rand -base64 32 > \"${BACKUP_PASSPHRASE_FILE}\" && chmod 600 \"${BACKUP_PASSPHRASE_FILE}\"" >&2
  exit 1
fi

PERM="$(stat -c '%a' "${BACKUP_PASSPHRASE_FILE}" 2>/dev/null || stat -f '%OLp' "${BACKUP_PASSPHRASE_FILE}" 2>/dev/null || echo '')"
if [[ -n "${PERM}" && "${PERM}" != "600" && "${PERM}" != "400" ]]; then
  echo "[ERROR] Izin file ${BACKUP_PASSPHRASE_FILE} terlalu longgar (${PERM}). Wajib chmod 600." >&2
  exit 1
fi

PG_USER="${POSTGRES_USER:-n8n_admin}"
if [[ -z "${POSTGRES_USER:-}" && -f "${ENV_FILE}" ]]; then
  FOUND_USER="$(grep -E '^POSTGRES_USER=' "${ENV_FILE}" | cut -d'=' -f2- | tr -d '\r' | sed "s/^['\"]//;s/['\"]$//" || true)"
  [[ -n "${FOUND_USER}" ]] && PG_USER="${FOUND_USER}"
fi

echo "[$(date -Iseconds)] Memulai backup terenkripsi MIA HQ..."

# 1. Dump database cs_support (data-only + full) dan n8n
docker exec ai-cs-postgres pg_dump -U "${PG_USER}" --data-only --encoding=UTF8 cs_support > "${WORK_DIR}/cs_support-data.sql"
docker exec ai-cs-postgres pg_dump -U "${PG_USER}" --clean --if-exists --encoding=UTF8 cs_support > "${WORK_DIR}/cs_support-full.sql"
docker exec ai-cs-postgres pg_dump -U "${PG_USER}" --clean --if-exists --encoding=UTF8 n8n > "${WORK_DIR}/n8n.sql"

# 2. Salin Knowledge Base SOP (tanpa .env!)
if [[ -f "${PROJECT_DIR}/knowledge-base/sop-knowledge-base.md" ]]; then
  cp "${PROJECT_DIR}/knowledge-base/sop-knowledge-base.md" "${WORK_DIR}/sop-knowledge-base.md"
fi

# 3. Kompres + Enkripsi AES-256-CBC (PBKDF2) dengan -pass file:... (B.4)
OUT_FILE="${BACKUP_ROOT}/mia-hq-backup-${STAMP}.tar.gz.enc"
tar -czf - -C "${WORK_DIR}" . | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 -pass "file:${BACKUP_PASSPHRASE_FILE}" -out "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

# 4. Salinan offsite terenkripsi di luar server (B.3 — opsional via env)
if [[ -n "${OFFSITE_RSYNC_TARGET:-}" ]]; then
  echo "[$(date -Iseconds)] Menyalin arsip terenkripsi ke offsite rsync: ${OFFSITE_RSYNC_TARGET}"
  rsync -az "${OUT_FILE}" "${OFFSITE_RSYNC_TARGET}"
elif [[ -n "${OFFSITE_RCLONE_REMOTE:-}" ]]; then
  echo "[$(date -Iseconds)] Menyalin arsip terenkripsi ke offsite rclone: ${OFFSITE_RCLONE_REMOTE}"
  rclone copy "${OUT_FILE}" "${OFFSITE_RCLONE_REMOTE}"
else
  echo "[WARN] Backup hanya tersimpan lokal (${OUT_FILE}). Set OFFSITE_RSYNC_TARGET atau OFFSITE_RCLONE_REMOTE untuk salinan luar server (B.3)."
fi

# 5. Hapus arsip lokal lebih tua dari RETENTION_DAYS
find "${BACKUP_ROOT}" -type f -name "mia-hq-backup-*.tar.gz.enc" -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date -Iseconds)] Backup terenkripsi selesai: ${OUT_FILE}"
echo "# Cara dekripsi saat restore:"
echo "# openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in ${OUT_FILE} -pass file:${BACKUP_PASSPHRASE_FILE} | tar -xzf - -C /tmp/restore"
