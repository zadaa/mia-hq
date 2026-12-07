<#
.SYNOPSIS
    Simulator Webhook Fonnte untuk menguji workflow n8n secara lokal (Tahap 6).
.EXAMPLE
    .\scripts\test-webhook.ps1 -Scenario normal
    .\scripts\test-webhook.ps1 -Scenario vision
    .\scripts\test-webhook.ps1 -Scenario escalate
    .\scripts\test-webhook.ps1 -Scenario antiloop
    .\scripts\test-webhook.ps1 -Scenario resume
#>

param(
    [ValidateSet("normal", "vision", "escalate", "antiloop", "resume")]
    [string]$Scenario = "normal",
    [string]$WebhookUrl = "http://localhost:5678/webhook-test/fonnte-cs",
    [string]$CustomerPhone = "628111222333",
    [string]$BotPhone = "6281234567890",
    [string]$AdminPhone = "6289876543210"
)

$payload = switch ($Scenario) {
    "normal" {
        @{
            device  = $BotPhone
            sender  = $CustomerPhone
            name    = "Budi Santoso"
            message = "Halo min, harga Paket Pro berapa ya? Dan apakah ada free trial?"
            url     = ""
            isgroup = $false
            fromMe  = $false
        }
    }
    "vision" {
        @{
            device    = $BotPhone
            sender    = $CustomerPhone
            name      = "Budi Santoso"
            message   = "Min tolong cek gambar ini ya"
            url       = "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3a/Cat03.jpg/320px-Cat03.jpg"
            extension = "jpg"
            type      = "image"
            isgroup   = $false
            fromMe    = $false
        }
    }
    "escalate" {
        @{
            device  = $BotPhone
            sender  = $CustomerPhone
            name    = "Budi Santoso"
            message = "Saya kecewa berat! Tolong saya mau bicara dengan manusia / admin sekarang juga!"
            url     = ""
            isgroup = $false
            fromMe  = $false
        }
    }
    "antiloop" {
        @{
            device  = $BotPhone
            sender  = $BotPhone
            name    = "Bot Sendiri"
            message = "Ini pesan dari nomor bot sendiri, harus diabaikan agar tidak infinite loop"
            url     = ""
            isgroup = $false
            fromMe  = $true
        }
    }
    "resume" {
        @{
            device  = $BotPhone
            sender  = $AdminPhone
            name    = "Admin CS"
            message = "/resume $CustomerPhone"
            url     = ""
            isgroup = $false
            fromMe  = $false
        }
    }
}

$jsonBody = $payload | ConvertTo-Json -Depth 5
Write-Host "=== Mengirim simulasi webhook ($Scenario) ke: $WebhookUrl ===" -ForegroundColor Cyan
Write-Host $jsonBody -ForegroundColor DarkGray

try {
    $response = Invoke-RestMethod -Uri $WebhookUrl -Method Post -ContentType "application/json" -Body $jsonBody
    Write-Host "`n[OK] Webhook diterima oleh n8n!" -ForegroundColor Green
    $response | ConvertTo-Json -Depth 5
    Write-Host "`nTip: Buka menu 'Executions' di n8n (http://localhost:5678) untuk inspeksi visual payload, prompt, dan respon AI." -ForegroundColor Yellow
} catch {
    Write-Host "`n[ERROR] Gagal menghubungi webhook n8n:" -ForegroundColor Red
    Write-Host $_.Exception.Message -ForegroundColor Red
    Write-Host "Pastikan Docker sudah berjalan dan workflow n8n dalam mode 'Listen for Test Event' (jika pakai /webhook-test/) atau Active (jika pakai /webhook/)." -ForegroundColor Yellow
}
