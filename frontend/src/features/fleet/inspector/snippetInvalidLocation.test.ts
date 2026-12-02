

import { describe, expect, it } from 'vitest';


import { deriveSnippetRequest } from '@/features/fleet/components/snippetRequest';

describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('returns null for L2 nodes with line <= 0 or missing sourceFile', () => {
    expect(
      deriveSnippetRequest({
        kind: 'l2_node',
        targetId: 'finledger-pay',
        node: {
          id: 'virtual:1',
          label: 'virtual',
          kind: 'function',
          sourceFile: '',
          line: 10,
          rank: 2,
          badges: [],
        },
      }),
    ).toBeNull();

    expect(
      deriveSnippetRequest({
        kind: 'l2_node',
        targetId: 'finledger-pay',
        node: {
          id: 'virtual:2',
          label: 'virtual',
          kind: 'function',
          sourceFile: 'src/index.ts',
          line: 0,
          rank: 2,
          badges: [],
        },
      }),
    ).toBeNull();
  });
});
