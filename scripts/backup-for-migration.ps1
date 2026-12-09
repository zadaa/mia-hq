<#
.SYNOPSIS
    Membuat paket migrasi MIA HQ (kode + database PostgreSQL n8n & cs_support + n8n_data)
    agar siap dipindahkan ke perangkat lain (Windows atau Linux) untuk jalan 24/7.
    KEAMANAN (S5): File `.env` TIDAK disertakan di dalam ZIP secara default agar rahasia
    (API key, token, password) tidak ikut tersebar. Pindahkan `.env` secara terpisah & terenkripsi
    atau gunakan switch -IncludeSecrets hanya bila memakai media terenkripsi pribadi.
#>
param(
    [switch]$IncludeSecrets
)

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

Write-Host "=== MIA HQ - Membuat Paket Migrasi 24/7 (Hardened S5) ===" -ForegroundColor Cyan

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

# 3. Backup volume n8n_data (deteksi nama volume via JSON mounts, pinned image T3)
Write-Host "[3/4] Backup volume 'n8n_data'..." -ForegroundColor Cyan
$mounts = (docker inspect --format "{{json .Mounts}}" ai-cs-n8n) | ConvertFrom-Json
$n8nVol = ($mounts | Where-Object { $_.Destination -eq "/home/node/.n8n" } | Select-Object -First 1).Name
if ($n8nVol) {
    docker run --rm -v "${n8nVol}:/src:ro" -v "${backupDir}:/out" postgres:16.4-alpine sh -c "tar czf /out/n8n_data.tar.gz -C /src ."
}

# 4. Kemas folder proyek ke staging sementara agar .env (default) & .git tidak ikut ke ZIP
Write-Host "[4/4] Mengemas paket ZIP migrasi (aman tanpa .env kecuali -IncludeSecrets)..." -ForegroundColor Cyan
$stagingDir = Join-Path ([System.IO.Path]::GetTempPath()) ("mia-hq-stage-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null

try {
    $excludeNames = @(".git", "node_modules")
    if (-not $IncludeSecrets) {
        $excludeNames += ".env"
    }

    Get-ChildItem -Path $projectRoot -Force | Where-Object {
        $excludeNames -notcontains $_.Name
    } | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination (Join-Path $stagingDir $_.Name) -Recurse -Force
    }

    $zipPath = Join-Path (Split-Path -Parent $projectRoot) "mia-hq-migration-bundle.zip"
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stagingDir, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
}
finally {
    if (Test-Path $stagingDir) {
        Remove-Item -Path $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$sizeMB = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "`n[SELESAI] Paket migrasi siap dipindahkan!" -ForegroundColor Green
Write-Host "  File ZIP : $zipPath ($sizeMB MB)" -ForegroundColor Yellow
if ($IncludeSecrets) {
    Write-Host "  PERINGATAN: Anda menyertakan .env (-IncludeSecrets). Enkripsi/pindahkan lewat media offline terpercaya — JANGAN upload publik!" -ForegroundColor Red
} else {
    Write-Host "  Keamanan : File .env DIKECUALIKAN secara default (S5). Salin .env terpisah via channel aman (SCP / password manager)." -ForegroundColor Green
}
