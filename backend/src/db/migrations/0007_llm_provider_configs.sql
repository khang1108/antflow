CREATE TABLE IF NOT EXISTS llm_provider_configs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT,
  aws_region TEXT,
  encrypted_api_key TEXT,
  api_key_hint TEXT,
  default_model TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_llm_provider_configs_owner
  ON llm_provider_configs(org_id, principal_id);
