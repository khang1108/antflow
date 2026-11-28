import type {
  DigitalWorker,
  HumanPrincipal,
  Organization,
} from '@domain/index';

export interface WorkspaceDataset {
  workers: DigitalWorker[];
}

export const DEFAULT_ORGANIZATION: Organization = {
  id: 'org-local',
  name: 'Local Workspace',
  slug: 'local-workspace',
  createdAt: '2026-01-01T00:00:00.000Z',
};

export const DEFAULT_PRINCIPAL: HumanPrincipal = {
  id: 'human-owner',
  orgId: DEFAULT_ORGANIZATION.id,
  displayName: 'Workspace Owner',
  email: 'owner@local.antflow',
  initials: 'WO',
  roles: ['org_admin', 'approver'],
  authSource: 'local_session',
};

export const EMPTY_DATASET: WorkspaceDataset = {
  workers: [],
};
