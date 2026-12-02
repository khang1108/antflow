

import { describe, expect, it } from 'vitest';


import { deriveSnippetRequest, parseLocation } from '@/features/fleet/components/snippetRequest';

describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('parses edge call-site locations and rejects malformed locations', () => {
    expect(parseLocation('src/services/ledger.ts:88')).toEqual({
      relativePath: 'src/services/ledger.ts',
      line: 88,
    });
    expect(parseLocation(undefined)).toBeNull();
    expect(parseLocation('no-colon')).toBeNull();
    expect(parseLocation(':12')).toBeNull();
    expect(parseLocation('src/index.ts:0')).toBeNull();
    expect(parseLocation('src/index.ts:not-a-number')).toBeNull();

    const edgeReq = deriveSnippetRequest({
      kind: 'l2_edge',
      targetId: 'finledger-pay',
      edge: {
        id: 'e1',
        source: 'fn:a',
        target: 'sink:b',
        relation: 'reaches_sink',
        confidence: 'EXTRACTED',
        location: 'src/services/ledger.ts:88',
        highlighted: true,
      },
    });
    expect(edgeReq).toEqual({
      key: 'finledger-pay:src/services/ledger.ts:88',
      targetId: 'finledger-pay',
      relativePath: 'src/services/ledger.ts',
      line: 88,
    });
  });
});
