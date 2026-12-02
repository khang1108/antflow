

import { describe, expect, it } from 'vitest';


import { deriveSnippetRequest, type InspectorSelection } from '@/features/fleet/components/snippetRequest';

describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('returns null when selection is null or an L1 fleet service', () => {
    expect(deriveSnippetRequest(null)).toBeNull();
    const fleetSelection: InspectorSelection = {
      kind: 'fleet_service',
      service: {
        targetId: 'finledger-pay',
        files: 12,
        entrypoints: 4,
        sinks: 3,
        externalCalls: 2,
      },
      relatedLinks: [],
    };
    expect(deriveSnippetRequest(fleetSelection)).toBeNull();
  });
});
