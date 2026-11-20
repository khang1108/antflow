-- Add IAM effect and conditions_json to worker_capability_grants

ALTER TABLE worker_capability_grants ADD COLUMN effect TEXT NOT NULL DEFAULT 'allow';
ALTER TABLE worker_capability_grants ADD COLUMN conditions_json TEXT NOT NULL DEFAULT '{}';
