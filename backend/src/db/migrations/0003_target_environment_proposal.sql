-- Proposed sandbox environment and setup status produced by the environment-builder agent.
-- Never applied to pipeline_yaml or manifest_json until a human saves via PUT /targets/:id/config.
ALTER TABLE security_targets ADD COLUMN environment_proposal_json TEXT;
