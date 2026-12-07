<#
.SYNOPSIS
    Melihat isi database memori chat & status eskalasi di PostgreSQL Docker (Tahap 2 & 6).
#>

$envPath = Join-Path $PSScriptRoot "..\.env"
$pgUser = "n8n_admin"

if (Test-Path $envPath) {
    Get-Content $envPath | ForEach-Object {
        if ($_ -match "^POSTGRES_USER=(.+)$") {
            $pgUser = $Matches[1].Trim()
        }
    }
}

Write-Host "`n=== 1. RIWAYAT CHAT TERAKHIR (chat_history) ===" -ForegroundColor Cyan
docker exec -it ai-cs-postgres psql -U $pgUser -d cs_support -c "SELECT id, session_id, sender, LEFT(message, 60) AS message_preview, sentiment, timestamp FROM chat_history ORDER BY timestamp DESC LIMIT 15;"

Write-Host "`n=== 2. STATUS SESI & PAUSE BOT (chat_sessions) ===" -ForegroundColor Cyan
docker exec -it ai-cs-postgres psql -U $pgUser -d cs_support -c "SELECT session_id, customer_name, is_escalated, bot_paused_until, LEFT(escalation_reason, 50) AS reason FROM chat_sessions ORDER BY updated_at DESC LIMIT 10;"

Write-Host "`n=== 3. LOG ESKALASI ADMIN (escalation_logs) ===" -ForegroundColor Cyan
docker exec -it ai-cs-postgres psql -U $pgUser -d cs_support -c "SELECT id, session_id, trigger_type, LEFT(reason, 50) AS reason, admin_notified, resolved_at, created_at FROM escalation_logs ORDER BY created_at DESC LIMIT 10;"
