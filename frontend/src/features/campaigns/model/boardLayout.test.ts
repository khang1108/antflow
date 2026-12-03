import { describe, expect, it } from 'vitest';
import type { BlackboardEntryDto } from '@/shared/api/campaignsApi';
import { buildBoardLayout } from './boardLayout';

const entry = (id: string, authorAgent: string, kind: BlackboardEntryDto['kind'], createdAt: string, relatedPlaybookId: string | null = null): BlackboardEntryDto => ({
  id, authorAgent, kind, body: id, relatedPlaybookId, createdAt,
});

describe('buildBoardLayout', () => {
  const entries = [
    entry('e_orch', 'orchestrator', 'escalation', '2026-12-02T10:03:00.000Z'),
    entry('e_h1', 'idor-hunter', 'hypothesis', '2026-12-02T10:00:10.000Z', 'api1-bola'),
    entry('e_note', 'idor-hunter', 'note', '2026-12-02T10:00:11.000Z'),
    entry('e_hint', 'human:usr_1', 'human_hint', '2026-12-02T10:01:00.000Z'),
    entry('e_lead', 'red-lead', 'hint', '2026-12-02T10:01:30.000Z', 'api1-bola'),
    entry('e_h2', 'idor-hunter', 'probe_result', '2026-12-02T10:01:30.000Z', 'api1-bola'),
  ];

  it('orders lanes engineer, red-lead, agents, orchestrator, and leaves run-digest notes off the board', () => {
    const layout = buildBoardLayout(entries);
    expect(layout.lanes.map((lane) => lane.id)).toEqual(['engineer', 'red-lead', 'idor-hunter', 'orchestrator']);
    expect(layout.dots.map((dot) => dot.entry.id)).toEqual(['e_h1', 'e_hint', 'e_h2', 'e_lead', 'e_orch']);
    // Two entries in the same second still get their own columns.
    expect(new Set(layout.dots.map((dot) => dot.column)).size).toBe(layout.dots.length);
  });

  it('links entries on one playbook across lanes and an engineer hint to red-lead', () => {
    const { links } = buildBoardLayout(entries);
    expect(links).toEqual([
      { kind: 'hint', from: { lane: 0, column: 1 }, to: { lane: 1, column: 1 } },
      { kind: 'playbook', from: { lane: 2, column: 2 }, to: { lane: 1, column: 3 } },
    ]);
  });

  it('labels a tick only where the minute changes', () => {
    expect(buildBoardLayout(entries).ticks.map((tick) => tick.column)).toEqual([0, 1, 4]);
  });
});
