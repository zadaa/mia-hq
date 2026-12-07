<#
.SYNOPSIS
    Menghentikan seluruh container lokal (PostgreSQL, n8n, dan Cloudflare Tunnel).
    Data database dan workflow tetap tersimpan aman di Docker volumes.
#>

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

Write-Host "Menghentikan seluruh container AI Customer Support..." -ForegroundColor Cyan
docker compose --profile tunnel down
Write-Host "[OK] Semua container telah dihentikan. Data tetap tersimpan." -ForegroundColor Green
