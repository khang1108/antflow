-- Agents, not workers (docs/plans/2026-12-02-agents-not-workers.md §3.4): model, effort ceiling and
-- kill switch per team, with an optional per-agent override. A NULL field inherits the next level
-- (agent -> team -> org default provider).
CREATE TABLE agent_settings (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('team', 'agent')),
  scope_id TEXT NOT NULL,
  provider_config_id TEXT,
  model_id TEXT,
  -- Ceiling on the effort the agent asks for, as the worker binding's pinned effort was.
  effort TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, scope_kind, scope_id),
  CHECK ((provider_config_id IS NULL) = (model_id IS NULL))
);

-- Carry each core worker's model pick and suspension over to the agents it used to own.
-- Red Team Operator / Blue Team Engineer / Arbiter / Threat Intel Analyst own whole teams;
-- the other roles map to the agents that replace them.
CREATE TEMP TABLE worker_scope_map (role_title TEXT NOT NULL, scope_kind TEXT NOT NULL, scope_id TEXT NOT NULL);
INSERT INTO worker_scope_map VALUES
  ('Red Team Operator', 'team', 'red'),
  ('Blue Team Engineer', 'team', 'blue'),
  ('Arbiter', 'team', 'arbiter'),
  ('Threat Intel Analyst', 'team', 'intel'),
  ('Recon & Threat Modeler', 'agent', 'red-lead'),
  ('Recon & Threat Modeler', 'agent', 'surface-mapper'),
  ('Recon & Threat Modeler', 'agent', 'threat-modeler'),
  ('Security Gatekeeper', 'agent', 'gatekeeper-reviewer'),
  ('Containment Officer', 'agent', 'containment-reviewer'),
  ('Triage & Hunt Analyst', 'agent', 'anomaly-triage');

INSERT INTO agent_settings (org_id, scope_kind, scope_id, provider_config_id, model_id, effort, enabled, updated_by, updated_at)
SELECT
  w.org_id,
  m.scope_kind,
  m.scope_id,
  json_extract(w.runtime_binding_ref, '$.model.providerConfigId'),
  json_extract(w.runtime_binding_ref, '$.model.modelId'),
  json_extract(w.runtime_binding_ref, '$.model.effort'),
  CASE WHEN w.lifecycle_state = 'suspended' THEN 0 ELSE 1 END,
  'migration:0017',
  w.updated_at
FROM digital_workers w
JOIN worker_scope_map m ON m.role_title = w.role_title
WHERE w.lifecycle_state IN ('active', 'suspended')
  AND json_valid(w.runtime_binding_ref)
  AND json_extract(w.runtime_binding_ref, '$.model.providerConfigId') IS NOT NULL
  AND json_extract(w.runtime_binding_ref, '$.model.modelId') IS NOT NULL
  -- One row per scope even if an org somehow has two live workers with the same role.
  AND w.id = (
    SELECT w2.id FROM digital_workers w2
    WHERE w2.org_id = w.org_id AND w2.role_title = w.role_title AND w2.lifecycle_state IN ('active', 'suspended')
    ORDER BY w2.updated_at DESC LIMIT 1
  );

-- A suspended worker without a model pick still switches its agents off.
INSERT INTO agent_settings (org_id, scope_kind, scope_id, enabled, updated_by, updated_at)
SELECT w.org_id, m.scope_kind, m.scope_id, 0, 'migration:0017', w.updated_at
FROM digital_workers w
JOIN worker_scope_map m ON m.role_title = w.role_title
WHERE w.lifecycle_state = 'suspended'
  AND NOT EXISTS (
    SELECT 1 FROM agent_settings s
    WHERE s.org_id = w.org_id AND s.scope_kind = m.scope_kind AND s.scope_id = m.scope_id
  );

DROP TABLE worker_scope_map;
