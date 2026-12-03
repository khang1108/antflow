-- A CVE imported as a threat bulletin starts a focused campaign. Link each hunt run to the audit
-- run it started (and so to that run's campaign and incidents), and record on the campaign which
-- signal started it (e.g. 'CVE-2025-29927'), so the UI can follow input -> campaign -> incident.
ALTER TABLE threat_hunt_runs ADD COLUMN audit_run_id TEXT REFERENCES audit_runs(id) ON DELETE SET NULL;
ALTER TABLE campaigns ADD COLUMN origin_ref TEXT;
