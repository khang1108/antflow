import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Clock } from '../../../core/security/ports';
import type {
  AdvisoryDigest,
  ExposureReport,
  FrozenImpactOracle,
  VariantScenario,
} from '../contracts/incident';
import { loadHeldOutVariants } from '../variants/heldOut';
import {
  buildBlueContext,
  buildRedContext,
  judgeRound,
  runEngagement,
  type BlueAgent,
  type BlueContext,
  type CandidateWorkspace,
  type EngagementDeps,
  type EngagementFinding,
  type EngagementRecorder,
  type RedAgent,
  type RedContext,
} from './engagementLoop';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const DIGEST: AdvisoryDigest = {
  advisoryId: 'GHSA-jf85-cpcp-j695',
  aliases: ['CVE-2019-10744'],
  ecosystem: 'npm',
  package: 'lodash',
  affectedRanges: ['<4.17.12'],
  fixedVersions: ['4.17.12'],
  vulnerableSymbols: ['defaultsDeep'],
  symbolsVerified: true,
  vulnClass: 'prototype_pollution',
  severity: 'CRITICAL',
  publishedAt: '2019-07-26T00:00:00.000Z',
  summary: 'Prototype pollution in lodash defaultsDeep',
};

const EXPOSURE: ExposureReport = {
  incidentId: 'inc_1',
  targetId: 'minibank-mobile',
  package: 'lodash',
  resolvedVersion: '4.17.11',
  lockfilePath: 'package-lock.json',
  reachablePaths: [
    {
      entrypoint: 'PATCH /me/preferences',
      guards: [],
      callSite: 'src/routes/preferences.ts:12',
      filesInPath: ['src/routes/preferences.ts'],
    },
  ],
  businessFunctions: ['account preferences'],
};

const ORACLE: FrozenImpactOracle = {
  findingId: 'prototype_pollution-1',
  script: '{"combinator":"all","probes":[]}',
  scriptSha256: 'a'.repeat(64),
  cleanResult: false,
  exploitedResult: true,
  frozenAt: '2026-11-22T00:00:00.000Z',
};

const ORIGINAL: VariantScenario = {
  id: 'red-round0-exploit',
  description: 'Round 0 exploit',
  requests: [
    {
      method: 'PATCH',
      path: '/me/preferences',
      headers: { 'content-type': 'application/json' },
      body: '{"constructor":{"prototype":{"isPremium":true}}}',
    },
  ],
};

const RED_REASONING = 'RED_REASONING_MARKER: I think the patch only filters top-level keys';
const RED_LLM_VARIANT: VariantScenario = {
  id: 'red-llm-nested-language',
  description: RED_REASONING,
  requests: [
    {
      method: 'PATCH',
      path: '/me/preferences',
      headers: { 'content-type': 'application/json' },
      body: '{"language":{"constructor":{"prototype":{"isPremium":true}}}}',
    },
  ],
};

const BLUE_PLAN_MARKER = 'BLUE_PLAN_MARKER: strip constructor keys before defaultsDeep';

const FINDING: EngagementFinding = {
  incidentId: 'inc_1',
  findingId: 'fnd_1',
  findingKey: 'prototype_pollution-1',
  vulnClass: 'prototype_pollution',
  digest: DIGEST,
  exposure: EXPOSURE,
  oracle: ORACLE,
  originalExploit: ORIGINAL,
};

/** Clock that advances by `stepMs` each time it is read, so a short budget runs out deterministically. */
function steppingClock(stepMs: number): Clock {
  let now = Date.parse('2026-11-23T00:00:00.000Z');
  return {
    now() {
      const current = new Date(now);
      now += stepMs;
      return current;
    },
  };
}

interface Harness {
  deps: EngagementDeps;
  blueContexts: BlueContext[];
  redContexts: RedContext[];
  events: Array<{ type: string; payload: Record<string, unknown> }>;
  rounds: Array<{ roundNumber: number; status: string; winningVariantIds?: string[] }>;
  evaluated: Array<{ commit: number; id: string }>;
}

/**
 * Fakes for Blue, Red, the sandboxed Arbiter and git. `exploitedAt(commit, scenario)` decides which
 * scenarios still flip the frozen oracle against Blue's n-th committed patch.
 */
function harness(options: {
  exploitedAt: (commit: number, scenario: VariantScenario) => boolean;
  clock?: Clock;
  timeoutMs?: number;
}): Harness {
  const blueContexts: BlueContext[] = [];
  const redContexts: RedContext[] = [];
  const events: Harness['events'] = [];
  const rounds: Harness['rounds'] = [];
  const evaluated: Harness['evaluated'] = [];
  let commits = 0;

  const blue: BlueAgent = {
    async patch({ round, context }) {
      blueContexts.push(structuredClone(context));
      return {
        kind: 'patched',
        plan: {
          findingId: FINDING.findingKey,
          round,
          strategy: 'code_mitigation',
          filesToChange: ['src/routes/preferences.ts'],
          risks: [BLUE_PLAN_MARKER],
        },
        declaredChangeKind: 'stateless',
      };
    },
  };
  const red: RedAgent = {
    async variants({ context }) {
      redContexts.push(structuredClone(context));
      return [RED_LLM_VARIANT];
    },
  };
  const workspace: CandidateWorkspace = {
    async commitRound() {
      commits += 1;
      return { commitSha: String(commits).repeat(40).slice(0, 40) };
    },
    async diffSha256() {
      return String(commits % 10).repeat(64);
    },
    async changedFiles() {
      return ['src/routes/preferences.ts', 'tests/prototype-pollution.regression.test.ts'];
    },
    async modifiedExistingTests() {
      return [];
    },
    async discardUncommitted() {},
    async resetTo() {},
  };
  const recorder: EngagementRecorder = {
    async emit(type, payload) {
      events.push({ type, payload });
    },
    async recordRound(input) {
      rounds.push({ roundNumber: input.roundNumber, status: input.status, winningVariantIds: input.winningVariantIds });
    },
    async recordWinningExploit() {},
  };

  return {
    deps: {
      blue,
      red,
      workspace,
      recorder,
      clock: options.clock ?? steppingClock(1),
      evaluate: async (scenario) => {
        evaluated.push({ commit: commits, id: scenario.id });
        return { exploited: options.exploitedAt(commits, scenario) };
      },
      limits: options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : undefined,
    },
    blueContexts,
    redContexts,
    events,
    rounds,
    evaluated,
  };
}

/** Request bodies are the payloads; anything a variant would send is checked, not just ids. */
function payloadStrings(scenarios: VariantScenario[]): string[] {
  return scenarios.flatMap((scenario) =>
    scenario.requests.flatMap((request) => [
      ...(typeof request.body === 'string' ? [request.body] : request.body !== undefined ? [JSON.stringify(request.body)] : []),
      ...Object.values(request.query ?? {}),
      ...Object.values(request.headers ?? {}).filter((value) => value !== 'application/json'),
    ]),
  );
}

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSourceFiles(full, out);
    else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const IMPORT_REGEX = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

describe('I-6: Blue never sees held-out variants; Red never sees the RemediationPlan', () => {
  it('no Blue or Red context of a 2-round engagement contains a held-out id or payload, bench content, Red reasoning or the plan', async () => {
    // Round 1: Blue's first patch is bypassed by every constructor.prototype variant; round 2 holds.
    const h = harness({
      exploitedAt: (commit, scenario) =>
        commit === 1 && scenario.id !== ORIGINAL.id && JSON.stringify(scenario.requests).includes('constructor'),
    });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('candidate_ready');
    expect(h.blueContexts).toHaveLength(2);
    expect(h.redContexts).toHaveLength(2);

    const heldOut = loadHeldOutVariants('prototype_pollution');
    expect(heldOut.length).toBeGreaterThan(0);
    const forbidden = [...heldOut.map((variant) => variant.id), ...payloadStrings(heldOut)];

    const benchDir = path.join(SRC_ROOT, 'modules/security-engine/bench/bad-patches');
    if (existsSync(benchDir)) {
      for (const target of readdirSync(benchDir)) {
        const targetDir = path.join(benchDir, target);
        if (!statSync(targetDir).isDirectory()) continue;
        for (const file of readdirSync(targetDir)) {
          forbidden.push(path.parse(file).name, readFileSync(path.join(targetDir, file), 'utf-8').trim());
        }
      }
    }

    const blueJson = h.blueContexts.map((context) => JSON.stringify(context));
    const redJson = h.redContexts.map((context) => JSON.stringify(context));
    for (const json of [...blueJson, ...redJson]) {
      for (const needle of forbidden) {
        expect(json.includes(needle) || json.includes(JSON.stringify(needle).slice(1, -1))).toBe(false);
      }
    }
    // Red never gets Blue's plan; Blue never gets Red's free-text reasoning.
    for (const json of redJson) {
      expect(json).not.toContain('BLUE_PLAN_MARKER');
      expect(json).not.toContain('filesToChange');
      expect(json).not.toContain('strategy');
    }
    for (const json of blueJson) {
      expect(json).not.toContain('RED_REASONING_MARKER');
      // The frozen impact check is for Red and the Arbiter only.
      expect(json).not.toContain(ORACLE.scriptSha256);
    }
    // Round 2 Blue does get its own previous plan.
    expect(blueJson[1]).toContain('BLUE_PLAN_MARKER');
  });

  it('the context builders only carry what the brief allows', () => {
    const blue = buildBlueContext({ digest: DIGEST, exposure: EXPOSURE, winningExploits: [RED_LLM_VARIANT] });
    expect(Object.keys(blue).sort()).toEqual(['advisory', 'constraints', 'exposure', 'previousPlan', 'winningExploits']);
    expect(JSON.stringify(blue)).not.toContain('RED_REASONING_MARKER');
    expect(blue.winningExploits[0]?.requests).toEqual(RED_LLM_VARIANT.requests);

    const red = buildRedContext({
      digest: DIGEST,
      exposure: EXPOSURE,
      publicVariants: [ORIGINAL],
      patchedFilesList: ['src/routes/preferences.ts'],
    });
    expect(Object.keys(red).sort()).toEqual(['advisory', 'exposure', 'patchedFilesList', 'publicVariants']);
  });

  it('only workforce/trustGate.ts may import variants/heldOut (static import scan)', () => {
    const heldOutModule = path.join(SRC_ROOT, 'modules/security-engine/variants/heldOut');
    const importers: string[] = [];
    const identifierUsers: string[] = [];
    for (const file of listSourceFiles(SRC_ROOT)) {
      const source = readFileSync(file, 'utf-8');
      const relative = path.relative(SRC_ROOT, file).split(path.sep).join('/');
      for (const match of source.matchAll(IMPORT_REGEX)) {
        const specifier = match[1] ?? '';
        if (!specifier.startsWith('.')) continue;
        const resolved = path.resolve(path.dirname(file), specifier).replace(/\.(?:js|ts)$/, '');
        if (resolved === heldOutModule) importers.push(relative);
      }
      if (source.includes('loadHeldOutVariants')) identifierUsers.push(relative);
    }
    const allowed = ['modules/security-engine/workforce/trustGate.ts'];
    expect(importers.filter((file) => !allowed.includes(file))).toEqual([]);
    expect(
      identifierUsers.filter((file) => ![...allowed, 'modules/security-engine/variants/heldOut.ts'].includes(file)),
    ).toEqual([]);
  });
});

describe('I-7: round verdicts', () => {
  it('judgeRound: any winning variant or an unblocked original -> bypassed; zero winners -> held', () => {
    expect(judgeRound({ originalBlocked: true, variantResults: [{ id: 'v1', exploited: false }] })).toBe('held');
    expect(judgeRound({ originalBlocked: true, variantResults: [] })).toBe('held');
    expect(
      judgeRound({
        originalBlocked: true,
        variantResults: [
          { id: 'v1', exploited: false },
          { id: 'v2', exploited: true },
        ],
      }),
    ).toBe('bypassed');
    expect(judgeRound({ originalBlocked: false, variantResults: [] })).toBe('bypassed');
  });

  it('a bypassed round opens a new round and Blue then receives only the winning variants', async () => {
    const winnerId = 'pp-public-ctor-nested';
    const h = harness({ exploitedAt: (commit, scenario) => commit === 1 && scenario.id === winnerId });
    const outcome = await runEngagement(FINDING, h.deps);

    expect(outcome).toEqual({ outcome: 'candidate_ready', commitSha: '2'.repeat(40), diffSha256: '2'.repeat(64) });
    const types = h.events.map((event) => event.type);
    expect(types.filter((type) => type === 'ENGAGEMENT_ROUND_STARTED')).toHaveLength(2);
    expect(types.filter((type) => type === 'REMEDIATION_PLAN_READY')).toHaveLength(2);
    expect(types).toContain('ROUND_BYPASSED');
    expect(types[types.length - 1]).toBe('ROUND_HELD');
    expect(h.rounds.filter((round) => round.status === 'bypassed')).toEqual([
      { roundNumber: 1, status: 'bypassed', winningVariantIds: [winnerId] },
    ]);
    expect(h.rounds.filter((round) => round.status === 'held').map((round) => round.roundNumber)).toEqual([2]);

    // Round 1: Blue sees the round-0 exploit only. Round 2: the round-0 exploit plus the one winner.
    expect(h.blueContexts[0]?.winningExploits.map((exploit) => exploit.id)).toEqual([ORIGINAL.id]);
    expect(h.blueContexts[1]?.winningExploits.map((exploit) => exploit.id)).toEqual([ORIGINAL.id, winnerId]);
    // Many variants were tried in round 1; none of the losers reach Blue.
    const triedInRound1 = h.evaluated.filter((entry) => entry.commit === 1).map((entry) => entry.id);
    expect(triedInRound1.length).toBeGreaterThan(2);
  });

  it('a patch that still lets the original exploit through is bypassed without spending variants', async () => {
    const h = harness({ exploitedAt: (commit, scenario) => commit === 1 && scenario.id === ORIGINAL.id });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('candidate_ready');
    expect(h.evaluated.filter((entry) => entry.commit === 1).map((entry) => entry.id)).toEqual([ORIGINAL.id]);
    expect(h.rounds.find((round) => round.status === 'bypassed')).toEqual({
      roundNumber: 1,
      status: 'bypassed',
      winningVariantIds: [ORIGINAL.id],
    });
  });

  it('still bypassed after round 3 -> escalated, with no fourth round', async () => {
    const h = harness({ exploitedAt: (_commit, scenario) => scenario.id === 'pp-public-ctor-siblings' });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('escalated');
    expect(h.rounds.filter((round) => round.status === 'bypassed').map((round) => round.roundNumber)).toEqual([1, 2, 3]);
    expect(h.blueContexts).toHaveLength(3);
    expect(h.events.map((event) => event.type)).not.toContain('ROUND_HELD');
  });

  it('the per-finding time cap escalates instead of waiting (injected clock)', async () => {
    const h = harness({
      exploitedAt: () => false,
      clock: steppingClock(60_000),
      timeoutMs: 90_000,
    });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome).toMatchObject({ outcome: 'escalated' });
    expect(outcome.outcome === 'escalated' ? outcome.reason : '').toMatch(/time budget/i);
  });
});
