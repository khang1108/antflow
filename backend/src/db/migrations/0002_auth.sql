-- Auth & Session schema for AntFlow Local Control Plane (SQLite)

ALTER TABLE organizations ADD COLUMN slug TEXT NOT NULL DEFAULT '';

ALTER TABLE human_principals ADD COLUMN initials TEXT NOT NULL DEFAULT '';
ALTER TABLE human_principals ADD COLUMN password_salt TEXT;
ALTER TABLE human_principals ADD COLUMN password_hash TEXT;
ALTER TABLE human_principals ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE human_principals ADD COLUMN last_login_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_human_principals_email ON human_principals(email);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  auth_source TEXT NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_org_principal ON auth_sessions(org_id, principal_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
