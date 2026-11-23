-- Admins curate which models of a provider config members may pick for their workers.
ALTER TABLE llm_provider_configs ADD COLUMN allowed_models_json TEXT NOT NULL DEFAULT '[]';

UPDATE llm_provider_configs
  SET allowed_models_json = json_array(trim(default_model))
  WHERE default_model IS NOT NULL AND trim(default_model) <> '';

-- The default provider is now org-wide (it used to be per principal): keep the most recently
-- updated one per org and enforce uniqueness from here on.
UPDATE llm_provider_configs
  SET is_default = 0
  WHERE is_default = 1
    AND id NOT IN (
      SELECT id FROM (
        SELECT id,
               ROW_NUMBER() OVER (PARTITION BY org_id ORDER BY updated_at DESC, id DESC) AS rn
        FROM llm_provider_configs
        WHERE is_default = 1
      )
      WHERE rn = 1
    );

CREATE UNIQUE INDEX IF NOT EXISTS uq_llm_provider_configs_org_default
  ON llm_provider_configs(org_id) WHERE is_default = 1;
