<#
.SYNOPSIS
    Mengimpor data chat (cs-data.sql hasil pg_dump --data-only) ke database cs_support
    pada perangkat Windows baru secara aman (A.4).
    TIDAK mengimpor database n8n / n8n_data lama dan TIDAK memakai ngrok.
#>
param(
    [string]$DataFile = ""
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env"
if (-not $DataFile) {
    $DataFile = Join-Path $projectRoot "backups\cs-data.sql"
}

if (-not (Test-Path $DataFile)) {
    Write-Host "[ERROR] File dump --data-only tidak ditemukan: $DataFile" -ForegroundColor Red
    exit 1
}

$rawSql = Get-Content -Path $DataFile -Raw
if ($rawSql -match "(?im)^\s*(DROP|CREATE)\s+(TABLE|SCHEMA|DATABASE)\b") {
    Write-Host "[ERROR] File berisi DDL (DROP/CREATE TABLE). Wajib gunakan dump --data-only agar role cs_office_user tidak rusak (A.4)." -ForegroundColor Red
    exit 1
}

$pgUser = "n8n_admin"
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^POSTGRES_USER=(.+)$") { $pgUser = $Matches[1].Trim().Trim("'`"") }
    }
}

Write-Host "=== MIA HQ — Import Data-Only cs_support (Windows, Aman A.4) ===" -ForegroundColor Cyan

$status = docker inspect -f "{{.State.Health.Status}}" ai-cs-postgres 2>$null
if ($status -ne "healthy") {
    Write-Host "[ERROR] Container ai-cs-postgres belum healthy. Jalankan 'docker compose up -d' terlebih dahulu." -ForegroundColor Red
    exit 1
}

$existingRows = (docker exec ai-cs-postgres psql -tAc "SELECT COUNT(*) FROM chat_history;" -U $pgUser -d cs_support).Trim()
if ($existingRows -ne "0") {
    Write-Host "[ERROR] Tabel chat_history tidak kosong ($existingRows baris). Import dibatalkan." -ForegroundColor Red
    exit 1
}

Write-Host "[1/2] Menyalin & mengimpor cs-data.sql secara transaksional..." -ForegroundColor Cyan
docker cp $DataFile ai-cs-postgres:/tmp/cs-data.sql
try {
    docker exec ai-cs-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U $pgUser -d cs_support -f /tmp/cs-data.sql
} finally {
    docker exec ai-cs-postgres rm -f /tmp/cs-data.sql
}

Write-Host "[2/2] Verifikasi hasil import:" -ForegroundColor Cyan
docker exec ai-cs-postgres psql -U $pgUser -d cs_support -c "SELECT (SELECT COUNT(*) FROM chat_sessions) AS sessions, (SELECT COUNT(*) FROM chat_history) AS messages, (SELECT COUNT(*) FROM escalation_logs) AS escalations;"

Write-Host "`n[SELESAI] Data cs_support berhasil dipindahkan tanpa merusak role cs_office_user!" -ForegroundColor Green
Write-Host "PENTING: Hapus file '$DataFile' setelah verifikasi selesai karena berisi data chat pelanggan." -ForegroundColor Yellow
