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
  };
  createdAt: string;
  updatedAt: string;
}
