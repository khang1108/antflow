import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ForbiddenError } from '../../core/errors';
import { GIT_SAFE_ARGS } from './targetRegistry';
import type { SecurityCodeGraph } from '../../engine/code-graph/types';
import {
  targetLanguageSchema,
  type TargetLanguage,
  type ThreatModelArtifact,
} from '../../contracts/types';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import {
  buildSafeChildEnv,
  createSecretRedactor,
  type SecretRedactor,
} from '../../engine/guardrails/secretRedactor';
import type { InvestigationScratchpad } from '../../workforce/harness/agentHarness';

const MAX_PROFILE_LIST_ITEMS = 12;
const MAX_PROFILE_ITEM_CHARS = 240;
const DEFAULT_MAX_PROFILES_PER_ORG = 64;
const DEFAULT_MAX_ORGS = 256;
const HASH_SEGMENT_LENGTH = 24;
const GIT_COMMIT_TIMEOUT_MS = 5_000;

export const targetArchitectureProfileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  orgId: z.string().trim().min(1).max(200),
  targetId: z.string().trim().min(1).max(200),
  commitSha: z.string().trim().min(1).max(200),
  synthesizedAt: z.string().trim().min(1).max(80),
  detectedStack: z.object({
    language: targetLanguageSchema,
    frameworks: z.array(z.string()),
  }),
  authMechanism: z.array(z.string()),
  principalSource: z.array(z.string()),
  ormAndTxIdiom: z.array(z.string()),
  trustBoundaries: z.array(z.string()),
  entryConventions: z.array(z.string()),
  verifiedNotes: z.array(z.string()),
});

export type TargetArchitectureProfile = z.infer<typeof targetArchitectureProfileSchema>;

export interface TargetArchitectureProfileStoreOptions {
  persistRootDir?: string;
  maxProfilesPerOrg?: number;
  maxOrgs?: number;
  redactor?: SecretRedactor;
}

export interface TargetArchitectureProfileStore {
  put(profile: TargetArchitectureProfile): TargetArchitectureProfile;
  get(key: { orgId: string; targetId: string; commitSha: string }): TargetArchitectureProfile | null;
  getLatestForTarget(key: { orgId: string; targetId: string }): TargetArchitectureProfile | null;
  listByOrg(orgId: string): TargetArchitectureProfile[];
  deleteForTarget(key: { orgId: string; targetId: string }): number;
}

const KNOWN_FRAMEWORK_PACKAGES = new Set([
  'express',
  'fastify',
  '@nestjs/core',
  '@nestjs/common',
  'next',
  'koa',
  '@koa/router',
  'hapi',
  '@hapi/hapi',
  'hono',
  'elysia',
  '@trpc/server',
  'apollo-server',
  '@apollo/server',
  'graphql',
  'fastapi',
  'flask',
  'django',
  'starlette',
  'tornado',
  'aiohttp',
  'sanic',
  'litestar',
]);

const KNOWN_DB_ORM_PACKAGES = new Set([
  'prisma',
  '@prisma/client',
  'drizzle-orm',
  'typeorm',
  'sequelize',
  'knex',
  'mongoose',
  'pg',
  'mysql2',
  'better-sqlite3',
  'sqlite3',
  'ioredis',
  'redis',
  'mongodb',
  'kysely',
  'mikro-orm',
  '@mikro-orm/core',
  'sqlalchemy',
  'psycopg',
  'psycopg2',
  'asyncpg',
  'pymongo',
  'motor',
  'tortoise-orm',
  'peewee',
  'sqlmodel',
  'alembic',
]);

const TS_JS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function hashSegment(value: string): string {
  return sha256Hex(value).slice(0, HASH_SEGMENT_LENGTH);
}

function compositeTargetCommitKey(targetId: string, commitSha: string): string {
  return JSON.stringify([targetId, commitSha]);
}

function cloneProfile(profile: TargetArchitectureProfile): TargetArchitectureProfile {
  return {
    schemaVersion: profile.schemaVersion,
    orgId: profile.orgId,
    targetId: profile.targetId,
    commitSha: profile.commitSha,
    synthesizedAt: profile.synthesizedAt,
    detectedStack: {
      language: profile.detectedStack.language,
      frameworks: [...profile.detectedStack.frameworks],
    },
    authMechanism: [...profile.authMechanism],
    principalSource: [...profile.principalSource],
    ormAndTxIdiom: [...profile.ormAndTxIdiom],
    trustBoundaries: [...profile.trustBoundaries],
    entryConventions: [...profile.entryConventions],
    verifiedNotes: [...profile.verifiedNotes],
  };
}

function sanitizeSingleText(raw: string, redactor: SecretRedactor, maxChars: number): string {
  const first = redactor.redact(raw).trim();
  if (first.length === 0) {
    return '';
  }
  const clipped = first.length > maxChars ? first.slice(0, maxChars).trimEnd() : first;
  const second = redactor.redact(clipped).trim();
  return second.length > maxChars ? second.slice(0, maxChars).trimEnd() : second;
}

function sanitizeBoundedStringArray(
  items: readonly string[],
  redactor: SecretRedactor,
  maxItems = MAX_PROFILE_LIST_ITEMS,
  maxItemChars = MAX_PROFILE_ITEM_CHARS,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const cleaned = sanitizeSingleText(raw, redactor, maxItemChars);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= maxItems) break;
  }
  return result;
}

function sanitizeProfile(
  rawProfile: TargetArchitectureProfile,
  redactor: SecretRedactor,
): TargetArchitectureProfile {
  const parsed = targetArchitectureProfileSchema.parse(rawProfile);
  const sanitized: TargetArchitectureProfile = {
    schemaVersion: '1.0',
    orgId: sanitizeSingleText(parsed.orgId, redactor, 200),
    targetId: sanitizeSingleText(parsed.targetId, redactor, 200),
    commitSha: sanitizeSingleText(parsed.commitSha, redactor, 200),
    synthesizedAt: sanitizeSingleText(parsed.synthesizedAt, redactor, 80),
    detectedStack: {
      language: parsed.detectedStack.language,
      frameworks: sanitizeBoundedStringArray(parsed.detectedStack.frameworks, redactor),
    },
    authMechanism: sanitizeBoundedStringArray(parsed.authMechanism, redactor),
    principalSource: sanitizeBoundedStringArray(parsed.principalSource, redactor),
    ormAndTxIdiom: sanitizeBoundedStringArray(parsed.ormAndTxIdiom, redactor),
    trustBoundaries: sanitizeBoundedStringArray(parsed.trustBoundaries, redactor),
    entryConventions: sanitizeBoundedStringArray(parsed.entryConventions, redactor),
    verifiedNotes: sanitizeBoundedStringArray(parsed.verifiedNotes, redactor),
  };
  return targetArchitectureProfileSchema.parse(sanitized);
}

interface StoredMemoryEntry {
  profile: TargetArchitectureProfile;
  storedSeq: number;
  diskMtimeMs: number;
}

export function createTargetArchitectureProfileStore(
  options: TargetArchitectureProfileStoreOptions = {},
): TargetArchitectureProfileStore {
  const maxProfilesPerOrg = Math.max(1, options.maxProfilesPerOrg ?? DEFAULT_MAX_PROFILES_PER_ORG);
  const maxOrgs = Math.max(1, options.maxOrgs ?? DEFAULT_MAX_ORGS);
  const redactor = options.redactor ?? createSecretRedactor();
  const persistRootDir = options.persistRootDir;

  const orgMaps = new Map<string, Map<string, StoredMemoryEntry>>();
  let nextStoredSeq = 1;

  function ensureOrgMap(orgId: string): Map<string, StoredMemoryEntry> {
    const existing = orgMaps.get(orgId);
    if (existing) {
      orgMaps.delete(orgId);
      orgMaps.set(orgId, existing);
      return existing;
    }
    while (orgMaps.size >= maxOrgs) {
      const oldestOrg = orgMaps.keys().next().value;
      if (oldestOrg === undefined) break;
      orgMaps.delete(oldestOrg);
    }
    const created = new Map<string, StoredMemoryEntry>();
    orgMaps.set(orgId, created);
    return created;
  }

  function upsertMemoryEntry(
    profile: TargetArchitectureProfile,
    storedSeq: number,
    diskMtimeMs = 0,
  ): void {
    const orgMap = ensureOrgMap(profile.orgId);
    const entryKey = compositeTargetCommitKey(profile.targetId, profile.commitSha);
    if (orgMap.has(entryKey)) {
      orgMap.delete(entryKey);
    }
    orgMap.set(entryKey, {
      profile: cloneProfile(profile),
      storedSeq,
      diskMtimeMs,
    });
    while (orgMap.size > maxProfilesPerOrg) {
      const oldestKey = orgMap.keys().next().value;
      if (oldestKey === undefined) break;
      orgMap.delete(oldestKey);
    }
  }

  function relativeProfileDir(orgId: string, targetId: string): string {
    return `${hashSegment(orgId)}/${hashSegment(targetId)}`;
  }

  function relativeProfileFile(orgId: string, targetId: string, commitSha: string): string {
    return `${relativeProfileDir(orgId, targetId)}/${hashSegment(commitSha)}.json`;
  }

  function writeProfileToDisk(profile: TargetArchitectureProfile): void {
    if (!persistRootDir) return;
    mkdirSync(persistRootDir, { recursive: true });

    const relDir = relativeProfileDir(profile.orgId, profile.targetId);
    const relFile = relativeProfileFile(profile.orgId, profile.targetId, profile.commitSha);

    const targetDir = resolveContainedPath(persistRootDir, relDir, {
      mustExist: false,
      allowRoot: false,
    });
    mkdirSync(targetDir, { recursive: true });
    // Re-verify after creation so parent symlink swaps fail closed.
    resolveContainedPath(persistRootDir, relDir, {
      mustExist: true,
      allowRoot: false,
    });

    const targetFile = resolveContainedPath(persistRootDir, relFile, {
      mustExist: false,
      allowRoot: false,
    });
    if (existsSync(targetFile) && lstatSync(targetFile).isSymbolicLink()) {
      throw new ForbiddenError('Refusing to overwrite symlink in architecture profile store');
    }

    const tmpRelFile = `${relDir}/${hashSegment(profile.commitSha)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    const tmpFile = resolveContainedPath(persistRootDir, tmpRelFile, {
      mustExist: false,
      allowRoot: false,
    });

    writeFileSync(tmpFile, JSON.stringify(profile, null, 2), 'utf-8');
    try {
      renameSync(tmpFile, targetFile);
    } catch (error) {
      rmSync(tmpFile, { force: true });
      throw error;
    }
  }

  function readVerifiedProfileFromDiskFile(
    relFile: string,
    expected: { orgId: string; targetId?: string; commitSha?: string },
  ): { profile: TargetArchitectureProfile; mtimeMs: number } | null {
    if (!persistRootDir || !existsSync(persistRootDir)) return null;
    let resolvedFile: string;
    try {
      resolvedFile = resolveContainedPath(persistRootDir, relFile, {
        mustExist: true,
        allowRoot: false,
      });
      const lstat = lstatSync(resolvedFile);
      if (!lstat.isFile() || lstat.isSymbolicLink()) {
        return null;
      }
    } catch {
      return null;
    }

    let rawJson: unknown;
    let mtimeMs = 0;
    try {
      mtimeMs = statSync(resolvedFile).mtimeMs;
      rawJson = JSON.parse(readFileSync(resolvedFile, 'utf-8'));
    } catch {
      return null;
    }

    const parsed = targetArchitectureProfileSchema.safeParse(rawJson);
    if (!parsed.success) {
      return null;
    }

    if (parsed.data.orgId !== expected.orgId) {
      return null;
    }
    if (expected.targetId !== undefined && parsed.data.targetId !== expected.targetId) {
      return null;
    }
    if (expected.commitSha !== undefined && parsed.data.commitSha !== expected.commitSha) {
      return null;
    }

    try {
      const scrubbed = sanitizeProfile(parsed.data, redactor);
      if (
        scrubbed.orgId !== expected.orgId ||
        (expected.targetId !== undefined && scrubbed.targetId !== expected.targetId) ||
        (expected.commitSha !== undefined && scrubbed.commitSha !== expected.commitSha)
      ) {
        return null;
      }
      return { profile: scrubbed, mtimeMs };
    } catch {
      return null;
    }
  }

  return {
    put(rawProfile: TargetArchitectureProfile): TargetArchitectureProfile {
      const sanitized = sanitizeProfile(rawProfile, redactor);
      writeProfileToDisk(sanitized);
      const seq = nextStoredSeq;
      nextStoredSeq += 1;
      upsertMemoryEntry(sanitized, seq, Date.now());
      return cloneProfile(sanitized);
    },

    get(key: { orgId: string; targetId: string; commitSha: string }): TargetArchitectureProfile | null {
      const orgId = key.orgId.trim();
      const targetId = key.targetId.trim();
      const commitSha = key.commitSha.trim();
      if (!orgId || !targetId || !commitSha) {
        return null;
      }

      const orgMap = orgMaps.get(orgId);
      const entryKey = compositeTargetCommitKey(targetId, commitSha);
      const existing = orgMap?.get(entryKey);
      if (
        existing &&
        existing.profile.orgId === orgId &&
        existing.profile.targetId === targetId &&
        existing.profile.commitSha === commitSha
      ) {
        // Refresh LRU order in both org-level and entry-level maps while preserving storedSeq.
        orgMap!.delete(entryKey);
        orgMap!.set(entryKey, existing);
        ensureOrgMap(orgId);
        return cloneProfile(existing.profile);
      }

      const relFile = relativeProfileFile(orgId, targetId, commitSha);
      const loaded = readVerifiedProfileFromDiskFile(relFile, { orgId, targetId, commitSha });
      if (!loaded) {
        return null;
      }

      upsertMemoryEntry(loaded.profile, 0, loaded.mtimeMs);
      return cloneProfile(loaded.profile);
    },

    getLatestForTarget(key: { orgId: string; targetId: string }): TargetArchitectureProfile | null {
      const orgId = key.orgId.trim();
      const targetId = key.targetId.trim();
      if (!orgId || !targetId) {
        return null;
      }

      const candidates = new Map<string, StoredMemoryEntry>();
      const orgMap = orgMaps.get(orgId);
      if (orgMap) {
        for (const [entryKey, entry] of orgMap.entries()) {
          if (entry.profile.orgId === orgId && entry.profile.targetId === targetId) {
            candidates.set(entryKey, entry);
          }
        }
      }

      if (persistRootDir && existsSync(persistRootDir)) {
        const relDir = relativeProfileDir(orgId, targetId);
        try {
          const resolvedDir = resolveContainedPath(persistRootDir, relDir, {
            mustExist: true,
            allowRoot: false,
          });
          for (const dirent of readdirSync(resolvedDir, { withFileTypes: true })) {
            if (!dirent.isFile() || !dirent.name.endsWith('.json')) continue;
            const loaded = readVerifiedProfileFromDiskFile(`${relDir}/${dirent.name}`, {
              orgId,
              targetId,
            });
            if (!loaded) continue;
            const entryKey = compositeTargetCommitKey(
              loaded.profile.targetId,
              loaded.profile.commitSha,
            );
            if (!candidates.has(entryKey)) {
              const hydrated: StoredMemoryEntry = {
                profile: loaded.profile,
                storedSeq: 0,
                diskMtimeMs: loaded.mtimeMs,
              };
              candidates.set(entryKey, hydrated);
              upsertMemoryEntry(loaded.profile, 0, loaded.mtimeMs);
            }
          }
        } catch {
          // Directory missing or unresolvable: rely on verified in-memory entries.
        }
      }

      let best: StoredMemoryEntry | null = null;
      for (const candidate of candidates.values()) {
        if (!best) {
          best = candidate;
          continue;
        }
        if (candidate.storedSeq !== best.storedSeq) {
          if (candidate.storedSeq > best.storedSeq) {
            best = candidate;
          }
          continue;
        }
        const candTs = Date.parse(candidate.profile.synthesizedAt) || 0;
        const bestTs = Date.parse(best.profile.synthesizedAt) || 0;
        if (candTs !== bestTs) {
          if (candTs > bestTs) {
            best = candidate;
          }
          continue;
        }
        if (candidate.diskMtimeMs > best.diskMtimeMs) {
          best = candidate;
        }
      }

      return best ? cloneProfile(best.profile) : null;
    },

    listByOrg(rawOrgId: string): TargetArchitectureProfile[] {
      const orgId = rawOrgId.trim();
      if (!orgId) {
        return [];
      }

      const byKey = new Map<string, TargetArchitectureProfile>();
      const orgMap = orgMaps.get(orgId);
      if (orgMap) {
        for (const [entryKey, entry] of orgMap.entries()) {
          if (entry.profile.orgId === orgId) {
            byKey.set(entryKey, cloneProfile(entry.profile));
          }
        }
      }

      if (persistRootDir && existsSync(persistRootDir)) {
        const orgRelDir = hashSegment(orgId);
        try {
          const resolvedOrgDir = resolveContainedPath(persistRootDir, orgRelDir, {
            mustExist: true,
            allowRoot: false,
          });
          for (const targetDirent of readdirSync(resolvedOrgDir, { withFileTypes: true })) {
            if (!targetDirent.isDirectory()) continue;
            const targetRelDir = `${orgRelDir}/${targetDirent.name}`;
            let resolvedTargetDir: string;
            try {
              resolvedTargetDir = resolveContainedPath(persistRootDir, targetRelDir, {
                mustExist: true,
                allowRoot: false,
              });
            } catch {
              continue;
            }
            for (const fileDirent of readdirSync(resolvedTargetDir, { withFileTypes: true })) {
              if (!fileDirent.isFile() || !fileDirent.name.endsWith('.json')) continue;
              const loaded = readVerifiedProfileFromDiskFile(
                `${targetRelDir}/${fileDirent.name}`,
                { orgId },
              );
              if (!loaded) continue;
              const entryKey = compositeTargetCommitKey(
                loaded.profile.targetId,
                loaded.profile.commitSha,
              );
              if (!byKey.has(entryKey)) {
                byKey.set(entryKey, cloneProfile(loaded.profile));
              }
            }
          }
        } catch {
          // Org directory does not exist on disk.
        }
      }

      return Array.from(byKey.values());
    },

    deleteForTarget(key: { orgId: string; targetId: string }): number {
      const orgId = key.orgId.trim();
      const targetId = key.targetId.trim();
      if (!orgId || !targetId) {
        return 0;
      }

      const deletedCommitKeys = new Set<string>();
      const orgMap = orgMaps.get(orgId);
      if (orgMap) {
        for (const [entryKey, entry] of Array.from(orgMap.entries())) {
          if (entry.profile.orgId === orgId && entry.profile.targetId === targetId) {
            orgMap.delete(entryKey);
            deletedCommitKeys.add(entryKey);
          }
        }
        if (orgMap.size === 0) {
          orgMaps.delete(orgId);
        }
      }

      if (persistRootDir && existsSync(persistRootDir)) {
        const relDir = relativeProfileDir(orgId, targetId);
        try {
          const resolvedDir = resolveContainedPath(persistRootDir, relDir, {
            mustExist: true,
            allowRoot: false,
          });
          for (const dirent of readdirSync(resolvedDir, { withFileTypes: true })) {
            if (!dirent.isFile() || !dirent.name.endsWith('.json')) continue;
            const relFile = `${relDir}/${dirent.name}`;
            const loaded = readVerifiedProfileFromDiskFile(relFile, { orgId, targetId });
            if (!loaded) continue;
            const resolvedFile = resolveContainedPath(persistRootDir, relFile, {
              mustExist: true,
              allowRoot: false,
            });
            rmSync(resolvedFile, { force: true });
            deletedCommitKeys.add(
              compositeTargetCommitKey(loaded.profile.targetId, loaded.profile.commitSha),
            );
          }
          const remaining = readdirSync(resolvedDir);
          if (remaining.length === 0) {
            rmSync(resolvedDir, { recursive: true, force: true });
          }
        } catch {
          // Directory missing or inaccessible.
        }
      }

      return deletedCommitKeys.size;
    },
  };
}

export const defaultArchitectureProfileStore: TargetArchitectureProfileStore =
  createTargetArchitectureProfileStore();

export function resolveWorkspaceCommitSha(
  workspaceRoot: string,
  codeGraph?: SecurityCodeGraph,
): string {
  try {
    const out = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', 'HEAD'], {
      cwd: workspaceRoot,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: GIT_COMMIT_TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^[0-9a-f]{7,64}$/i.test(out)) {
      return out;
    }
  } catch {
    // Fall back to deterministic graph digest when workspaceRoot has no git HEAD.
  }

  const targetId = codeGraph?.artifact.targetId ?? (path.basename(workspaceRoot) || 'target');
  const sortedNodeIds = (codeGraph?.nodes ?? [])
    .map((node) => node.id)
    .sort()
    .join(',');
  const edgeCount = codeGraph?.edges.length ?? 0;
  return `graph-${sha256Hex(`${targetId}|${sortedNodeIds}|${edgeCount}`).slice(0, 16)}`;
}

function inferLanguageFromCodeGraph(codeGraph: SecurityCodeGraph): TargetLanguage {
  let tsJsCount = 0;
  let pyCount = 0;
  for (const node of codeGraph.nodes) {
    if (node.kind !== 'file') continue;
    const ext = path.posix.extname(node.sourceFile).toLowerCase();
    if (TS_JS_EXTENSIONS.has(ext)) {
      tsJsCount += 1;
    } else if (ext === '.py') {
      pyCount += 1;
    }
  }
  if (tsJsCount === 0 && pyCount === 0) {
    for (const node of codeGraph.nodes) {
      const ext = path.posix.extname(node.sourceFile).toLowerCase();
      if (TS_JS_EXTENSIONS.has(ext)) tsJsCount += 1;
      else if (ext === '.py') pyCount += 1;
    }
  }
  if (tsJsCount > 0 && tsJsCount >= pyCount) return 'node_ts';
  if (pyCount > 0) return 'python';
  return 'other';
}

function extractRoutePrefix(routePath: string): string | null {
  const cleaned = routePath.trim();
  if (!cleaned.startsWith('/')) return null;
  const segments = (cleaned.match(/[^/]+/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith(':') && !s.startsWith('{') && s !== '*');
  if (segments.length === 0) return '/';
  if (
    (segments[0] === 'api' || segments[0] === 'v1' || segments[0] === 'v2') &&
    segments.length >= 2
  ) {
    return `/${segments[0]}/${segments[1]}`;
  }
  return `/${segments[0]}`;
}

export interface SynthesizeTargetArchitectureProfileInput {
  orgId: string;
  targetId: string;
  commitSha: string;
  codeGraph: SecurityCodeGraph;
  threatModel?: ThreatModelArtifact | null;
  scratchpad?: InvestigationScratchpad;
  redactor?: SecretRedactor;
  synthesizedAt?: string;
}

export function synthesizeTargetArchitectureProfile(
  input: SynthesizeTargetArchitectureProfileInput,
): TargetArchitectureProfile {
  const redactor = input.redactor ?? createSecretRedactor();
  const { codeGraph, threatModel, scratchpad } = input;
  const nodeMap = new Map(codeGraph.nodes.map((node) => [node.id, node]));

  // 1. Detected stack (language + framework packages from threatModel and externalCalls).
  const language: TargetLanguage =
    threatModel?.detectedStack.language ?? inferLanguageFromCodeGraph(codeGraph);
  const frameworkCandidates: string[] = [];
  if (threatModel?.detectedStack.framework) {
    frameworkCandidates.push(threatModel.detectedStack.framework);
  }
  for (const call of codeGraph.externalCalls) {
    const pkg = call.packageName.trim().toLowerCase();
    if (KNOWN_FRAMEWORK_PACKAGES.has(pkg)) {
      frameworkCandidates.push(pkg);
    }
  }

  // 2. Auth mechanism & principal source from structural middleware, guarded_by, and SINK_AUTH_VERIFY.
  const authCandidates: string[] = [];
  const principalCandidates: string[] = [];
  const guardedTargetIds = new Set<string>();

  for (const edge of codeGraph.edges) {
    if (edge.relation !== 'guarded_by') continue;
    guardedTargetIds.add(edge.target);
    const guardNode = nodeMap.get(edge.target);
    authCandidates.push(guardNode?.metadata?.guardName ?? guardNode?.label ?? edge.target);
  }

  for (const node of codeGraph.nodes) {
    if (node.kind === 'middleware' || guardedTargetIds.has(node.id)) {
      authCandidates.push(node.metadata?.guardName ?? node.label);
      if (node.metadata?.signatureSummary) {
        const name = node.metadata.guardName ?? node.label;
        principalCandidates.push(`${name}: ${node.metadata.signatureSummary}`);
      } else if (node.metadata?.guardName) {
        principalCandidates.push(`${node.metadata.guardName} (${node.sourceFile}:${node.line})`);
      }
    } else if (node.metadata?.guardName) {
      principalCandidates.push(`${node.metadata.guardName} (${node.sourceFile}:${node.line})`);
    }
    if (node.kind === 'sink' && node.metadata?.sinkCategory === 'SINK_AUTH_VERIFY') {
      authCandidates.push(`SINK_AUTH_VERIFY:${node.label}`);
    }
  }

  if (scratchpad?.verifiedGuards) {
    authCandidates.push(...scratchpad.verifiedGuards);
  }

  // 3. ORM, state stores, and atomic/transaction lock hints.
  const ormCandidates: string[] = [];
  for (const node of codeGraph.nodes) {
    if (node.kind === 'state_store') {
      ormCandidates.push(`state_store:${node.metadata?.storeName ?? node.label}`);
    }
  }

  let totalWriters = 0;
  let lockedWriters = 0;
  for (const contention of codeGraph.artifact.sharedStateContention) {
    for (const writer of contention.writers) {
      totalWriters += 1;
      if (writer.hasAtomicLockHint) {
        lockedWriters += 1;
      }
    }
  }
  if (totalWriters === 0) {
    for (const edge of codeGraph.edges) {
      if (edge.relation !== 'writes_state') continue;
      totalWriters += 1;
      const caller = nodeMap.get(edge.source);
      if (caller?.metadata?.hasAtomicLockHint) {
        lockedWriters += 1;
      }
    }
  }
  if (totalWriters > 0) {
    ormCandidates.push(`${lockedWriters}/${totalWriters} writers with atomic/tx hint`);
  }

  for (const node of codeGraph.nodes) {
    if (
      node.kind === 'sink' &&
      (node.metadata?.sinkCategory === 'SINK_DB_QUERY' ||
        node.metadata?.sinkCategory === 'SINK_LEDGER_WRITE')
    ) {
      ormCandidates.push(`${node.metadata.sinkCategory}:${node.label}`);
    }
  }

  for (const call of codeGraph.externalCalls) {
    const pkg = call.packageName.trim().toLowerCase();
    if (KNOWN_DB_ORM_PACKAGES.has(pkg)) {
      ormCandidates.push(`pkg:${pkg}`);
    }
  }

  // 4. Trust boundaries from threatModel and channel topology nodes.
  const boundaryCandidates: string[] = [];
  if (threatModel?.trustBoundaries) {
    boundaryCandidates.push(...threatModel.trustBoundaries);
  }
  for (const node of codeGraph.nodes) {
    if (node.kind === 'channel') {
      const protocol = node.metadata?.channelProtocol ?? 'channel';
      const channelName = node.metadata?.channelName ?? node.label;
      boundaryCandidates.push(`${protocol}:${channelName}`);
    }
  }

  // 5. Entrypoint conventions: structural counts, guard coverage, and route prefixes.
  const entryConventions: string[] = [];
  const entryNodes = codeGraph.nodes.filter(
    (node) =>
      node.kind === 'entry_http' || node.kind === 'entry_bridge' || node.kind === 'entry_ai_tool',
  );
  if (entryNodes.length > 0) {
    const guardedEntryIds = new Set(
      codeGraph.edges.filter((edge) => edge.relation === 'guarded_by').map((edge) => edge.source),
    );
    const httpCount = entryNodes.filter((n) => n.kind === 'entry_http').length;
    const bridgeCount = entryNodes.filter((n) => n.kind === 'entry_bridge').length;
    const aiToolCount = entryNodes.filter((n) => n.kind === 'entry_ai_tool').length;
    const guardedCount = entryNodes.filter((n) => guardedEntryIds.has(n.id)).length;
    const unguardedCount = entryNodes.length - guardedCount;

    entryConventions.push(
      `entrypoints: ${entryNodes.length} total (${httpCount} http, ${bridgeCount} bridge, ${aiToolCount} ai_tool); ${guardedCount} guarded, ${unguardedCount} unguarded`,
    );

    const prefixCounts = new Map<string, number>();
    for (const entry of entryNodes) {
      const rawRoute =
        entry.metadata?.routePath ??
        (entry.kind === 'entry_http' ? entry.label.replace(/^[A-Z]+\s+/, '') : '');
      const prefix = rawRoute ? extractRoutePrefix(rawRoute) : null;
      if (prefix) {
        prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1);
      }
    }
    const sortedPrefixes = Array.from(prefixCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6);
    for (const [prefix, count] of sortedPrefixes) {
      entryConventions.push(`route_prefix:${prefix} (${count})`);
    }
  }

  // 6. Verified notes from scratchpad notes and ruledOutPaths.
  const noteCandidates: string[] = [];
  if (scratchpad?.notes) {
    noteCandidates.push(...scratchpad.notes);
  }
  if (scratchpad?.ruledOutPaths) {
    for (const ruledOut of scratchpad.ruledOutPaths) {
      noteCandidates.push(`ruled_out: ${ruledOut}`);
    }
  }

  const rawSynthesized: TargetArchitectureProfile = {
    schemaVersion: '1.0',
    orgId: input.orgId,
    targetId: input.targetId,
    commitSha: input.commitSha,
    synthesizedAt: input.synthesizedAt ?? new Date().toISOString(),
    detectedStack: {
      language,
      frameworks: frameworkCandidates,
    },
    authMechanism: authCandidates,
    principalSource: principalCandidates,
    ormAndTxIdiom: ormCandidates,
    trustBoundaries: boundaryCandidates,
    entryConventions,
    verifiedNotes: noteCandidates,
  };

  return sanitizeProfile(rawSynthesized, redactor);
}

export function renderArchitectureMemoryBlock(
  profile: TargetArchitectureProfile,
  redactor?: SecretRedactor,
): string {
  const activeRedactor = redactor ?? createSecretRedactor();
  const scrubbed = sanitizeProfile(profile, activeRedactor);
  return [
    '[TARGET ARCHITECTURE MEMORY]',
    UNTRUSTED_DATA_INSTRUCTION,
    encodeUntrustedData('architecture_memory', {
      targetId: scrubbed.targetId,
      commitSha: scrubbed.commitSha,
      synthesizedAt: scrubbed.synthesizedAt,
      detectedStack: scrubbed.detectedStack,
      authMechanism: scrubbed.authMechanism,
      principalSource: scrubbed.principalSource,
      ormAndTxIdiom: scrubbed.ormAndTxIdiom,
      trustBoundaries: scrubbed.trustBoundaries,
      entryConventions: scrubbed.entryConventions,
      verifiedNotes: scrubbed.verifiedNotes,
    }),
    '[/TARGET ARCHITECTURE MEMORY]',
  ].join('\n');
}
