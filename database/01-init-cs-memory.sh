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

  -- T5: Role terpisah khusus Virtual Office Dashboard (least-privilege, hanya cs_support)
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = :'office_user') THEN
      EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'office_user', :'office_pass');
    ELSE
      EXECUTE format('ALTER ROLE %I WITH PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'office_user', :'office_pass');
    END IF;
  END
  \$\$;

  REVOKE ALL ON DATABASE cs_support FROM PUBLIC;
  GRANT CONNECT ON DATABASE cs_support TO :"office_user";
  GRANT USAGE ON SCHEMA public TO :"office_user";
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE chat_history, chat_sessions, escalation_logs TO :"office_user";
  GRANT SELECT ON TABLE v_active_escalations TO :"office_user";
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"office_user";
EOSQL

# Pastikan role dashboard TIDAK punya akses sama sekali ke database internal n8n
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v office_user="$OFFICE_DB_USER" <<-EOSQL
  REVOKE ALL ON DATABASE "$POSTGRES_DB" FROM PUBLIC;
  REVOKE ALL ON DATABASE "$POSTGRES_DB" FROM :"office_user";
EOSQL
