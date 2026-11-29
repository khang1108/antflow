/**
 * Execution-time bounds for an agent node (tool steps per run, wall-clock timeout), shared by
 * Recon and the incident pipeline. The former canvas DAG compiler that also lived here was removed.
 */
export const DAG_LIMITS = {
  MAX_TOOL_STEPS_PER_AGENT_NODE: 12,
  NODE_TIMEOUT_SECONDS: 180,
} as const;
