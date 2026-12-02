import type { AppRoute } from '@/store/useAppStore';

export type TargetsUpdatedAction = 'onboarded' | 'updated' | 'deleted' | 'resynced';

export interface TargetsUpdatedDetail {
  action: TargetsUpdatedAction;
  targetId: string;
}

export interface OpenRepoModalDetail {
  editTargetId?: string;
}

export const TARGETS_UPDATED_EVENT = 'antflow:targets-updated';

export const OPEN_REPO_ONBOARDING_EVENT = 'antflow:open-repo-onboarding';

export const OFFICE_FOCUS_DEPT_STORAGE_KEY = 'antflow:office-focus-dept';

export const OFFICE_FOCUS_DEPT_EVENT = 'antflow:office-focus-dept';

export const SANDBOX_PREPARING_EVENT = 'antflow:sandbox-preparing';

export function dispatchSandboxPreparing(targetId: string, active: boolean): void {
  if(typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ targetId: string; active: boolean }>(SANDBOX_PREPARING_EVENT, {
      detail: { targetId, active },
    }),
  );
}

export interface OfficeFocusDeptDetail {
  departmentId: string;
}

export function dispatchTargetsUpdated(
  action: TargetsUpdatedAction,
  targetId: string,
): void {
  if(typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TargetsUpdatedDetail>(TARGETS_UPDATED_EVENT, {
      detail: { action, targetId },
    }),
  );
}

export function openRepoOnboardingModal(): void {
  if(typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenRepoModalDetail>(OPEN_REPO_ONBOARDING_EVENT, {
      detail: {},
    }),
  );
}

export function openRepoConfigModal(editTargetId: string): void {
  if(typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenRepoModalDetail>(OPEN_REPO_ONBOARDING_EVENT, {
      detail: { editTargetId },
    }),
  );
}

export function flyToOfficeDepartment(
  targetId: string,
  setRoute: (route: AppRoute) => void,
): void {
  const departmentId = `dept:${targetId}`;
  try {
    if(typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(OFFICE_FOCUS_DEPT_STORAGE_KEY, departmentId);
    }
  } catch {
    // Ignore storage quota / restricted environment errors
  }
  setRoute('office');
  if(typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<OfficeFocusDeptDetail>(OFFICE_FOCUS_DEPT_EVENT, {
        detail: { departmentId },
      }),
    );
  }
}
