#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# TAHAP 2 & T5: INISIALISASI DATABASE cs_support + USER LEAST-PRIVILEGE
# Membuat database terpisah cs_support dan role khusus dashboard (cs_office_user)
# yang HANYA memiliki akses ke tabel cs_support (TIDAK bisa mengakses database n8n).
# ============================================================================

OFFICE_DB_USER="${OFFICE_DB_USER:-cs_office_user}"
OFFICE_DB_PASSWORD="${OFFICE_DB_PASSWORD:-}"

if [ -z "$OFFICE_DB_PASSWORD" ]; then
  echo "ERROR: OFFICE_DB_PASSWORD wajib diisi pada environment!" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  SELECT 'CREATE DATABASE cs_support'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cs_support')\gexec
EOSQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "cs_support" -v office_user="$OFFICE_DB_USER" -v office_pass="$OFFICE_DB_PASSWORD" <<-EOSQL
  -- 1. Tabel Riwayat Chat (Tahap 2.2)
  CREATE TABLE IF NOT EXISTS chat_history (
      id          BIGSERIAL PRIMARY KEY,
      session_id  VARCHAR(32) NOT NULL,
      sender      VARCHAR(16) NOT NULL CHECK (sender IN ('user', 'assistant', 'admin', 'system')),
      message     TEXT NOT NULL,
      media_url   TEXT,
      media_type  VARCHAR(64),
      sentiment   VARCHAR(32),
      category    VARCHAR(32),
      timestamp   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_chat_history_session_ts
      ON chat_history (session_id, timestamp DESC);

  CREATE INDEX IF NOT EXISTS idx_chat_history_category
      ON chat_history (category);

  -- 2. Tabel Status Sesi & Eskalasi (Tahap 5.2: Human-in-the-Loop)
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
      id                      BIGSERIAL PRIMARY KEY,
      session_id              VARCHAR(32) NOT NULL,
      trigger_type            VARCHAR(32) NOT NULL CHECK (trigger_type IN ('keyword', 'ai_sentiment', 'manual')),
      trigger_message         TEXT,
      reason                  TEXT,
      category                VARCHAR(32),
      admin_notified          BOOLEAN NOT NULL DEFAULT FALSE,
      ticket_approval_status  VARCHAR(24) NOT NULL DEFAULT 'pending',
      ticket_id               BIGINT,
      resolved_at             TIMESTAMPTZ,
      created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_escalation_logs_session
      ON escalation_logs (session_id, created_at DESC);

  -- 4. Tabel Tiket Support & Timeline Progres (Monitoring Pelapor)
  CREATE TABLE IF NOT EXISTS support_tickets (
      id              BIGSERIAL PRIMARY KEY,
      ticket_code     VARCHAR(32) UNIQUE NOT NULL,
      tracking_token  VARCHAR(64) UNIQUE NOT NULL,
      escalation_id   BIGINT REFERENCES escalation_logs(id) ON DELETE SET NULL,
      session_id      VARCHAR(32) NOT NULL,
      customer_name   VARCHAR(128) NOT NULL DEFAULT 'Pelanggan',
      category        VARCHAR(32) NOT NULL DEFAULT 'bug',
      priority        VARCHAR(16) NOT NULL DEFAULT 'normal'
                      CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
      status          VARCHAR(24) NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
      subject         VARCHAR(200) NOT NULL,
      summary         TEXT NOT NULL,
      assigned_to     VARCHAR(64) DEFAULT '',
      created_by      VARCHAR(32) NOT NULL DEFAULT 'admin_wa',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at     TIMESTAMPTZ
  );

  CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_escalation_id
      ON support_tickets (escalation_id)
      WHERE escalation_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_support_tickets_session
      ON support_tickets (session_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_support_tickets_status
      ON support_tickets (status, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_support_tickets_token
      ON support_tickets (tracking_token);
  CREATE INDEX IF NOT EXISTS idx_support_tickets_code
      ON support_tickets (ticket_code);

  CREATE TABLE IF NOT EXISTS ticket_updates (
      id          BIGSERIAL PRIMARY KEY,
      ticket_id   BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      status      VARCHAR(24) NOT NULL,
      note        TEXT NOT NULL,
      actor       VARCHAR(64) NOT NULL DEFAULT 'Tim Support',
      updated_by  VARCHAR(64),
      is_public   BOOLEAN NOT NULL DEFAULT TRUE,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_ticket_updates_ticket
      ON ticket_updates (ticket_id, created_at ASC);

  CREATE OR REPLACE VIEW v_active_escalations AS
  SELECT
      session_id,
      customer_name,
      last_category,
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

  -- T5 & A.1: Role terpisah khusus Virtual Office Dashboard (least-privilege, hanya cs_support)
  SELECT format('CREATE ROLE %I LOGIN', :'office_user')
  WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = :'office_user')\gexec
  ALTER ROLE :"office_user" WITH LOGIN PASSWORD :'office_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;

  REVOKE ALL ON DATABASE cs_support FROM PUBLIC;
  GRANT CONNECT ON DATABASE cs_support TO :"office_user";
  GRANT USAGE ON SCHEMA public TO :"office_user";
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE chat_history, chat_sessions, escalation_logs, support_tickets, ticket_updates TO :"office_user";
  GRANT SELECT ON TABLE v_active_escalations TO :"office_user";
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"office_user";
EOSQL

# Pastikan role dashboard TIDAK punya akses sama sekali ke database internal n8n
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v n8n_db="$POSTGRES_DB" -v office_user="$OFFICE_DB_USER" <<-EOSQL
  REVOKE ALL ON DATABASE :"n8n_db" FROM PUBLIC;
  REVOKE ALL ON DATABASE :"n8n_db" FROM :"office_user";
EOSQL
