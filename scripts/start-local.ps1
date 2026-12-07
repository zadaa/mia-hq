<#
.SYNOPSIS
    Menjalankan Virtual AI Customer Support secara lokal dengan Docker Compose + Cloudflare Tunnel HTTPS.
    Otomatis mendeteksi URL HTTPS tunnel, memperbarui WEBHOOK_URL di .env, dan menampilkan URL siap pakai untuk Fonnte.
#>

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env"

Set-Location $projectRoot

Write-Host "=== Virtual AI Customer Support - Local Launcher ===" -ForegroundColor Cyan

# 1. Cek Docker
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Perintah 'docker' belum ditemukan." -ForegroundColor Red
    Write-Host "Pastikan Docker Desktop sudah diinstal dan terminal sudah dibuka ulang." -ForegroundColor Yellow
    exit 1
}

try {
    docker info *> $null
} catch {
    Write-Host "[ERROR] Docker Engine belum berjalan. Silakan buka aplikasi 'Docker Desktop' dan tunggu statusnya Running." -ForegroundColor Red
    exit 1
}

# 2. Cek file .env
if (-not (Test-Path $envFile)) {
    Write-Host "[ERROR] File .env tidak ditemukan. Salin dari .env.example terlebih dahulu." -ForegroundColor Red
    exit 1
}

$envText = Get-Content $envFile -Raw
$warnings = @()
if ($envText -match "FONNTE_TOKEN=isi_token_fonnte_anda_disini") { $warnings += "FONNTE_TOKEN" }
if ($envText -match "ANTHROPIC_API_KEY=sk-ant-api03-isi_api_key_claude_anda_disini") { $warnings += "ANTHROPIC_API_KEY" }
if ($envText -match "BOT_WHATSAPP=6281234567890") { $warnings += "BOT_WHATSAPP" }
if ($envText -match "ADMIN_WHATSAPP=6289876543210") { $warnings += "ADMIN_WHATSAPP" }

if ($warnings.Count -gt 0) {
    Write-Host "`n[PERINGATAN] Variabel berikut di .env masih berisi nilai contoh:" -ForegroundColor Yellow
    $warnings | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow }
    Write-Host "Silakan isi kredensial asli Anda di .env lalu jalankan ulang skrip ini agar koneksi WhatsApp & Claude berfungsi.`n" -ForegroundColor Yellow
}

# 3. Jalankan PostgreSQL, n8n, dan Cloudflare Tunnel
Write-Host "[1/3] Menjalankan container PostgreSQL, n8n, dan Cloudflare Tunnel..." -ForegroundColor Cyan
docker compose --profile tunnel up -d

# 4. Ambil URL HTTPS publik dari Cloudflare Tunnel
Write-Host "[2/3] Menunggu URL HTTPS publik dari Cloudflare Tunnel..." -ForegroundColor Cyan
$tunnelUrl = $null
for ($i = 0; $i -lt 30; $i++) {
    $logs = docker logs ai-cs-tunnel 2>&1 | Out-String
    if ($logs -match "https://[a-zA-Z0-9-]+\.trycloudflare\.com") {
        $tunnelUrl = $Matches[0]
        break
    }
    Start-Sleep -Seconds 2
}

if ($tunnelUrl) {
    $webhookBase = "$tunnelUrl/"
    Write-Host "[OK] Tunnel HTTPS aktif: $tunnelUrl" -ForegroundColor Green

    # Perbarui WEBHOOK_URL di .env agar n8n memakai domain tunnel terbaru
    $updatedEnv = [regex]::Replace($envText, "(?m)^WEBHOOK_URL=.*$", "WEBHOOK_URL=$webhookBase")
    if ($updatedEnv -ne $envText) {
        Set-Content -Path $envFile -Value $updatedEnv -Encoding UTF8
        Write-Host "[3/3] Memperbarui WEBHOOK_URL di .env dan memuat ulang n8n..." -ForegroundColor Cyan
        docker compose up -d n8n
    } else {
        Write-Host "[3/3] WEBHOOK_URL sudah sesuai." -ForegroundColor Green
    }

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host "  SISTEM SIAP DIGUNAKAN DI LOKAL!" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "  Dashboard n8n       : http://localhost:5678" -ForegroundColor White
    Write-Host "  Webhook URL Fonnte  : $tunnelUrl/webhook/fonnte-cs" -ForegroundColor Yellow
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "`nLangkah di Dashboard Fonnte (md.fonnte.com):" -ForegroundColor Cyan
    Write-Host "  Device -> Edit -> Tempel Webhook URL di atas -> Save" -ForegroundColor White
    Write-Host "`nCatatan: Karena memakai Cloudflare Quick Tunnel gratis, URL akan berubah jika container tunnel di-restart." -ForegroundColor DarkGray
} else {
    Write-Host "[PERINGATAN] Belum berhasil membaca URL tunnel otomatis. Cek manual dengan: docker logs ai-cs-tunnel" -ForegroundColor Yellow
    Write-Host "Dashboard n8n lokal tetap bisa diakses di: http://localhost:5678" -ForegroundColor White
}
