#!/usr/bin/env bash
set -euo pipefail

# Restore & jalankan MIA HQ di perangkat Linux / Ubuntu / Mini-PC / VPS (24/7)
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="$PROJECT_ROOT/backups"
ENV_FILE="$PROJECT_ROOT/.env"

cd "$PROJECT_ROOT"

echo "=== MIA HQ - Restore & Setup Perangkat Baru (Linux 24/7) ==="

PG_USER="n8n_admin"
if [ -f "$ENV_FILE" ]; then
  FOUND_USER=$(grep -E '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2- | tr -d '\r' || true)
  [ -n "$FOUND_USER" ] && PG_USER="$FOUND_USER"
fi

echo "[1/4] Menyalakan PostgreSQL..."
docker compose up -d postgres

echo "      Menunggu PostgreSQL healthy..."
for i in $(seq 1 30); do
  STATUS=$(docker inspect -f '{{.State.Health.Status}}' ai-cs-postgres 2>/dev/null || true)
  [ "$STATUS" = "healthy" ] && break
  sleep 2
done

if [ -f "$BACKUP_DIR/db-n8n.sql" ]; then
  echo "[2/4] Merestore database 'n8n'..."
  docker exec -i ai-cs-postgres psql -U "$PG_USER" -d n8n < "$BACKUP_DIR/db-n8n.sql" >/dev/null
fi

if [ -f "$BACKUP_DIR/db-cs_support.sql" ]; then
  echo "      Merestore database 'cs_support'..."
  docker exec -i ai-cs-postgres psql -U "$PG_USER" -d cs_support < "$BACKUP_DIR/db-cs_support.sql" >/dev/null
fi

if [ -f "$BACKUP_DIR/n8n_data.tar.gz" ]; then
  echo "[3/4] Merestore volume 'n8n_data'..."
  docker compose create n8n >/dev/null
  VOL_NAME=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/home/node/.n8n" }}{{ .Name }}{{ end }}{{ end }}' ai-cs-n8n)
  if [ -n "$VOL_NAME" ]; then
    docker run --rm -v "${VOL_NAME}:/dst" -v "${BACKUP_DIR}:/src:ro" postgres:16-alpine sh -c "tar xzf /src/n8n_data.tar.gz -C /dst"
  fi
fi

echo "[4/4] Menyalakan seluruh layanan MIA HQ (--profile ngrok)..."
docker compose --profile ngrok up -d --build

echo ""
echo "============================================================"
echo "  MIA HQ BERHASIL PINDAH & AKTIF 24/7!"
echo "============================================================"
echo "  Virtual Office : http://localhost:3000"
echo "  n8n Workflow   : http://localhost:5678"
echo "  Webhook Fonnte : Tetap sama (otomatis via ngrok statis)"
echo "============================================================"
echo "PENTING: Pastikan container di laptop LAMA sudah dimatikan agar domain ngrok tidak bentrok!"
