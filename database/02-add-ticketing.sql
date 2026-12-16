-- ============================================================================
-- MIGRASI AMAN (IDEMPOTENT): MODUL TICKETING & MONITORING PELAPOR — MIA HQ
-- Jalankan pada database `cs_support` yang sudah berjalan di produksi tanpa
-- menghapus data lama maupun hak akses role `cs_office_user`.
--
-- Cara jalankan di server produksi (mia.madoo.tech):
--   docker exec -i ai-cs-postgres psql -v ON_ERROR_STOP=1 -U n8n_admin -d cs_support < database/02-add-ticketing.sql
-- ============================================================================

-- 1. Tambah kolom status persetujuan tiket pada escalation_logs
-- B.5: Hanya saat kolom pertama kali dibuat, tandai baris lama sebagai 'declined'
-- agar eskalasi lama tidak tiba-tiba muncul sebagai pending di dashboard.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'escalation_logs'
          AND column_name = 'ticket_approval_status'
    ) THEN
        ALTER TABLE escalation_logs
            ADD COLUMN ticket_approval_status VARCHAR(24) NOT NULL DEFAULT 'pending';
        UPDATE escalation_logs
            SET ticket_approval_status = 'declined';
    END IF;
END
$$;

ALTER TABLE escalation_logs
    ADD COLUMN IF NOT EXISTS ticket_id BIGINT;

-- 2. Tabel Tiket Support (dimonitor oleh pelapor & tim support)
CREATE TABLE IF NOT EXISTS support_tickets (
    id              BIGSERIAL PRIMARY KEY,
    ticket_code     VARCHAR(32) UNIQUE NOT NULL,       -- Contoh: MIA-20261216-0001
    tracking_token  VARCHAR(64) UNIQUE NOT NULL,       -- Token acak 32 hex untuk URL /t/<token>
    escalation_id   BIGINT REFERENCES escalation_logs(id) ON DELETE SET NULL,
    session_id      VARCHAR(32) NOT NULL,              -- Nomor WA pelapor (TIDAK diekspos di halaman publik)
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

-- B.2: Cegah lebih dari 1 tiket untuk eskalasi yang sama (race condition guard)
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

-- 3. Tabel Timeline Progres Tiket
-- A.2: Pisahkan `actor` (tampilan publik: 'Tim Support' / nama PIC) dari `updated_by` (audit internal username login)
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

ALTER TABLE ticket_updates
    ADD COLUMN IF NOT EXISTS updated_by VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_ticket_updates_ticket
    ON ticket_updates (ticket_id, created_at ASC);

-- 4. Berikan hak least-privilege pada role dashboard `cs_office_user` (jika role ada)
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE support_tickets, ticket_updates TO %I', 'cs_office_user')
WHERE EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'cs_office_user')\gexec

SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', 'cs_office_user')
WHERE EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'cs_office_user')\gexec
