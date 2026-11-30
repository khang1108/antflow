import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { OfficeWorker } from './model/types';
import { STAGE_ROOM_META, STAGE_ROOM_ORDER } from './model/tokens';
import { VirtualOfficePage } from './VirtualOfficePage';

const fixture = vi.hoisted(() => ({ workers: [] as OfficeWorker[] }));

vi.mock('./state/dataSource', () => ({
  createStudioOfficeDataSource: () => ({ getSnapshot: () => fixture.workers }),
}));
vi.mock('./state/useIncidentActivity', () => ({
  useIncidentActivity: () => ({
    activityByRole: {},
    recentEventsByRole: {},
    warRoomMessages: [],
    trackedIncidents: [],
    connectionState: 'connected',
  }),
}));
vi.mock('./components/CampusViewport3D', () => ({ CampusViewport3D: () => null }));
vi.mock('./components/OfficeRosterPanel', () => ({ OfficeRosterPanel: () => null }));
vi.mock('./components/OfficeInspectorPanel', () => ({ OfficeInspectorPanel: () => null }));
vi.mock('./components/WarRoomChatPanel', () => ({ WarRoomChatPanel: () => null }));

function makeWorker(index: number): OfficeWorker {
  return {
    workerId: `worker-${index}`,
    displayName: `Worker ${index}`,
    role: 'Blue Team Engineer',
    modelLabel: 'Test model',
    department: 'Security Operations',
    characterId: 'office-char-01',
    deskAnchorId: 'desk-a-01',
    seatAnchorId: 'seat-a-01',
    status: index % 2 === 0 ? 'working' : 'idle',
    initials: 'WK',
    activityLabel: 'Test activity',
    lastUpdatedAt: '2026-11-30T00:00:00.000Z',
    recentEvents: [],
  };
}

describe('VirtualOfficePage camera switcher', () => {
  it.each([0, 3, 8, 12])('keeps the campaign entry and all camera views without agent counts for %i workers', (count) => {
    fixture.workers = Array.from({ length: count }, (_, index) => makeWorker(index));
    const html = renderToStaticMarkup(createElement(VirtualOfficePage));
    const buttonLabels = Array.from(html.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs),
      (match) => (match[1] ?? '').replace(/<[^>]+>/g, '').trim());

    expect(html).toContain('aria-label="Office campaign activity"');
    expect(buttonLabels).toEqual([
      'Campaigns',
      'Campus',
      ...STAGE_ROOM_ORDER.map((roomId) => STAGE_ROOM_META[roomId].shortLabel),
    ]);
    const titles = Array.from(html.matchAll(/title="([^"]*)"/g),
      (match) => (match[1] ?? '').replaceAll('&amp;', '&'));
    expect(titles).toEqual(STAGE_ROOM_ORDER.map((roomId) => {
      const meta = STAGE_ROOM_META[roomId];
      return `${meta.label} — ${meta.subtitle}`;
    }));
  });
});
