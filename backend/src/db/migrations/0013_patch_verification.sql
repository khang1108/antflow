-- Design §9: a patch is verified by the fix repo's tests plus an arbiter-judge `patch` session.
-- The verification ("trust") report names that session; the Trust Gate G1-G7 ids are retired.
ALTER TABLE trust_reports ADD COLUMN judge_session_id TEXT;
