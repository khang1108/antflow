import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { GraphInspectorRail } from '@/features/fleet/components/GraphInspectorRail';


describe('GraphInspectorRail — snippetRequest derivation & stability', () => {

  it('renders L1 peer channel TRUST GAP badge and forwarded identity headers/fields', () => {
    const html = renderToStaticMarkup(
      createElement(GraphInspectorRail, {
        selection: {
          kind: 'fleet_service',
          service: {
            targetId: 'gateway-edge',
            files: 8,
            entrypoints: 3,
            sinks: 2,
            externalCalls: 1,
          },
          relatedLinks: [
            {
              producerServiceId: 'gateway-edge',
              consumerServiceId: 'finledger-pay',
              protocol: 'http',
              channelName: '/internal/ledger/credit',
              source: 'static_ast',
              confidence: 'EXTRACTED',
              trustGap: true,
              forwardedIdentityHeaders: ['x-user-id', 'x-org-role'],
              forwardedIdentityFields: ['accountOwnerId'],
            },
          ],
        },
        onClose: () => undefined,
      }),
    );

    expect(html).toContain('TRUST GAP');
    expect(html).toContain('x-user-id');
    expect(html).toContain('x-org-role');
    expect(html).toContain('accountOwnerId');
  });
});
