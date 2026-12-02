-- Plan 6.10 (design §13): a runtime anomaly starts a focused campaign (an audit run with
-- trigger 'runtime') instead of opening an incident; the cluster remembers which run.
ALTER TABLE anomaly_clusters ADD COLUMN audit_run_id TEXT;
