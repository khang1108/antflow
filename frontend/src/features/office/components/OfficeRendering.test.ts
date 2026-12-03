import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildWorkflowStagePlan } from '../state/departmentRoster';
import { CampusViewport3D } from './CampusViewport3D';
import { OfficeRosterPanel } from './OfficeRosterPanel';
import { OfficeInspectorPanel } from './OfficeInspectorPanel';
import { WarRoomChatPanel } from './WarRoomChatPanel';
import {
  renderingMessages, renderingStatuses, renderingWorker,
} from './test-support/officeRenderingFixtures';

const noop = () => undefined;
const workers = renderingStatuses.map(renderingWorker);

async function digest(elements: ReactElement[]): Promise<string> {
  const html = elements.map((element) => renderToStaticMarkup(element)).join('\n');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Markup hashes were checked directly against the original components at 79accf6.
// Fixed date labels make the pre-refactor markup baselines independent of host locale/timezone.
// The clock is pinned too: day grouping ("Today") would otherwise change with the run date.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
  vi.spyOn(Date.prototype, 'toLocaleTimeString').mockReturnValue('12:00');
  vi.spyOn(Date.prototype, 'toLocaleDateString').mockReturnValue('Dec 2, 2026');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Office rendering preserves pre-refactor DOM, classes and copy', () => {
  it('retains roster empty states, deployment badges, statuses and selected agents', async () => {
    const props = [
      { workers: [], activeDeptKind: 'all' as const },
      { workers: [], activeDeptKind: 'repo_department' as const, activeDeptName: 'Red room' },
      { workers, activeDeptKind: 'fleet_command' as const },
      { workers, activeDeptKind: 'repo_department' as const, activeDeptName: 'Red room' },
      ...workers.map((worker) => ({ workers: [worker], activeDeptKind: 'all' as const })),
    ].map((entry) => ({ ...entry, selectedWorkerId: 'run-0', onSelectWorker: noop }));
    const output = await digest(props.map((entry) => createElement(OfficeRosterPanel, entry)));
    expect(output).toBe('e6e94fc7d1f85920f9b5b445e929a30e38047f2c1d00b854bf94290daa53be00');
  });

  it('retains inspector activity, truncated history, errors and stream states', async () => {
    const props = workers.flatMap((worker) => (
      ['live', 'reconnecting', 'disconnected'] as const
    ).map((connectionState) => ({ worker, connectionState, onClose: noop, onFilterWarRoom: noop })));
    props.push({ ...props[0]!, worker: { ...workers[0]!, lastUpdatedAt: 'invalid' } });
    const output = await digest(props.map((entry) => createElement(OfficeInspectorPanel, entry)));
    expect(output).toBe('74f7e9af704185a1cb2feb3bd89b0e6802d0b0405f919a7ab70ea676c2cfdeb8');
  });

  it('retains grouped messages, quotes, sender tails, stagger and active typing', async () => {
    const props = [
      { messages: [], workers: [] },
      { messages: renderingMessages, workers: [] },
      { messages: renderingMessages, workers },
      { messages: renderingMessages, workers, roleFilter: 'Red Team' },
      { messages: renderingMessages, workers, roleFilter: 'Unknown Agent' },
      { messages: renderingMessages, workers, connectionState: 'disconnected' as const },
    ].map((entry) => ({
      trackedIncidents: [], roleFilter: null, onClearRoleFilter: noop, onOpenIncident: noop, ...entry,
    }));
    const output = await digest(props.map((entry) => createElement(WarRoomChatPanel, entry)));
    expect(output).toBe('cc5659a8ecd7a926fdf73fea7f8941cc6123ed69136551048b38d162daa71465');
  });

  it('retains roof badges, nameplates, selection, hover and camera HUD', async () => {
    const props = [[], workers].flatMap((visibleWorkers) => (
      ['all', 'red', 'blue', 'arbiter', 'intel'] as const
    ).map((activeRoomId) => ({
      workers: visibleWorkers,
      stagePlan: buildWorkflowStagePlan(visibleWorkers),
      activeRoomId,
      selectedWorkerId: 'run-0',
      hoveredWorkerId: 'run-1',
      reducedMotion: false,
      onSelectRoom: noop, onSelectWorker: noop, onHoverWorker: noop,
    })));
    const output = await digest(props.map((entry) => createElement(CampusViewport3D, entry)));
    expect(output).toBe('10a2a5a01fe168712cb2e1ca9debfe7cebb8d9542ecc817b6d8ce2a746ffc9f1');
  });
});
