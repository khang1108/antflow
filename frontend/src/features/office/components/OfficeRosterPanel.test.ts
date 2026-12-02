import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isUiMotionActive,
  markUiMotionActive,
  resetUiMotionGateForTests,
} from '@/shared/lib/uiMotionGate';
import type { OfficeWorker } from '../model/types';
import { OfficeRosterPanel } from './OfficeRosterPanel';

interface BuiltinFsLike {
  readFileSync(path: URL, encoding: 'utf8'): string;
}

function readWorkspaceCss(relativeUrl: string): string {
  const proc = (
    globalThis as unknown as {
      process?: { getBuiltinModule?: (id: string) => BuiltinFsLike | undefined };
    }
  ).process;
  const nodeFs = proc?.getBuiltinModule?.('node:fs');
  if (!nodeFs) {
    throw new Error('Expected node:fs builtin module inside Node Vitest runtime');
  }
  const readCss = (url: URL): string => nodeFs.readFileSync(url, 'utf8').replace(
    /@import\s+['"](\.[^'"]+)['"];?/g,
    (_match: string, imported: string) => readCss(new URL(imported, url)),
  );
  return readCss(new URL(relativeUrl, import.meta.url));
}

function makeSampleWorker(
  workerId: string,
  displayName: string,
  role: string,
  status: OfficeWorker['status'],
): OfficeWorker {
  return {
    workerId,
    displayName,
    role,
    modelLabel: 'claude-sonnet',
    department: 'Security Operations',
    characterId: 'office-char-01',
    deskAnchorId: 'desk-a-01',
    seatAnchorId: 'seat-a-01',
    status,
    initials: displayName.slice(0, 2).toUpperCase(),
    activityLabel: 'Monitoring endpoints',
    lastUpdatedAt: '2026-11-28T00:00:00.000Z',
    recentEvents: [],
  };
}

describe('uiMotionGate', () => {
  afterEach(() => {
    resetUiMotionGateForTests();
  });

  it('tracks an active rail motion window and resets cleanly', () => {
    expect(isUiMotionActive()).toBe(false);
    markUiMotionActive(240);
    expect(isUiMotionActive()).toBe(true);
    resetUiMotionGateForTests();
    expect(isUiMotionActive()).toBe(false);
  });
});

describe('OfficeRosterPanel unified rail & CSS hit-testing invariants', () => {
  it('renders each agent exactly once inside a single interactive rail without duplicate trees', () => {
    const workers: readonly OfficeWorker[] = [
      makeSampleWorker('w-1', 'Triage Analyst', 'anomaly-triage', 'working'),
      makeSampleWorker('w-2', 'Red Operator', 'Red Team', 'collaborating'),
      makeSampleWorker('w-3', 'Blue Engineer', 'Blue Team', 'idle'),
    ];

    const html = renderToStaticMarkup(
      createElement(OfficeRosterPanel, {
        workers,
        selectedWorkerId: 'w-2',
        onSelectWorker: () => undefined,
        activeDeptKind: 'fleet_command',
        activeDeptName: 'Security HQ',
      }),
    );

    const inspectMatches = html.match(/aria-label="Inspect /g) ?? [];
    expect(inspectMatches).toHaveLength(workers.length);

    expect(html).toContain('aria-label="Search agents in roster"');
    expect(html).toContain('aria-label="Focus roster search"');
    expect(html).toContain('aria-label="Pin roster open"');
    expect(html).toContain('aria-label="Onboard a repository service pod"');
    expect(html).toContain('af-roster-clip');
    expect(html).toContain('af-roster-sensor');
    expect(html).not.toContain('af-roster-compact');
    expect(html).not.toContain('af-roster-expanded');
  });

  it('uses z-index-separated sensors and clip-path: inset with zero ::after shield overlays in CSS', () => {
    const css = readWorkspaceCss('../../../styles/floating-islands.css');

    expect(css).not.toMatch(/\.af-(?:roster|dock)[\w-]*::after/);
    expect(css).toContain('.af-dock-clip');
    expect(css).toContain('.af-roster-clip');
    expect(css).toContain('clip-path: inset(0 168px 0 0 round 28px)');
    expect(css).toContain('clip-path: inset(0 232px 0 0 round 26px)');
    expect(css).toContain('z-index: 0');
    expect(css).toContain('z-index: 10');
  });
});
