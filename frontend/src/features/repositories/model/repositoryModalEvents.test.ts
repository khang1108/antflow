

import { describe, expect, it, vi } from 'vitest';

import {
  OPEN_REPO_ONBOARDING_EVENT,
  openRepoConfigModal,
  openRepoOnboardingModal,
  type OpenRepoModalDetail
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('dispatches add and edit modal custom events safely without leaking MouseEvent args', () => {
    const dispatched: Array<{ type: string; detail?: OpenRepoModalDetail }> = [];
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        dispatched.push({
          type: event.type,
          detail: (event as CustomEvent<OpenRepoModalDetail>).detail,
        });
        return true;
      },
    });

    openRepoOnboardingModal();
    openRepoConfigModal('mopay-checkout');

    expect(dispatched).toEqual([
      { type: OPEN_REPO_ONBOARDING_EVENT, detail: {} },
      { type: OPEN_REPO_ONBOARDING_EVENT, detail: { editTargetId: 'mopay-checkout' } },
    ]);
    vi.unstubAllGlobals();
  });
});
