export type WorkerLifecycle =
  | 'draft'
  | 'qualifying'
  | 'active'
  | 'suspended'
  | 'retired';

export type WorkerAccentColor = 'purple' | 'teal' | 'blue' | 'pink';

export interface DigitalWorker {
  id: string;
  orgId: string;
  name: string;
  role: string;
  department: string;
  accountableHumanId: string;
  accountableHumanName: string;
  lifecycle: WorkerLifecycle;
  activeJobDescriptionVersion: number;
  runtimeBindingRef: string;
  accentColor: WorkerAccentColor;
  avatarUrl?: string;
  initials: string;
  summary: string;
  demoMetrics: {
    successRate: number;
    assignmentCount: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface JobDescriptionVersion {
  id: string;
  orgId: string;
  workerId: string;
  version: number;
  title: string;
  mission: string;
  responsibilities: string[];
  permittedOutcomes: string[];
  capabilityRequirements: string[];
  delegatedAuthoritySummary: string;
  escalationRules: string[];
  kpiTargets: string[];
  policyRefs: string[];
  createdBy: string;
  createdAt: string;
}

export interface WorkerCapabilityGrant {
  id: string;
  orgId: string;
  workerId: string;
  resourceScope: string;
  actions: string[];
  issuedBy: string;
  policyVersion: string;
  expiresAt?: string;
  revokedAt?: string;
  createdAt: string;
}
