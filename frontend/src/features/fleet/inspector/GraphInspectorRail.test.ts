import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { GraphInspectorRail } from '@/features/fleet/components/GraphInspectorRail';


describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('renders redacted read-only peek placeholder for L2 node without crashing', () => {
    const html = renderToStaticMarkup(
      createElement(GraphInspectorRail, {
        selection: {
          kind: 'l2_node',
          targetId: 'finledger-pay',
          node: {
            id: 'entry:POST:/transfer',
            label: 'POST /transfer',
            kind: 'entry_http',
            sourceFile: 'src/routes/transfer.ts',
            line: 24,
            rank: 0,
            badges: [],
            inDiffBlastRadius: true,
          },
        },
        onClose: () => undefined,
      }),
    );
    expect(html).toContain('Redacted Read-Only Peek');
    expect(html).toContain('src/routes/transfer.ts:24');
    expect(html).toContain('Impacted by patch/finding');
  });
});
