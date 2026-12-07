<#
.SYNOPSIS
    Restore & jalankan MIA HQ di perangkat Windows baru (24/7) dalam 1 klik.
    Jalankan skrip ini setelah ekstrak mia-hq-migration-bundle.zip dan membuka Docker Desktop.
#>

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $projectRoot "backups"
$envFile = Join-Path $projectRoot ".env"

Set-Location $projectRoot

Write-Host "=== MIA HQ - Restore & Setup Perangkat Baru (Windows 24/7) ===" -ForegroundColor Cyan

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Docker Desktop belum berjalan. Buka Docker Desktop terlebih dahulu!" -ForegroundColor Red
    exit 1
}

$pgUser = "n8n_admin"
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^POSTGRES_USER=(.+)$") { $pgUser = $Matches[1].Trim() }
    }
}

# 1. Jalankan PostgreSQL dulu agar database & volume siap
Write-Host "[1/4] Menyalakan PostgreSQL..." -ForegroundColor Cyan
docker compose up -d postgres

Write-Host "      Menunggu PostgreSQL healthy..." -ForegroundColor DarkGray
for ($i = 0; $i -lt 30; $i++) {
    $status = docker inspect -f "{{.State.Health.Status}}" ai-cs-postgres 2>$null
    if ($status -eq "healthy") { break }
    Start-Sleep -Seconds 2
}

# 2. Restore database n8n & cs_support via docker cp (100% pure UTF-8!)
$n8nSql = Join-Path $backupDir "db-n8n.sql"
$csSql = Join-Path $backupDir "db-cs_support.sql"

if (Test-Path $n8nSql) {
    Write-Host "[2/4] Merestore database 'n8n' (akun, credential, workflow)..." -ForegroundColor Cyan
    docker cp $n8nSql ai-cs-postgres:/tmp/db-n8n.sql
    docker exec ai-cs-postgres psql -U $pgUser -d n8n -f /tmp/db-n8n.sql | Out-Null
    docker exec ai-cs-postgres rm -f /tmp/db-n8n.sql
}
if (Test-Path $csSql) {
    Write-Host "      Merestore database 'cs_support' (riwayat chat, sesi, eskalasi)..." -ForegroundColor Cyan
    docker cp $csSql ai-cs-postgres:/tmp/db-cs_support.sql
    docker exec ai-cs-postgres psql -U $pgUser -d cs_support -f /tmp/db-cs_support.sql | Out-Null
    docker exec ai-cs-postgres rm -f /tmp/db-cs_support.sql
}

# 3. Restore volume n8n_data
$n8nTar = Join-Path $backupDir "n8n_data.tar.gz"
if (Test-Path $n8nTar) {
    Write-Host "[3/4] Merestore volume 'n8n_data'..." -ForegroundColor Cyan
    docker compose create n8n | Out-Null
    $mounts = (docker inspect --format "{{json .Mounts}}" ai-cs-n8n) | ConvertFrom-Json
    $volName = ($mounts | Where-Object { $_.Destination -eq "/home/node/.n8n" } | Select-Object -First 1).Name
    if ($volName) {
        docker run --rm -v "${volName}:/dst" -v "${backupDir}:/src:ro" postgres:16-alpine sh -c "tar xzf /src/n8n_data.tar.gz -C /dst"
    }
}

# 4. Jalankan seluruh stack (PostgreSQL + n8n + Virtual Office + ngrok statis)
Write-Host "[4/4] Menyalakan seluruh layanan MIA HQ (--profile ngrok)..." -ForegroundColor Cyan
docker compose --profile ngrok up -d --build

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  MIA HQ BERHASIL PINDAH & AKTIF 24/7!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Virtual Office : http://localhost:3000" -ForegroundColor White
Write-Host "  n8n Workflow   : http://localhost:5678" -ForegroundColor White
Write-Host "  Webhook Fonnte : Tetap sama (otomatis via ngrok statis)" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Green
Write-Host "`nPENTING: Pastikan container di laptop LAMA sudah dimatikan (docker compose --profile ngrok down) agar domain ngrok tidak bentrok!" -ForegroundColor Yellow
