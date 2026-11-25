-- Flow B (P4 T1): Recon runs before any incident exists, so its token usage is kept on the run.
ALTER TABLE audit_runs ADD COLUMN model_id TEXT;
ALTER TABLE audit_runs ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN estimated_usd REAL;
