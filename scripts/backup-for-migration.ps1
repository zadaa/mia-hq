<#
.SYNOPSIS
    Membuat paket migrasi lengkap MIA HQ (kode + .env + database PostgreSQL n8n & cs_support + n8n_data)
    agar siap dipindahkan ke perangkat lain (Windows atau Linux) untuk jalan 24/7 tanpa setup ulang.
#>

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectRoot = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $projectRoot "backups"
$envFile = Join-Path $projectRoot ".env"

New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

# Ambil POSTGRES_USER dari .env
$pgUser = "n8n_admin"
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^POSTGRES_USER=(.+)$") { $pgUser = $Matches[1].Trim() }
    }
}

Write-Host "=== MIA HQ - Membuat Paket Migrasi 24/7 ===" -ForegroundColor Cyan

# 1. Dump database n8n (pure UTF-8 via pg_dump -f + docker cp)
Write-Host "[1/4] Backup database PostgreSQL 'n8n'..." -ForegroundColor Cyan
$n8nSql = Join-Path $backupDir "db-n8n.sql"
docker exec ai-cs-postgres pg_dump -U $pgUser --clean --if-exists --encoding=UTF8 -f /tmp/db-n8n.sql n8n
docker cp ai-cs-postgres:/tmp/db-n8n.sql $n8nSql
docker exec ai-cs-postgres rm -f /tmp/db-n8n.sql

# 2. Dump database cs_support (chat_history, chat_sessions, escalation_logs)
Write-Host "[2/4] Backup database PostgreSQL 'cs_support'..." -ForegroundColor Cyan
$csSql = Join-Path $backupDir "db-cs_support.sql"
docker exec ai-cs-postgres pg_dump -U $pgUser --clean --if-exists --encoding=UTF8 -f /tmp/db-cs_support.sql cs_support
docker cp ai-cs-postgres:/tmp/db-cs_support.sql $csSql
docker exec ai-cs-postgres rm -f /tmp/db-cs_support.sql

# 3. Backup volume n8n_data (deteksi nama volume via JSON mounts agar aman di PowerShell)
Write-Host "[3/4] Backup volume 'n8n_data'..." -ForegroundColor Cyan
$mounts = (docker inspect --format "{{json .Mounts}}" ai-cs-n8n) | ConvertFrom-Json
$n8nVol = ($mounts | Where-Object { $_.Destination -eq "/home/node/.n8n" } | Select-Object -First 1).Name
if ($n8nVol) {
    docker run --rm -v "${n8nVol}:/src:ro" -v "${backupDir}:/out" postgres:16-alpine sh -c "tar czf /out/n8n_data.tar.gz -C /src ."
}

# 4. Kemas seluruh folder proyek TERMASUK .env ke 1 file ZIP (ZipFile menyertakan dotfiles!)
Write-Host "[4/4] Mengemas paket ZIP migrasi (termasuk .env & backups/)..." -ForegroundColor Cyan
$zipPath = Join-Path (Split-Path -Parent $projectRoot) "mia-hq-migration-bundle.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($projectRoot, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $true)

$sizeMB = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "`n[SELESAI] Paket migrasi siap dipindahkan!" -ForegroundColor Green
Write-Host "  File ZIP : $zipPath ($sizeMB MB)" -ForegroundColor Yellow
Write-Host "  Isi      : Kode proyek + .env + SOP + db-n8n.sql + db-cs_support.sql + n8n_data.tar.gz" -ForegroundColor White
Write-Host "  PENTING  : Berisi .env (API keys & token). Pindahkan lewat Flashdisk/SCP/Drive pribadi — JANGAN upload publik!" -ForegroundColor Red
