-- ============================================================================
-- TAHAP 2: LAPISAN MEMORI (CONVERSATIONAL MEMORY) & HUMAN-IN-THE-LOOP STATE
-- Database terpisah: cs_support (terpisah dari metadata internal n8n)
--
-- CATATAN KEAMANAN (T5):
-- Docker Compose menggunakan `database/01-init-cs-memory.sh` yang menjalankan
-- skema di bawah ini sekaligus membuat role least-privilege `cs_office_user`
-- khusus untuk Virtual Office (tanpa akses ke database `n8n`).
-- File init.sql ini disimpan sebagai referensi skema SQL murni.
-- ============================================================================

CREATE DATABASE cs_support;

\connect cs_support;

-- 1. Tabel Riwayat Chat (Tahap 2.2)
-- Menyimpan percakapan per nomor WhatsApp (session_id) untuk windowing memori AI
CREATE TABLE IF NOT EXISTS chat_history (
    id          BIGSERIAL PRIMARY KEY,
    session_id  VARCHAR(32) NOT NULL,                 -- Nomor WhatsApp (format 628xxx)
    sender      VARCHAR(16) NOT NULL CHECK (sender IN ('user', 'assistant', 'admin', 'system')),
    message     TEXT NOT NULL,
    media_url   TEXT,                                 -- URL lampiran gambar/dokumen dari Fonnte
    media_type  VARCHAR(64),                          -- MIME type jika ada media
    sentiment   VARCHAR(32),                          -- positive | neutral | negative | angry
    category    VARCHAR(32),                          -- bug | nanya_data | human_error | umum
    timestamp   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index untuk mempercepat query windowing (Tahap 2.3: 5-10 pesan terakhir per session_id)
CREATE INDEX IF NOT EXISTS idx_chat_history_session_ts
    ON chat_history (session_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_chat_history_category
    ON chat_history (category);

-- 2. Tabel Status Sesi & Eskalasi (Tahap 5.2: Human-in-the-Loop)
-- Mengontrol apakah bot sedang di-pause sementara karena sudah dialihkan ke admin manusia
CREATE TABLE IF NOT EXISTS chat_sessions (
    session_id         VARCHAR(32) PRIMARY KEY,
    customer_name      VARCHAR(128),
    last_category      VARCHAR(32),
    is_escalated       BOOLEAN NOT NULL DEFAULT FALSE,
    escalated_at       TIMESTAMPTZ,
    escalation_reason  TEXT,
    bot_paused_until   TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Log Eskalasi (Tahap 5 & 6: Audit & Monitoring)
CREATE TABLE IF NOT EXISTS escalation_logs (
    id               BIGSERIAL PRIMARY KEY,
    session_id       VARCHAR(32) NOT NULL,
    trigger_type     VARCHAR(32) NOT NULL CHECK (trigger_type IN ('keyword', 'ai_sentiment', 'manual')),
    trigger_message  TEXT,
    reason           TEXT,
    category         VARCHAR(32),
    admin_notified   BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_escalation_logs_session
    ON escalation_logs (session_id, created_at DESC);

-- View praktis untuk memantau sesi yang sedang aktif di-eskalasi (Tahap 6)
CREATE OR REPLACE VIEW v_active_escalations AS
SELECT
    session_id,
    customer_name,
    escalation_reason,
    escalated_at,
    bot_paused_until,
    CASE
        WHEN is_escalated AND (bot_paused_until IS NULL OR bot_paused_until > NOW())
        THEN TRUE
        ELSE FALSE
    END AS is_currently_paused
FROM chat_sessions
WHERE is_escalated = TRUE
ORDER BY escalated_at DESC;
