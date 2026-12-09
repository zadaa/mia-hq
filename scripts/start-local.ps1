<#
.SYNOPSIS
    Menjalankan Virtual AI Customer Support (MIA HQ) secara lokal dengan Docker Compose ter-hardening.
    Port 5678 & 3000 hanya terikat di 127.0.0.1 (lokal), tanpa quick tunnel/ngrok (S6).
#>

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env"

Set-Location $projectRoot

Write-Host "=== MIA HQ - Local Hardened Launcher ===" -ForegroundColor Cyan

# 1. Cek Docker
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Perintah 'docker' belum ditemukan. Pastikan Docker Desktop sudah terinstal." -ForegroundColor Red
    exit 1
}

try {
    docker info *> $null
} catch {
    Write-Host "[ERROR] Docker Engine belum berjalan. Buka aplikasi 'Docker Desktop' dan tunggu statusnya Running." -ForegroundColor Red
    exit 1
}

# 2. Cek file .env
if (-not (Test-Path $envFile)) {
    Write-Host "[ERROR] File .env tidak ditemukan. Salin dari .env.example terlebih dahulu." -ForegroundColor Red
    exit 1
}

$envText = Get-Content $envFile -Raw
$warnings = @()
if ($envText -match "OFFICE_ADMIN_PASSWORD_HASH=GANTI_DENGAN_HASIL") { $warnings += "OFFICE_ADMIN_PASSWORD_HASH (jalankan: node scripts/hash-password.js)" }
if ($envText -match "WEBHOOK_SECRET_PATH=GANTI_DENGAN_RANDOM") { $warnings += "WEBHOOK_SECRET_PATH" }
if ($envText -match "FONNTE_TOKEN=isi_token_fonnte_anda_disini") { $warnings += "FONNTE_TOKEN" }
if ($envText -match "ANTHROPIC_API_KEY=isi_api_key_claude") { $warnings += "ANTHROPIC_API_KEY" }

if ($warnings.Count -gt 0) {
    Write-Host "`n[PERINGATAN] Variabel wajib berikut di .env masih berisi nilai placeholder:" -ForegroundColor Yellow
    $warnings | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow }
    Write-Host "Lengkapi file .env terlebih dahulu sebelum menjalankan stack.`n" -ForegroundColor Yellow
    exit 1
}

# 3. Jalankan PostgreSQL, n8n, dan Virtual Office (bind 127.0.0.1 only)
Write-Host "[1/1] Menjalankan container PostgreSQL, n8n, dan MIA Virtual Office..." -ForegroundColor Cyan
docker compose up -d --build

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  MIA HQ LOKAL SIAP DIGUNAKAN (HARDENED)!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  MIA Virtual Office : http://127.0.0.1:3000  (Wajib Login)" -ForegroundColor White
Write-Host "  Editor n8n         : http://127.0.0.1:5678  (Lokal saja)" -ForegroundColor White
Write-Host "============================================================" -ForegroundColor Green
