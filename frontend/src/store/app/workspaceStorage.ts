import type { HumanPrincipal, Organization } from '@domain/index';
import { DEFAULT_ORGANIZATION, DEFAULT_PRINCIPAL } from '../seed';

export const STORAGE_KEY = 'antflow-workspace-v1';

export interface StoredWorkspace {
  organization: Organization;
  principal: HumanPrincipal;
}

export function loadInitialDataset(): StoredWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        organization: structuredClone(DEFAULT_ORGANIZATION),
        principal: structuredClone(DEFAULT_PRINCIPAL),
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
    return {
      organization: parsed.organization?.id
        ? parsed.organization
        : structuredClone(DEFAULT_ORGANIZATION),
      principal: parsed.principal?.id
        ? parsed.principal
        : structuredClone(DEFAULT_PRINCIPAL),
    };
  } catch {
    // Fall back to empty local workspace
  }
  return {
    organization: structuredClone(DEFAULT_ORGANIZATION),
    principal: structuredClone(DEFAULT_PRINCIPAL),
  };
}

export function persistDataset(workspace: StoredWorkspace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors in preview
  }
}
