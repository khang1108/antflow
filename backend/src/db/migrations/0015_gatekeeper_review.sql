-- P4 T3: the Security Gatekeeper's advisory review is stored with the Trust Report it reviewed.
-- Nullable: older reports (and reviews the model could not produce) have none.
ALTER TABLE trust_reports ADD COLUMN advisory_review_json TEXT;
