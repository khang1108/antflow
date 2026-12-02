
export type SkillVersionStatus = 'proposed' | 'approved' | 'rejected' | 'superseded';

export interface SkillVersionDto {
  id: string;
  skillId: string;
  version: number;
  team: 'red' | 'blue';
  body: string;
  rationale: string;
  proposedByAgent: string;
  triggerKind: string;
  triggerRef: string;
  targetId: string;
  status: SkillVersionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  regression: SkillRegressionDto | null;
}

export interface SkillRegressionMetricsDto {
  recall: number | null;
  precision: number | null;
  hits: string[];
  notes: string[];
}

/** Design §10.2: served version vs. proposal on every answer-key target; approval needs `passed`. */
export interface SkillRegressionDto {
  status: 'running' | 'passed' | 'failed' | 'error';
  report: {
    team: 'red' | 'blue';
    passed: boolean;
    reason: string;
    targets: Array<{ targetId: string; baseline: SkillRegressionMetricsDto; candidate: SkillRegressionMetricsDto; passed: boolean }>;
    inputTokens: number;
    outputTokens: number;
    estimatedUsd: number | null;
  } | null;
  error: string | null;
  completedAt: string | null;
}
