import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GraphInspectorRail } from './GraphInspectorRail';
import { deriveSnippetRequest, parseLocation, type InspectorSelection } from './snippetRequest';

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
