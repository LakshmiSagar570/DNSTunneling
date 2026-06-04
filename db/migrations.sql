-- ─────────────────────────────────────────────────────────────────────────────
-- DNS Sentinel — PostgreSQL Schema
-- Run once on your Supabase / local Postgres instance:
--   psql -U postgres -d dns_sentinel -f db/migrations.sql
-- ─────────────────────────────────────────────────────────────────────────────

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pg_trgm";    -- fast LIKE queries on domains

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. organisations
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS organisations (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT        NOT NULL,
    email         TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,           -- bcrypt hash, never plaintext
    tier          TEXT        NOT NULL DEFAULT 'free'
                              CHECK (tier IN ('free','pro')),
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. api_keys
--    • key_hash   — SHA-256 of the raw key (what we store)
--    • key_prefix — first 8 chars of raw key (shown in UI for identification)
--    Raw key is shown ONCE at creation, never stored.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS api_keys (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id        UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    key_hash      TEXT        NOT NULL UNIQUE,    -- SHA-256(raw_key)
    key_prefix    TEXT        NOT NULL,           -- first 8 chars for display
    name          TEXT        NOT NULL DEFAULT 'default',
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    last_used_at  TIMESTAMPTZ,
    request_count BIGINT      NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_hash   ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_org_id ON api_keys(org_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. dns_events
--    One row per DNS query received via /api/ingest.
--    org_id is derived server-side from the API key — never trusted from client.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS dns_events (
    id            BIGSERIAL   PRIMARY KEY,
    org_id        UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    src_ip        INET        NOT NULL,
    domain        TEXT        NOT NULL,
    query_type    TEXT        NOT NULL DEFAULT 'A',
    score         FLOAT       NOT NULL,
    label         SMALLINT    NOT NULL CHECK (label IN (0,1,2)),
    verdict       TEXT        NOT NULL CHECK (verdict IN ('BENIGN','TUNNEL','DoH')),
    model_used    TEXT        NOT NULL DEFAULT 'ensemble',
    shap_feat1    TEXT,
    shap_val1     FLOAT,
    shap_feat2    TEXT,
    shap_val2     FLOAT,
    shap_feat3    TEXT,
    shap_val3     FLOAT,
    agent_version TEXT,
    received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dns_events_org_id      ON dns_events(org_id);
CREATE INDEX IF NOT EXISTS idx_dns_events_received_at ON dns_events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_dns_events_label       ON dns_events(org_id, label);
CREATE INDEX IF NOT EXISTS idx_dns_events_src_ip      ON dns_events(org_id, src_ip);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. alerts
--    High-confidence tunnel detections that need human review.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS alerts (
    id            BIGSERIAL   PRIMARY KEY,
    org_id        UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    event_id      BIGINT      REFERENCES dns_events(id) ON DELETE SET NULL,
    src_ip        INET        NOT NULL,
    domain        TEXT        NOT NULL,
    score         FLOAT       NOT NULL,
    severity      TEXT        NOT NULL CHECK (severity IN ('MEDIUM','HIGH','CRITICAL')),
    status        TEXT        NOT NULL DEFAULT 'OPEN'
                              CHECK (status IN ('OPEN','ACKNOWLEDGED','FALSE_POSITIVE')),
    ack_notes     TEXT,
    acked_at      TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alerts_org_id    ON alerts(org_id, status);
CREATE INDEX IF NOT EXISTS idx_alerts_created   ON alerts(org_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. ip_states
--    Mirrors ThreatScorer state machine — persisted per org+IP.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ip_states (
    org_id        UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    src_ip        INET        NOT NULL,
    state         TEXT        NOT NULL DEFAULT 'CLEAN'
                              CHECK (state IN ('CLEAN','SUSPICIOUS','CONFIRMED','BLOCKED')),
    score_sum     FLOAT       NOT NULL DEFAULT 0.0,
    query_count   INT         NOT NULL DEFAULT 0,
    streak        INT         NOT NULL DEFAULT 0,
    last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    blocked_at    TIMESTAMPTZ,
    PRIMARY KEY (org_id, src_ip)
);

CREATE INDEX IF NOT EXISTS idx_ip_states_org ON ip_states(org_id, state);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. audit_log
--    Immutable log of auth events — logins, key generation, blocks.
--    Pentesters will try to erase their tracks — this table is append-only.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
    id            BIGSERIAL   PRIMARY KEY,
    org_id        UUID        REFERENCES organisations(id) ON DELETE SET NULL,
    event_type    TEXT        NOT NULL,  -- LOGIN, KEY_CREATED, KEY_REVOKED, IP_BLOCKED etc.
    actor_ip      INET,
    detail        JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_log(org_id, created_at DESC);

-- Prevent deletes and updates on audit_log (append-only enforcement)
CREATE OR REPLACE RULE audit_log_no_delete AS
    ON DELETE TO audit_log DO INSTEAD NOTHING;

CREATE OR REPLACE RULE audit_log_no_update AS
    ON UPDATE TO audit_log DO INSTEAD NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. updated_at auto-trigger for organisations
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_organisations_updated_at ON organisations;
CREATE TRIGGER trg_organisations_updated_at
    BEFORE UPDATE ON organisations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
