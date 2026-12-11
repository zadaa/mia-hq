<#
.SYNOPSIS
    Mengekspor HANYA isi data chat dari database PostgreSQL `cs_support` (--data-only)
    untuk dipindahkan secara aman ke server produksi baru (A.4 & S5).

    KEAMANAN:
    - TIDAK mengekspor `.env` (rahasia/API key harus dibuat baru di server produksi).
    - TIDAK mengekspor database `n8n` / volume `n8n_data` agar workflow lama tidak
      membawa celah keamanan ke server baru.
    - Menggunakan `--data-only` agar schema & hak akses role `cs_office_user` di server
      baru tetap utuh saat import.
#>

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $projectRoot "backups"
$envFile = Join-Path $projectRoot ".env"

New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

$pgUser = "n8n_admin"
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^POSTGRES_USER=(.+)$") { $pgUser = $Matches[1].Trim().Trim("'`"") }
    }
}

Write-Host "=== MIA HQ — Export Data-Only cs_support untuk Migrasi Server (A.4) ===" -ForegroundColor Cyan

$csDataSql = Join-Path $backupDir "cs-data.sql"
Write-Host "[1/2] Mengekspor isi database 'cs_support' (--data-only, UTF-8)..." -ForegroundColor Cyan
docker exec ai-cs-postgres pg_dump -U $pgUser --data-only --encoding=UTF8 -f /tmp/cs-data.sql cs_support
docker cp ai-cs-postgres:/tmp/cs-data.sql $csDataSql
docker exec ai-cs-postgres rm -f /tmp/cs-data.sql

Write-Host "[2/2] Verifikasi hasil ekspor..." -ForegroundColor Cyan
$sizeKB = [math]::Round((Get-Item $csDataSql).Length / 1KB, 2)

Write-Host "`n[SELESAI] File data-only siap dipindahkan ke server produksi!" -ForegroundColor Green
Write-Host "  File     : $csDataSql ($sizeKB KB)" -ForegroundColor Yellow
Write-Host "  Transfer : scp `"$csDataSql`" user@server:~/mia-hq/cs-data.sql" -ForegroundColor White
Write-Host "  Import   : ./scripts/restore-on-new-device.sh ~/mia-hq/cs-data.sql" -ForegroundColor White
Write-Host "  PENTING  : Hapus cs-data.sql di laptop dan server setelah import berhasil (berisi data pelanggan)." -ForegroundColor Red
