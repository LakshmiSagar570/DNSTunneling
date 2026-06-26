-- ─────────────────────────────────────────────────────────────────────────────
-- DNS Sentinel — Email verification & password reset migration
-- Run:  psql -U postgres -d dns_sentinel -f db/email_migration.sql
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Add email_verified column to organisations
ALTER TABLE organisations
    ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Mark existing accounts as verified so current users aren't locked out
UPDATE organisations SET email_verified = TRUE WHERE email_verified = FALSE;

-- 2. Fix tier constraint to include enterprise (if not done already)
ALTER TABLE organisations DROP CONSTRAINT IF EXISTS organisations_tier_check;
ALTER TABLE organisations ADD CONSTRAINT organisations_tier_check
    CHECK (tier IN ('free', 'pro', 'enterprise'));

-- 3. Fix alerts severity constraint (if not done already)
ALTER TABLE alerts DROP CONSTRAINT IF EXISTS alerts_severity_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_severity_check
    CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'));

-- 4. email_verification_tokens table
CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id     UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    token_hash TEXT        NOT NULL UNIQUE,   -- SHA-256 of raw token
    used       BOOLEAN     NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_tokens_hash
    ON email_verification_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_email_tokens_org
    ON email_verification_tokens(org_id);

-- 5. password_reset_tokens table
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id     UUID        NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    token_hash TEXT        NOT NULL UNIQUE,   -- SHA-256 of raw token
    used       BOOLEAN     NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,          -- 5 minutes from creation
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reset_tokens_hash
    ON password_reset_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_reset_tokens_org
    ON password_reset_tokens(org_id);