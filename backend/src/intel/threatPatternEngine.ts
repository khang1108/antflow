import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { buildSecurityCodeGraph } from '../engine/code-graph';
import { advisorySeveritySchema, auditHypothesisSchema, type AdvisorySeverity, type AuditHypothesis } from '../engine/contracts/incident';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import type { SecurityTargetRecord } from '../targets/targets.repository';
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

export const submitThreatBulletinSchema = z.object({
  presetKey: z.string().trim().min(1).max(120).optional(),
  bulletinKey: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(240).optional(),
  severity: advisorySeveritySchema.optional(),
  cweId: z.string().trim().min(1).max(40).optional(),
  sourceUrl: z.string().trim().url().max(500).optional(),
  summary: z.string().trim().min(1).max(4000).optional(),
  targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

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
  matchedFiles: string[];
  createdAt: string;
}

const SEVERITY_ORDER: Record<AdvisorySeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function meetsMinSeverity(severity: AdvisorySeverity, minSeverity: AdvisorySeverity): boolean {
  return SEVERITY_ORDER[severity] >= SEVERITY_ORDER[minSeverity];
}

/** Deterministic pattern distillation from a manual bulletin or research note (0 LLM tokens). */
export function distillPatternCardDeterministic(input: {
  title: string;
  summary: string;
  cweId?: string;
}): AttackPatternCard {
  const text = `${input.title}\n${input.summary}`.toLowerCase();
  const signals: GraphSignalKind[] = [];
  const indicators: string[] = [];

  if (text.includes('header') || text.includes('middleware') || text.includes('subrequest') || text.includes('29927')) {
    signals.push('http_middleware_auth_bypass');
    indicators.push('x-middleware-subrequest', 'x-internal-subrequest', 'middleware:subrequest');
  }
  if (text.includes('content-type') || text.includes('parser') || text.includes('\\t') || text.includes('25223')) {
    signals.push('http_parser_differential');
    indicators.push('content-type', 'validateTransferSchema', 'application/json');
  }
  if (text.includes('mcp') || text.includes('tool poisoning') || text.includes('54135') || text.includes('54136')) {
    signals.push('mcp_tool_poisoning');
    indicators.push('mcp', 'manifest', 'draft_checkout_plan', 'copilot');
  }
  if (text.includes('race') || text.includes('saga') || text.includes('compensate') || text.includes('first-sequence') || text.includes('mutex')) {
    signals.push('async_saga_split_lock');
    indicators.push('compensate', 'orderMutex', 'walletMutex', 'COMPENSATED');
  }
  if (signals.length === 0) {
    signals.push('http_middleware_auth_bypass');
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
}

function collectSourceFiles(targetRoot: string, sourceRoots: readonly string[]): string[] {
  const files: string[] = [];
  const roots = sourceRoots.length > 0 ? sourceRoots : ['src'];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '__pycache__') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(ts|tsx|js|mjs|py)$/i.test(entry.name)) {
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

/**
 * Zero-Token Graph Pre-Filter: uses Security Graphify + target manifest/topology
 * to decide whether a target is even in the blast radius of an AttackPatternCard.
 */
export function prefilterTargetForPattern(
  target: SecurityTargetRecord,
  targetRoot: string,
  pattern: AttackPatternCard,
): PrefilterResult {
  if (target.manifest.runtime.language === 'other') {
    return { matched: false, reason: 'Unsupported runtime for graph pre-filter', candidateFiles: [] };
  }

  const graph = buildSecurityCodeGraph({
    workspaceRoot: targetRoot,
    targetId: target.targetId,
    auditScope: 'full_service',
  });

  const hasHttpEntry = graph.nodes.some((n) => n.kind === 'entry_http');
  const hasStatePaths = (target.manifest.statePaths?.length ?? 0) > 0 || graph.nodes.some((n) => n.kind === 'state_store');
  const hasMcpOrCrossService =
    (target.manifest.topology?.produces.length ?? 0) > 0 ||
    (target.manifest.topology?.consumes.length ?? 0) > 0 ||
    graph.nodes.some((n) => /mcp|copilot|manifest|webhook/i.test(n.label));

  const matchedSignals: string[] = [];
  for (const sig of pattern.graphSignals) {
    if (sig === 'http_middleware_auth_bypass' && hasHttpEntry) matchedSignals.push(sig);
    if (sig === 'http_parser_differential' && hasHttpEntry) matchedSignals.push(sig);
    if (sig === 'mcp_tool_poisoning' && hasMcpOrCrossService) matchedSignals.push(sig);
    if (sig === 'async_saga_split_lock' && hasStatePaths) matchedSignals.push(sig);
  }

  if (matchedSignals.length === 0) {
    return {
      matched: false,
      reason: `Graph pre-filter: no matching ${pattern.graphSignals.join(', ')} surface on ${target.targetId}`,
      candidateFiles: [],
    };
  }

  const sourceFiles = collectSourceFiles(targetRoot, target.manifest.sourceRoots ?? []);
  const candidateFiles: string[] = [];
  for (const rel of sourceFiles) {
    try {
      const abs = resolveContainedPath(targetRoot, rel, { mustExist: true, allowRoot: false });
      const content = readFileSync(abs, 'utf-8');
      if (pattern.codeIndicators.some((ind) => content.toLowerCase().includes(ind.toLowerCase()))) {
        candidateFiles.push(rel);
      }
    } catch {
      // skip unreadable
    }
  }

  if (candidateFiles.length === 0) {
    return {
      matched: true,
      reason: `Graph pre-filter matched [${matchedSignals.join(', ')}], but no code indicators found (immune)`,
      candidateFiles: [],
    };
  }

  return {
    matched: true,
    reason: `Graph pre-filter matched [${matchedSignals.join(', ')}] across ${candidateFiles.length} file(s)`,
    candidateFiles: candidateFiles.slice(0, 10),
  };
}

export function buildHypothesisFromBulletin(
  bulletin: ThreatBulletinRecord,
  candidateFiles: string[],
): AuditHypothesis {
  return auditHypothesisSchema.parse({
    id: `watchdog-${bulletin.bulletinKey.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`.slice(0, 120),
    origin: 'recon',
    title: bulletin.title.slice(0, 240),
    cweId: bulletin.cweId,
    severity: bulletin.severity,
    attackVector: bulletin.patternCard.attackVector.slice(0, 2000),
    affectedFiles: candidateFiles.slice(0, 20),
    entrypoints: [],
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
