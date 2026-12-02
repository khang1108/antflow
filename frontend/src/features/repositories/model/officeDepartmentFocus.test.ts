

import { describe, expect, it, vi } from 'vitest';

import {
  OFFICE_FOCUS_DEPT_EVENT,
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  flyToOfficeDepartment,
  type OfficeFocusDeptDetail
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('stores dept:<targetId>, switches route, and dispatches live focus event when flying to 3D department', () => {
    const storageMap = new Map<string, string>();
    const dispatched: Array<{ type: string; detail?: OfficeFocusDeptDetail }> = [];
    vi.stubGlobal('sessionStorage', {
      setItem: (k: string, v: string) => storageMap.set(k, v),
      getItem: (k: string) => storageMap.get(k) ?? null,
    });
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        dispatched.push({
          type: event.type,
          detail: (event as CustomEvent<OfficeFocusDeptDetail>).detail,
        });
        return true;
      },
    });
    const setRoute = vi.fn();

    flyToOfficeDepartment('finledger-pay', setRoute);

    expect(storageMap.get(OFFICE_FOCUS_DEPT_STORAGE_KEY)).toBe('dept:finledger-pay');
    expect(setRoute).toHaveBeenCalledWith('office');
    expect(dispatched).toEqual([
      {
        type: OFFICE_FOCUS_DEPT_EVENT,
        detail: { departmentId: 'dept:finledger-pay' },
      },
    ]);
    vi.unstubAllGlobals();
  });
});
