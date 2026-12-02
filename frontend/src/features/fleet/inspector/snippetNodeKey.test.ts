

import { describe, expect, it } from 'vitest';


import { deriveSnippetRequest, type InspectorSelection } from '@/features/fleet/components/snippetRequest';

describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('derives stable key, targetId, relativePath, and line for L2 node selections', () => {
    const makeSelection = (): InspectorSelection => ({
      kind: 'l2_node',
      targetId: 'finledger-pay',
      node: {
        id: 'entry:POST:/transfer',
        label: 'POST /transfer',
        kind: 'entry_http',
        sourceFile: 'src/routes/transfer.ts',
        line: 24,
        rank: 0,
        badges: ['BLAST RADIUS'],
      },
    });

    const first = deriveSnippetRequest(makeSelection());
    const second = deriveSnippetRequest(makeSelection());
    expect(first).toEqual({
      key: 'finledger-pay:src/routes/transfer.ts:24',
      targetId: 'finledger-pay',
      relativePath: 'src/routes/transfer.ts',
      line: 24,
    });
    expect(second).toEqual(first);
    expect(first?.key).toBe(second?.key);
  });
});
