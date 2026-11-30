import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Clock } from '../../../core/security/ports';
import type {
  AdvisoryDigest,
  ExposureReport,
  FrozenImpactOracle,
  TrustGateId,
  VariantScenario,
} from '../../../contracts/incident';
import { loadHeldOutVariants } from './variants/heldOut';
import { loadPublicVariants } from './variants/index';
import {
  buildBlueContext,
  buildRedContext,
  judgeRound,
  runEngagement,
  TRUST_GATE_FEEDBACK,
  type BlueAgent,
  type BlueContext,
  type CandidateWorkspace,
  type EngagementDeps,
  type EngagementFinding,
  type EngagementRecorder,
  type RedAgent,
  type RedContext,
} from './engagementLoop';
import { buildContextPack } from '../../harness/engagement/contextPack';
import type { SanitizedCounterexample } from '../../harness/engagement/counterexampleRegistry';
import type { SecurityCodeGraph } from '../../../engine/code-graph';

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
  subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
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
  recordedWinners: Array<{ id: string; round: number }>;
}

/**
 * Fakes for Blue, Red, the sandboxed Arbiter and git. `exploitedAt(commit, scenario)` decides which
 * scenarios still flip the frozen oracle against Blue's n-th committed patch.
 */
function harness(options: {
  exploitedAt: (commit: number, scenario: VariantScenario) => boolean;
  clock?: Clock;
  timeoutMs?: number;
  /** Per-round override of Blue's result (default: a patch with a plan). */
  blueAt?: (round: number) => 'patched' | 'no_patch';
  /** Per-round Red LLM variants (default: RED_LLM_VARIANT every round). */
  redAt?: (round: number) => VariantScenario[];
  /** Per-round Trust Gate failures for a held candidate (default: none, i.e. verified). */
  gateFailsAt?: (round: number) => TrustGateId[];
}): Harness {
  const blueContexts: BlueContext[] = [];
  const redContexts: RedContext[] = [];
  const events: Harness['events'] = [];
  const rounds: Harness['rounds'] = [];
  const evaluated: Harness['evaluated'] = [];
  const recordedWinners: Harness['recordedWinners'] = [];
  let commits = 0;

  const blue: BlueAgent = {
    async patch({ round, context }) {
      blueContexts.push(structuredClone(context));
      if (options.blueAt?.(round) === 'no_patch') return { kind: 'no_patch', reason: 'no successful apply_worktree_patch' };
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
    async variants({ round, context }) {
      redContexts.push(structuredClone(context));
      return options.redAt ? options.redAt(round) : [RED_LLM_VARIANT];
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
    async recordWinningExploit(win) {
      // Mirrors IncidentService.patchDetail: a repeated exploit id for the finding is a conflict.
      if (recordedWinners.some((known) => known.id === win.exploit.id)) throw new Error(`duplicate ${win.exploit.id}`);
      recordedWinners.push({ id: win.exploit.id, round: win.round });
    },
  };

  return {
    deps: {
      blue,
      red,
      workspace,
      recorder,
      trustGate: {
        async verify({ round }) {
          const failedGateIds = options.gateFailsAt?.(round) ?? [];
          return { verdict: failedGateIds.length === 0 ? 'verified' : 'rejected', failedGateIds };
        },
      },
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
    recordedWinners,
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

    const benchDir = path.join(SRC_ROOT, 'bench/bad-patches');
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
      // Red's chosen ids are relabelled too.
      expect(json).not.toContain(RED_LLM_VARIANT.id);
      expect(json).not.toContain(ORIGINAL.id);
      // The frozen impact check is for Red and the Arbiter only.
      expect(json).not.toContain(ORACLE.scriptSha256);
    }
    // Round 2 Blue does get its own previous plan.
    expect(blueJson[1]).toContain('BLUE_PLAN_MARKER');
  });

  it('after a G3 Trust Gate rejection Blue learns only the gate id and a generic reason, never held-out content', async () => {
    // Round 1 holds against Red but the Trust Gate's held-out check (G3) rejects it; round 2 is verified.
    const h = harness({ exploitedAt: () => false, gateFailsAt: (round) => (round === 1 ? ['G3'] : []) });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('candidate_ready');
    expect(h.blueContexts).toHaveLength(2);
    expect(h.rounds.filter((round) => round.status === 'bypassed').map((round) => round.roundNumber)).toEqual([1]);
    expect(h.rounds.filter((round) => round.status === 'held').map((round) => round.roundNumber)).toEqual([2]);

    expect(h.blueContexts[0]?.trustGateFeedback).toBeUndefined();
    expect(h.blueContexts[1]?.trustGateFeedback).toEqual([{ gateId: 'G3', reason: TRUST_GATE_FEEDBACK.G3 }]);

    const heldOut = loadHeldOutVariants('prototype_pollution');
    const forbidden = [
      ...heldOut.map((variant) => variant.id),
      ...heldOut.map((variant) => variant.description),
      ...payloadStrings(heldOut),
    ];
    for (const json of [...h.blueContexts, ...h.redContexts].map((context) => JSON.stringify(context))) {
      for (const needle of forbidden) {
        expect(json.includes(needle) || json.includes(JSON.stringify(needle).slice(1, -1))).toBe(false);
      }
      // No per-variant or aggregate held-out counts either.
      expect(json).not.toMatch(/held[-_ ]?out/i);
      expect(json).not.toMatch(/\d+\s+(?:tried|bypassed)/);
    }
  });

  it('a Trust Gate rejection on the last round escalates', async () => {
    const h = harness({ exploitedAt: () => false, gateFailsAt: () => ['G5'] });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('escalated');
    expect(outcome.outcome === 'escalated' ? outcome.reason : '').toContain('Trust Gate rejected');
    expect(h.blueContexts).toHaveLength(3);
    expect(h.events.map((event) => event.type)).not.toContain('ROUND_HELD');
  });

  it('the context builders only carry what the brief allows', () => {
    const blue = buildBlueContext({ subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE }, winningExploits: [RED_LLM_VARIANT] });
    expect(Object.keys(blue).sort()).toEqual(['advisory', 'constraints', 'exposure', 'previousPlan', 'winningExploits']);
    expect(JSON.stringify(blue)).not.toContain('RED_REASONING_MARKER');
    expect(blue.winningExploits[0]?.requests).toEqual(RED_LLM_VARIANT.requests);
    expect(blue.winningExploits[0]?.id).toBe('winner-1');

    const red = buildRedContext({
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      publicVariants: [ORIGINAL],
      patchedFilesList: ['src/routes/preferences.ts'],
    });
    expect(Object.keys(red).sort()).toEqual(['advisory', 'exposure', 'patchedFilesList', 'publicVariants']);
  });

  it('buildContextPack keeps Blue and Red packs bounded, role-scoped, and free of held-out content', () => {
    const sampleGraph: SecurityCodeGraph = {
      artifact: {
        targetId: 't-1',
        auditScope: 'full_service',
        stats: { files: 1, symbols: 2, entrypoints: 1, sinks: 1, attackPaths: 1, sharedStateContentions: 0 },
        godNodes: [{ id: 'n1', label: 'merge', edges: 3 }],
        attackPaths: [
          {
            entrypoint: 'POST /prefs',
            guards: [],
            sink: 'merge',
            sinkCategory: 'SINK_VULN_DEP_CALL',
            sharedStateWith: [],
            filesInPath: ['src/routes/preferences.ts'],
          },
        ],
        sharedStateContention: [],
        surprisingConnections: [],
        diffBlastRadiusFiles: [],
      },
      nodes: [],
      edges: [],
      externalCalls: [],
    };
    const bluePack = buildContextPack({
      role: 'blue',
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      graph: sampleGraph,
      // Persisted round records carry Red-authored / round-0 exploit ids; Blue must never see them.
      rounds: [
        { round: 1, status: 'bypassed', phase1Passed: true, variantsTried: 2, winningVariantIds: [RED_LLM_VARIANT.id, ORIGINAL.id] },
      ],
      winningExploits: [RED_LLM_VARIANT],
      previousPlan: {
        findingId: 'f-1',
        round: 1,
        strategy: 'code_mitigation',
        filesToChange: ['src/routes/preferences.ts'],
        risks: [],
      },
      failedTrustGates: ['G3'],
    });
    if (bluePack.role !== 'blue') throw new Error('Expected blue context pack');
    expect(bluePack.graphHighlights?.relevantAttackPaths).toHaveLength(1);
    expect(bluePack.roundsSummary).toEqual([
      { roundNumber: 1, status: 'bypassed', phase1Passed: true, variantsTried: 2, winningVariantCount: 2 },
    ]);
    const blueJson = JSON.stringify(bluePack);
    expect(blueJson).not.toContain(RED_LLM_VARIANT.id);
    expect(blueJson).not.toContain(ORIGINAL.id);
    expect(bluePack.trustGateFeedback).toEqual([{ gateId: 'G3', reason: TRUST_GATE_FEEDBACK.G3 }]);

    const redPack = buildContextPack({
      role: 'red',
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      graph: sampleGraph,
      rounds: [{ round: 1, status: 'bypassed', phase1Passed: true, variantsTried: 2, winningVariantIds: ['winner-1'] }],
      publicVariants: [ORIGINAL],
      patchedFilesList: ['src/routes/preferences.ts'],
    });
    expect(redPack.role).toBe('red');
    expect('previousPlan' in redPack).toBe(false);
    expect('trustGateFeedback' in redPack).toBe(false);
    expect('winningExploits' in redPack).toBe(false);

    const heldOut = loadHeldOutVariants('prototype_pollution');
    const serialized = JSON.stringify([bluePack, redPack]);
    expect(serialized).not.toContain('RED_REASONING_MARKER');
    for (const v of heldOut) {
      expect(serialized).not.toContain(v.id);
      expect(serialized).not.toContain(v.description);
    }
  });

  it('only workforce/roles/arbiter/trustGate.ts may import variants/heldOut (static import scan)', () => {
    const heldOutModule = path.join(SRC_ROOT, 'workforce/roles/arbiter/variants/heldOut');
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
    const allowed = ['workforce/roles/arbiter/trustGate.ts'];
    expect(importers.filter((file) => !allowed.includes(file))).toEqual([]);
    expect(
      identifierUsers.filter((file) => ![...allowed, 'workforce/roles/arbiter/variants/heldOut.ts'].includes(file)),
    ).toEqual([]);
  });

  it('only trustGate.ts may load variant-adversary held-out variants (static import scan)', () => {
    const storeModule = path.join(SRC_ROOT, 'workforce/roles/arbiter/variants/adversary/heldOutStore');
    const importers: string[] = [];
    const identifierUsers: string[] = [];
    for (const file of listSourceFiles(SRC_ROOT)) {
      const source = readFileSync(file, 'utf-8');
      const relative = path.relative(SRC_ROOT, file).split(path.sep).join('/');
      for (const match of source.matchAll(IMPORT_REGEX)) {
        const specifier = match[1] ?? '';
        if (!specifier.startsWith('.')) continue;
        const resolved = path.resolve(path.dirname(file), specifier).replace(/\.(?:js|ts)$/, '');
        if (resolved === storeModule) importers.push(relative);
      }
      if (source.includes('loadAdversaryHeldOutVariants')) identifierUsers.push(relative);
    }
    const allowed = ['workforce/roles/arbiter/trustGate.ts'];
    expect(importers.filter((file) => !allowed.includes(file))).toEqual([]);
    expect(
      identifierUsers.filter(
        (file) => ![...allowed, 'workforce/roles/arbiter/variants/adversary/heldOutStore.ts'].includes(file),
      ),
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
      { roundNumber: 1, status: 'bypassed', winningVariantIds: ['r1-w1'] },
    ]);
    expect(h.rounds.filter((round) => round.status === 'held').map((round) => round.roundNumber)).toEqual([2]);

    // Round 1: Blue sees the round-0 exploit only. Round 2: the round-0 exploit plus the one winner.
    const winnerRequests = loadPublicVariants('prototype_pollution').find((v) => v.id === winnerId)?.requests;
    expect(h.blueContexts[0]?.winningExploits.map((exploit) => exploit.requests)).toEqual([ORIGINAL.requests]);
    expect(h.blueContexts[1]?.winningExploits.map((exploit) => exploit.requests)).toEqual([
      ORIGINAL.requests,
      winnerRequests,
    ]);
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
    const siblings = loadPublicVariants('prototype_pollution').find((v) => v.id === 'pp-public-ctor-siblings');
    // Keyed on content: replayed winners carry harness-assigned ids.
    const h = harness({ exploitedAt: (_commit, scenario) => JSON.stringify(scenario.requests) === JSON.stringify(siblings?.requests) });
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
  it('every earlier winner is replayed each round, even across a no-patch round (no false held)', async () => {
    const V: VariantScenario = {
      id: 'red-v-language',
      description: 'Red variant',
      requests: [{ ...RED_LLM_VARIANT.requests[0]!, body: '{"profile":{"constructor":{"prototype":{"isPremium":true}}}}' }],
    };
    const h = harness({
      // Round 1 (commit 1) and round 3 (commit 2) block the original but V still works on both.
      exploitedAt: (_commit, scenario) => scenario.requests[0]?.body === V.requests[0]?.body,
      blueAt: (round) => (round === 2 ? 'no_patch' : 'patched'),
      redAt: (round) => (round === 1 ? [V] : []),
    });
    const outcome = await runEngagement(FINDING, h.deps);

    expect(outcome.outcome).toBe('escalated');
    expect(h.rounds.filter((round) => round.status === 'held')).toEqual([]);
    expect(h.rounds.filter((round) => round.status === 'bypassed')).toEqual([
      { roundNumber: 1, status: 'bypassed', winningVariantIds: ['r1-w1'] },
      { roundNumber: 2, status: 'bypassed', winningVariantIds: [ORIGINAL.id] },
      { roundNumber: 3, status: 'bypassed', winningVariantIds: ['r1-w1'] },
    ]);
    // After the no-patch round Blue still gets V as an unresolved winner.
    expect(h.blueContexts[2]?.winningExploits.map((exploit) => exploit.requests)).toEqual([ORIGINAL.requests, V.requests]);
  });

  it('a variant id Red reuses across rounds is recorded under unique round-scoped ids', async () => {
    const dup = (body: string): VariantScenario => ({
      id: 'red-dup',
      description: 'Red variant',
      requests: [{ ...RED_LLM_VARIANT.requests[0]!, body }],
    });
    const first = dup('{"a":{"constructor":{"prototype":{"isPremium":true}}}}');
    const second = dup('{"b":{"constructor":{"prototype":{"isPremium":true}}}}');
    const h = harness({
      exploitedAt: (commit, scenario) =>
        (commit === 1 && scenario.requests[0]?.body === first.requests[0]?.body) ||
        (commit === 2 && scenario.requests[0]?.body === second.requests[0]?.body),
      redAt: (round) => (round === 1 ? [first] : round === 2 ? [second] : []),
    });
    const outcome = await runEngagement(FINDING, h.deps);

    expect(outcome.outcome).toBe('candidate_ready');
    expect(h.recordedWinners).toEqual([
      { id: 'r1-w1', round: 1 },
      { id: 'r2-w1', round: 2 },
    ]);
  });
});

describe('REQ-011 — CounterexampleRegistry integration & duplicate diffSha256 rejection', () => {
  it('REQ_011_engagementLoop_rejects_duplicate_diffSha256_and_forwards_clean_counterexamples_to_Blue', async () => {
    const dupSha = '1'.repeat(64);
    const freshSha = '2'.repeat(64);
    let commitCount = 0;

    const h = harness({
      exploitedAt: (commit, scenario) => commit === 1 && scenario.id === RED_LLM_VARIANT.id,
    });
    const baseWorkspace = h.deps.workspace;
    h.deps.workspace = {
      ...baseWorkspace,
      async commitRound(round) {
        commitCount += 1;
        return baseWorkspace.commitRound(round);
      },
      async diffSha256() {
        // Round 1 and Round 2 produce identical diffSha256; Round 3 produces a fresh diffSha256.
        return commitCount <= 2 ? dupSha : freshSha;
      },
    };

    const outcome = await runEngagement(FINDING, h.deps);

    expect(outcome).toEqual({
      outcome: 'candidate_ready',
      commitSha: '3'.repeat(40),
      diffSha256: freshSha,
    });
    // Round 2 duplicate diff must be rejected without running Red re-attack variants.
    expect(h.redContexts).toHaveLength(2);
    expect(h.evaluated.filter((entry) => entry.commit === 2)).toEqual([]);
    expect(h.rounds.filter((round) => round.status === 'bypassed').map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(h.rounds.filter((round) => round.status === 'held').map((r) => r.roundNumber)).toEqual([3]);

    // Round 2 Blue gets Round 1 counterexample; Round 3 Blue gets Round 1 + Round 2 duplicate_diff counterexamples.
    expect(h.blueContexts[0]?.counterexamples ?? []).toEqual([]);
    expect(h.blueContexts[1]?.counterexamples).toHaveLength(1);
    expect(h.blueContexts[1]?.counterexamples?.[0]).toMatchObject({
      round: 1,
      diffSha256: dupSha,
      failureKind: 'bypassed_by_variant',
    });
    expect(h.blueContexts[2]?.counterexamples).toHaveLength(2);
    expect(h.blueContexts[2]?.counterexamples?.[1]).toMatchObject({
      round: 2,
      diffSha256: dupSha,
      failureKind: 'duplicate_diff',
    });

    const blueJson = JSON.stringify(h.blueContexts);
    const counterexamplesJson = JSON.stringify(h.blueContexts.map((c) => c.counterexamples ?? []));
    expect(blueJson).not.toContain(RED_REASONING_MARKER_NEEDLE);
    expect(blueJson).not.toContain(RED_LLM_VARIANT.id);
    expect(blueJson).not.toContain(ORIGINAL.id);
    expect(blueJson).not.toContain(ORACLE.scriptSha256);
    expect(counterexamplesJson).not.toContain('"strategy"');
  });

  it('REQ_011_buildBlueContext_and_buildContextPack_project_sanitized_counterexamples_with_I6_isolation', () => {
    const counterexamples: SanitizedCounterexample[] = [
      {
        round: 1,
        diffSha256: '1'.repeat(64),
        changedFiles: ['src/routes/preferences.ts'],
        failureKind: 'bypassed_by_variant',
        summary: 'Patch failed to block nested payload variant',
      },
    ];

    const blue = buildBlueContext({
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      winningExploits: [RED_LLM_VARIANT],
      counterexamples,
    });
    expect(blue.counterexamples).toEqual(counterexamples);

    const bluePack = buildContextPack({
      role: 'blue',
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      rounds: [{ round: 1, status: 'bypassed', phase1Passed: true, variantsTried: 2, winningVariantIds: [RED_LLM_VARIANT.id] }],
      winningExploits: [RED_LLM_VARIANT],
      counterexamples,
    });
    if (bluePack.role !== 'blue') throw new Error('Expected blue context pack');
    expect(bluePack.counterexamples).toEqual(counterexamples);
    expect(JSON.stringify(bluePack)).not.toContain('RED_REASONING_MARKER');
    expect(JSON.stringify(bluePack)).not.toContain(RED_LLM_VARIANT.id);

    const redPack = buildContextPack({
      role: 'red',
      subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
      rounds: [{ round: 1, status: 'bypassed', phase1Passed: true, variantsTried: 2, winningVariantIds: ['winner-1'] }],
      publicVariants: [ORIGINAL],
      patchedFilesList: ['src/routes/preferences.ts'],
    });
    expect('counterexamples' in redPack).toBe(false);
  });
});

const RED_REASONING_MARKER_NEEDLE = 'RED_REASONING_MARKER';
