import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { GraphInspectorRail } from '@/features/fleet/components/GraphInspectorRail';


describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('renders L2 CPG structural metadata badges, I/O effects, and HTTP input schema pills', () => {
    const html = renderToStaticMarkup(
      createElement(GraphInspectorRail, {
        selection: {
          kind: 'l2_node',
          targetId: 'finledger-pay',
          node: {
            id: 'entry:POST:/wallets/:id/withdraw',
            label: 'POST /wallets/:id/withdraw',
            kind: 'entry_http',
            sourceFile: 'src/routes/wallet.ts',
            line: 42,
            rank: 0,
            badges: [],
            metadata: {
              txScoped: true,
              hasAwaitBetweenReadAndWrite: true,
              ioEffects: ['DB_READ', { kind: 'DB_WRITE', target: 'wallets', line: 58 }],
              inputSchemaName: 'WithdrawRequestSchema',
              inputSchemaFields: [
                { name: 'amount', type: 'number', location: 'body' },
                { name: 'id', type: 'string', source: 'params' },
              ],
            },
          },
        },
        onClose: () => undefined,
      }),
    );

    expect(html).toContain('TX SCOPED');
    expect(html).toContain('TOCTOU AWAIT');
    expect(html).toContain('DB_READ');
    expect(html).toContain('DB_WRITE:wallets:58');
    expect(html).toContain('WithdrawRequestSchema');
    expect(html).toContain('amount: number (body)');
    expect(html).toContain('id: string (params)');
  });
});
