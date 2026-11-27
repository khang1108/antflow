ALTER TABLE security_targets ADD COLUMN pipeline_yaml TEXT;
ALTER TABLE security_targets ADD COLUMN encrypted_env_text TEXT;
ALTER TABLE security_targets ADD COLUMN env_keys_json TEXT NOT NULL DEFAULT '[]';
