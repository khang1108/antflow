-- Design §14.6 (plan 3.1): an audit attacks a whole system; one run per system at a time. The
-- run's target_id stays the entry member, system_id names the system it ran against.
ALTER TABLE audit_runs ADD COLUMN system_id TEXT;
CREATE INDEX IF NOT EXISTS idx_audit_runs_system ON audit_runs(org_id, system_id, status);
