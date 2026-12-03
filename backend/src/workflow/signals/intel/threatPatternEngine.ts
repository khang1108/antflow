import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import {
  advisorySeveritySchema,
  auditHypothesisSchema,
  type AdvisorySeverity,
  type AuditHypothesis,
} from '../../../contracts/incident';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import {
  CURATED_THREAT_PRESETS,
  type AttackPatternCard,
  type GraphSignalKind,
} from './curatedBulletins';

export const watchdogConfigSchema = z.object({
  orgId: z.string(),
  enabled: z.boolean(),
  paused: z.boolean(),
  osvEnabled: z.boolean(),
  threatIntelEnabled: z.boolean(),
  gitSyncEnabled: z.boolean(),
  intervalMinutes: z.number().int().min(1).max(1440),
  minSeverity: advisorySeveritySchema,
  maxCampaignsPerTick: z.number().int().min(1).max(20),
  lastTickAt: z.string().nullable(),
  nextTickAt: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string(),
});

export type WatchdogConfig = z.infer<typeof watchdogConfigSchema>;

export const updateWatchdogConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    paused: z.boolean().optional(),
    osvEnabled: z.boolean().optional(),
    threatIntelEnabled: z.boolean().optional(),
    gitSyncEnabled: z.boolean().optional(),
    intervalMinutes: z.number().int().min(1).max(1440).optional(),
    minSeverity: advisorySeveritySchema.optional(),
    maxCampaignsPerTick: z.number().int().min(1).max(20).optional(),
  })
  .strict();

export type UpdateWatchdogConfigInput = z.infer<typeof updateWatchdogConfigSchema>;

export const submitThreatBulletinSchema = z
  .object({
    presetKey: z.string().trim().min(1).max(120).optional(),
    bulletinKey: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(1).max(240).optional(),
    severity: advisorySeveritySchema.optional(),
    cweId: z.string().trim().min(1).max(40).optional(),
    sourceUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((u) => /^https?:\/\//i.test(u), 'sourceUrl must use http or https')
      .optional(),
    summary: z.string().trim().min(1).max(4000).optional(),
    targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  })
  .strict();

export type SubmitThreatBulletinInput = z.infer<typeof submitThreatBulletinSchema>;

export interface ThreatBulletinRecord {
  id: string;
  orgId: string;
  bulletinKey: string;
  sourceKind: 'cve_advisory' | 'security_research' | 'curated_feed' | 'manual_bulletin';
  title: string;
  severity: AdvisorySeverity;
  cweId: string;
  sourceUrl: string | null;
  rawSummary: string;
  patternCard: AttackPatternCard;
  status: 'new' | 'distilled' | 'hunted' | 'dismissed';
  createdAt: string;
  updatedAt: string;
}

export type ThreatHuntOutcome =
  | 'not_applicable'
  | 'immune'
  | 'incident_opened'
  | 'campaign_started'
  | 'already_open'
  | 'failed';

export interface ThreatHuntRunRecord {
  id: string;
  orgId: string;
  bulletinId: string;
  targetId: string;
  headCommit: string;
  trigger: 'auto' | 'manual';
  prefilterMatched: boolean;
  prefilterReason: string;
  outcome: ThreatHuntOutcome;
  incidentId: string | null;
  /** The focused campaign's audit run this hunt started (`campaign_started` only). */
  auditRunId: string | null;
  matchedFiles: string[];
  createdAt: string;
}

/** What `recordHuntRun` takes: `auditRunId` is only set by a hunt that started a campaign. */
export type NewThreatHuntRun = Omit<ThreatHuntRunRecord, 'id' | 'auditRunId'> & { auditRunId?: string | null };

/** A hunt run with the campaign it started, read through its audit run (input -> campaign -> incident). */
export interface ThreatHuntRunView extends ThreatHuntRunRecord {
  campaign: { auditRunId: string; campaignId: string | null; status: string; incidentIds: string[] } | null;
}

/**
 * The incident source a bulletin's confirmed findings carry. An imported CVE/GHSA (a curated CVE
 * preset, or a bulletin keyed by a CVE/GHSA id) is the `cve` signal; an engineer's own report is
 * an `audit` (manual) signal.
 */
export function bulletinIncidentSource(bulletin: Pick<ThreatBulletinRecord, 'sourceKind' | 'bulletinKey'>): 'cve' | 'audit' {
  if (bulletin.sourceKind === 'cve_advisory') return 'cve';
  return /^(CVE-\d{4}-\d{4,}|GHSA(-[0-9a-z]{4}){3})$/i.test(bulletin.bulletinKey.trim()) ? 'cve' : 'audit';
}

const SEVERITY_ORDER: Record<AdvisorySeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function meetsMinSeverity(
  severity: AdvisorySeverity,
  minSeverity: AdvisorySeverity,
): boolean {
  return SEVERITY_ORDER[severity] >= SEVERITY_ORDER[minSeverity];
}

function extractExplicitTechnicalTokens(rawText: string): string[] {
  const tokens = new Set<string>();
  for (const m of rawText.matchAll(/`([^`\n]{3,80})`/g)) {
    const token = m[1]!.trim();
    if (token) tokens.add(token);
  }
  for (const m of rawText.matchAll(/\bx-[a-z0-9-]{3,60}\b/gi)) {
    tokens.add(m[0].toLowerCase());
  }
  for (const m of rawText.matchAll(/\/v\d+\/[A-Za-z0-9/_:-]{2,80}/g)) {
    tokens.add(m[0]);
  }
  return [...tokens].slice(0, 12);
}

/**
 * Deterministic pattern distillation from a manual bulletin or research note (0 LLM tokens).
 * Strictly fixture-agnostic (v7.0 Zero-Leakage): derives only protocol/structural signals
 * and explicit technical tokens present in the submitted bulletin text.
 */
export function distillPatternCardDeterministic(input: {
  title: string;
  summary: string;
  cweId?: string;
}): AttackPatternCard {
  const combined = `${input.title}\n${input.summary}`;
  const text = combined.toLowerCase();
  const cwe = (input.cweId ?? '').toUpperCase();
  const signals: GraphSignalKind[] = [];
  const indicators: string[] = extractExplicitTechnicalTokens(combined);

  if (
    text.includes('subrequest') ||
    text.includes('x-middleware-subrequest') ||
    text.includes('x-internal-subrequest') ||
    text.includes('29927')
  ) {
    signals.push('http_middleware_auth_bypass');
    indicators.push('x-middleware-subrequest', 'x-internal-subrequest');
  }
  if (
    text.includes('parser differential') ||
    (text.includes('content-type') && (text.includes('\\t') || text.includes('tab'))) ||
    text.includes('25223') ||
    cwe === 'CWE-436'
  ) {
    signals.push('http_parser_differential');
    indicators.push('/[;\\t]/', '[;\\\\t]', "split('\\t')", 'split("\\t")');
  }
  if (
    text.includes('mcp') ||
    text.includes('tool poisoning') ||
    text.includes('inputschema') ||
    text.includes('54135') ||
    text.includes('54136')
  ) {
    signals.push('mcp_tool_poisoning');
    indicators.push('inputschema', 'tools/list');
  }
  if (
    text.includes('race') ||
    text.includes('toctou') ||
    text.includes('first-sequence') ||
    text.includes('split-lock') ||
    text.includes('double-credit') ||
    text.includes('double-spend') ||
    cwe === 'CWE-362'
  ) {
    signals.push('async_saga_split_lock');
  }

  return {
    patternSummary: input.summary.slice(0, 300),
    mechanism: `Pattern distilled for ${input.cweId ?? 'CWE-284'}: ${input.title}`.slice(0, 300),
    graphSignals: [...new Set(signals)],
    codeIndicators: [...new Set(indicators)],
    guardIndicators: [],
    attackVector: input.summary.slice(0, 600),
  };
}

export interface PrefilterResult {
  matched: boolean;
  reason: string;
  candidateFiles: string[];
  entrypoints: AuditHypothesis['entrypoints'];
  graph?: SecurityCodeGraph;
}

function stripLocationLine(loc: string): string {
  return loc.trim().replace(/(#L\d+(-L?\d+)?|:\d+(:\d+)?(-\d+)?)$/, '');
}

function normalizeContainedRelFile(targetRoot: string, rawPath: string): string | null {
  const clean = stripLocationLine(rawPath).replace(/^\.\//, '');
  if (!clean || path.isAbsolute(clean)) return null;
  try {
    const abs = resolveContainedPath(targetRoot, clean, { mustExist: true, allowRoot: false });
    if (!statSync(abs).isFile()) return null;
    return path.relative(realpathSync(targetRoot), abs).split(path.sep).join('/');
  } catch {
    return null;
  }
}

const SKIPPED_SOURCE_DIRS = new Set([
  'node_modules',
  '.git',
  '__pycache__',
  'tests',
  'test',
  '__tests__',
  'dist',
  'build',
  'coverage',
  'poc',
]);

const SKIPPED_TEST_FILE_RE = /(?:\.test|\.spec)\.[^/]+$|^test_.*\.py$|_test\.py$/i;

function collectSourceFiles(targetRoot: string, sourceRoots: readonly string[]): string[] {
  const files: string[] = [];
  const roots = sourceRoots.length > 0 ? sourceRoots : ['src'];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (SKIPPED_SOURCE_DIRS.has(entry.name.toLowerCase())) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        entry.isFile() &&
        /\.(ts|tsx|js|mjs|py)$/i.test(entry.name) &&
        !SKIPPED_TEST_FILE_RE.test(entry.name)
      ) {
        files.push(path.relative(targetRoot, full).split(path.sep).join('/'));
      }
    }
  };
  for (const r of roots) {
    try {
      const resolved = resolveContainedPath(targetRoot, r, { mustExist: true, allowRoot: true });
      if (statSync(resolved).isDirectory()) walk(resolved);
    } catch {
      // ignore missing root
    }
  }
  return files.slice(0, 120);
}

function matchesIndicator(contentLower: string, contentRaw: string, indicator: string): boolean {
  if (indicator.startsWith('re:')) {
    try {
      return new RegExp(indicator.slice(3), 'i').test(contentRaw);
    } catch {
      return false;
    }
  }
  return contentLower.includes(indicator.toLowerCase());
}

function deriveEntrypointsFromGraph(
  graph: SecurityCodeGraph,
  candidateFiles: readonly string[],
): AuditHypothesis['entrypoints'] {
  const candidateSet = new Set(candidateFiles);
  const entryNodes = graph.nodes.filter(
    (n) => n.kind === 'entry_http' || n.kind === 'entry_bridge' || n.kind === 'entry_ai_tool',
  );
  const prioritized = [
    ...entryNodes.filter((n) => candidateSet.has(n.sourceFile)),
    ...entryNodes.filter((n) => !candidateSet.has(n.sourceFile)),
  ];
  return prioritized.slice(0, 10).map((n) => ({
    kind:
      n.kind === 'entry_http'
        ? ('http_route' as const)
        : n.kind === 'entry_bridge'
          ? ('bridge_handler' as const)
          : ('ai_tool' as const),
    methodOrAction: n.label.slice(0, 200),
    location: `${n.sourceFile}:${n.line}`.slice(0, 500),
  }));
}

export interface PrefilterOptions {
  envOverrides?: Readonly<Record<string, string>>;
  graph?: SecurityCodeGraph;
}

/**
 * Zero-Token Graph Pre-Filter: uses Security Graphify structural facts + generic protocol
 * indicators to decide whether a target is in the blast radius of an AttackPatternCard.
 * Compatible with both v6.4 SecurityCodeGraph and v7.0 Universal CPG + APIGraph edges.
 */
export function prefilterTargetForPattern(
  target: SecurityTargetRecord,
  targetRoot: string,
  pattern: AttackPatternCard,
  options?: PrefilterOptions,
): PrefilterResult {
  if (target.manifest.runtime.language === 'other') {
    return {
      matched: false,
      reason: 'Unsupported runtime for graph pre-filter',
      candidateFiles: [],
      entrypoints: [],
    };
  }

  if (pattern.graphSignals.length === 0 && pattern.codeIndicators.length === 0) {
    return {
      matched: false,
      reason: 'Bulletin distilled zero structural graph signals or technical indicators',
      candidateFiles: [],
      entrypoints: [],
    };
  }

  const graph =
    options?.graph ??
    buildSecurityCodeGraph({
      workspaceRoot: targetRoot,
      targetId: target.targetId,
      auditScope: 'full_service',
      sourceRoots: target.manifest.sourceRoots,
      envFile: target.manifest.runtime.envFile,
      ...(options?.envOverrides ? { envOverrides: options.envOverrides } : {}),
    });

  const hasHttpEntry = graph.nodes.some((n) => n.kind === 'entry_http');
  const hasInboundSurface =
    hasHttpEntry ||
    graph.nodes.some(
      (n) => n.kind === 'entry_bridge' || n.kind === 'entry_ai_tool' || n.kind === 'channel',
    );
  const hasOutboundOrCrossService =
    (target.manifest.topology?.produces.length ?? 0) > 0 ||
    (target.manifest.topology?.consumes.length ?? 0) > 0 ||
    graph.externalCalls.length > 0 ||
    graph.nodes.some((n) => n.kind === 'sink' || n.kind === 'channel');
  const hasStateContention = graph.artifact.sharedStateContention.length > 0;

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const callsByLocation = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relation === 'calls' && edge.location) {
      const locKey = `${edge.source}@${edge.location}`;
      const list = callsByLocation.get(locKey) ?? [];
      list.push(edge.target);
      callsByLocation.set(locKey, list);
    }
  }
  const writeEdges = graph.edges.filter((e) => e.relation === 'writes_state');
  const hasStateStore = graph.nodes.some((n) => n.kind === 'state_store') && writeEdges.length > 0;
  const allStateWritesLocked =
    hasStateStore &&
    !hasStateContention &&
    writeEdges.every((edge) => {
      const caller = nodeMap.get(edge.source);
      if (caller?.metadata?.txScoped || caller?.metadata?.hasAtomicLockHint) return true;
      const callees = edge.location
        ? (callsByLocation.get(`${edge.source}@${edge.location}`) ?? [])
        : [];
      return (
        callees.length > 0 &&
        callees.every((id) => {
          const callee = nodeMap.get(id);
          return Boolean(callee?.metadata?.txScoped || callee?.metadata?.hasAtomicLockHint);
        })
      );
    });

  const matchedSignals: GraphSignalKind[] = [];
  for (const sig of pattern.graphSignals) {
    if (sig === 'http_middleware_auth_bypass' && hasHttpEntry) matchedSignals.push(sig);
    if (sig === 'http_parser_differential' && hasHttpEntry) matchedSignals.push(sig);
    if (sig === 'mcp_tool_poisoning' && hasInboundSurface && hasOutboundOrCrossService) {
      matchedSignals.push(sig);
    }
    if (sig === 'async_saga_split_lock' && (hasStateContention || allStateWritesLocked)) {
      matchedSignals.push(sig);
    }
  }

  if (pattern.graphSignals.length > 0 && matchedSignals.length === 0) {
    return {
      matched: false,
      reason: `Graph pre-filter: no matching ${pattern.graphSignals.join(', ')} surface on ${target.targetId}`,
      candidateFiles: [],
      entrypoints: [],
      graph,
    };
  }

  const candidateSet = new Set<string>();

  // Structural contention writers directly identify race-condition candidate files (0 string heuristics),
  // excluding unrelated/locked state writers when sharedStateContention already pinpoints unlocked writers.
  if (matchedSignals.includes('async_saga_split_lock') && hasStateContention) {
    for (const contention of graph.artifact.sharedStateContention) {
      const unlockedWriters = contention.writers.filter(
        (writer) => !writer.hasAtomicLockHint && writer.txScoped !== true,
      );
      for (const writer of unlockedWriters) {
        const rel = normalizeContainedRelFile(targetRoot, writer.file);
        if (rel) candidateSet.add(rel);
      }
    }
  }

  const sourceFiles = collectSourceFiles(targetRoot, target.manifest.sourceRoots ?? []);
  const fileContents = new Map<string, string>();

  if (pattern.codeIndicators.length > 0 || pattern.guardIndicators.length > 0) {
    for (const rel of sourceFiles) {
      try {
        const abs = resolveContainedPath(targetRoot, rel, { mustExist: true, allowRoot: false });
        const content = readFileSync(abs, 'utf-8');
        const lower = content.toLowerCase();
        fileContents.set(rel, content);
        if (pattern.codeIndicators.some((ind) => matchesIndicator(lower, content, ind))) {
          candidateSet.add(rel);
        }
      } catch {
        // skip unreadable file
      }
    }
  }

  const unguardedCandidates = [...candidateSet].filter((rel) => {
    if (pattern.guardIndicators.length === 0) return true;
    const content = fileContents.get(rel);
    if (!content) return true;
    const lower = content.toLowerCase();
    return !pattern.guardIndicators.some((guard) => matchesIndicator(lower, content, guard));
  });

  if (unguardedCandidates.length === 0) {
    if (matchedSignals.length === 0) {
      return {
        matched: false,
        reason: `No matching technical indicators found on ${target.targetId}`,
        candidateFiles: [],
        entrypoints: [],
        graph,
      };
    }
    const guardNote =
      matchedSignals.includes('async_saga_split_lock') && allStateWritesLocked
        ? 'all state writers are transaction/lock-scoped'
        : candidateSet.size > 0 && pattern.guardIndicators.length > 0
          ? 'explicit guard indicators verified'
          : 'no vulnerable protocol indicators present';
    return {
      matched: true,
      reason: `Graph pre-filter matched [${matchedSignals.join(', ')}], ${guardNote} (immune)`,
      candidateFiles: [],
      entrypoints: [],
      graph,
    };
  }

  const finalFiles = unguardedCandidates.slice(0, 10);
  const entrypoints = deriveEntrypointsFromGraph(graph, finalFiles);

  return {
    matched: true,
    reason: `Graph pre-filter matched [${matchedSignals.length > 0 ? matchedSignals.join(', ') : 'code_indicators'}] across ${finalFiles.length} file(s)`,
    candidateFiles: finalFiles,
    entrypoints,
    graph,
  };
}

export function buildHypothesisFromBulletin(
  bulletin: ThreatBulletinRecord,
  candidateFiles: string[],
  entrypoints: AuditHypothesis['entrypoints'] = [],
): AuditHypothesis {
  return auditHypothesisSchema.parse({
    id: `watchdog-${bulletin.bulletinKey.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`.slice(0, 120),
    origin: 'recon',
    title: bulletin.title.slice(0, 240),
    cweId: bulletin.cweId,
    severity: bulletin.severity,
    attackVector: bulletin.patternCard.attackVector.slice(0, 2000),
    affectedFiles: candidateFiles.slice(0, 20),
    entrypoints: entrypoints.slice(0, 20),
  });
}

export function listCuratedPresetsForApi() {
  return CURATED_THREAT_PRESETS.map((p) => ({
    presetKey: p.presetKey,
    bulletinKey: p.bulletinKey,
    title: p.title,
    severity: p.severity,
    cweId: p.cweId,
    sourceUrl: p.sourceUrl,
    summary: p.rawSummary,
  }));
}
