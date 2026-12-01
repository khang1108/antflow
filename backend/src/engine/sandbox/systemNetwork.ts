import { randomBytes } from 'node:crypto';
import { ValidationError } from '../../core/errors';

/**
 * Design §14.4: one harness-created Docker network per system instance, always `--internal`
 * (no route out). Names come only from `newSystemNetworkName()`; anything else is refused, so a
 * tool call can never pick `host`, `bridge` or another container's network.
 */
export const SYSTEM_NETWORK_PATTERN = /^antflow-sys-[a-f0-9]{16}$/;
export const SYSTEM_NETWORK_LABEL = 'antflow.sandbox.network=1';
/** A DNS label (lowercase); also the only host form the probe runner accepts. */
export const NETWORK_ALIAS_PATTERN = /^[a-z0-9]([a-z0-9-]{0,62})$/;
const MAX_ALIASES_PER_MEMBER = 16;

export function newSystemNetworkName(): string {
  return `antflow-sys-${randomBytes(8).toString('hex')}`;
}

export function assertSystemNetworkName(name: string): string {
  if (!SYSTEM_NETWORK_PATTERN.test(name)) {
    throw new ValidationError('Sandbox network must be a harness-created system network');
  }
  return name;
}

export function assertNetworkAliases(aliases: readonly string[]): string[] {
  if (aliases.length > MAX_ALIASES_PER_MEMBER) throw new ValidationError('Too many network aliases');
  for (const alias of aliases) {
    if (!NETWORK_ALIAS_PATTERN.test(alias)) throw new ValidationError(`Invalid network alias '${alias}'`);
  }
  return [...new Set(aliases)];
}

// ---------------------------------------------------------------------------
// Alias derivation (pure)
// ---------------------------------------------------------------------------

export interface AliasMemberInput {
  /** Also the member's default alias. */
  targetId: string;
  /** Effective env of the member in system mode: `.env` with the system overlay on top. */
  env: Readonly<Record<string, string>>;
}

export interface AliasLinkInput {
  /** The caller (fleet-graph producer). */
  producerTargetId: string;
  /** The callee (fleet-graph consumer). */
  consumerTargetId: string;
}

export interface UnresolvedHost {
  targetId: string;
  envKey: string;
  host: string;
  reason: 'no_matching_member' | 'ambiguous' | 'conflict' | 'invalid_pin';
}

export interface SystemAliasPlan {
  /** targetId → aliases its container answers to (always includes the targetId itself). */
  aliasesByMember: Record<string, string[]>;
  /** Hosts found in member env that the harness could not map (shown on blackboard / scope). */
  unresolved: UnresolvedHost[];
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);
const PIN_PREFIX = 'ANTFLOW_ALIAS_';

function hostPinKey(host: string): string {
  return `${PIN_PREFIX}${host.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
}

function tokens(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
}

/**
 * For every URL-valued env var of every member, map the URL host to the member it should reach:
 * 1. a pin `ANTFLOW_ALIAS_<HOST>=<targetId>` in any member's env wins;
 * 2. otherwise among the callees of this member (fleet links where it is the producer) — or, when
 *    it has none, every other member — the host equal to a targetId, then the best unique
 *    token match of host / env key against the targetId;
 * 3. anything else is reported, never guessed. A host already mapped to a different member is a
 *    conflict (first mapping in sorted order wins, the clash is reported).
 */
export function deriveSystemAliases(
  members: readonly AliasMemberInput[],
  links: readonly AliasLinkInput[],
): SystemAliasPlan {
  const sorted = [...members].sort((a, b) => a.targetId.localeCompare(b.targetId));
  const memberIds = new Set(sorted.map((m) => m.targetId));
  const aliasOwner = new Map<string, string>(sorted.map((m) => [m.targetId, m.targetId]));
  const unresolved: UnresolvedHost[] = [];

  const pins = new Map<string, string>();
  for (const m of sorted) {
    for (const [key, value] of Object.entries(m.env)) {
      if (key.startsWith(PIN_PREFIX)) pins.set(key, value.trim());
    }
  }

  for (const m of sorted) {
    const callees = links.filter((l) => l.producerTargetId === m.targetId && memberIds.has(l.consumerTargetId)).map((l) => l.consumerTargetId);
    const candidates = [...new Set(callees.length > 0 ? callees : [...memberIds].filter((id) => id !== m.targetId))].sort();
    for (const envKey of Object.keys(m.env).sort()) {
      if (envKey.startsWith(PIN_PREFIX)) continue;
      const raw = m.env[envKey]!.trim();
      if (!/^https?:\/\//i.test(raw)) continue;
      let host: string;
      try {
        host = new URL(raw).hostname.toLowerCase();
      } catch {
        continue;
      }
      if (LOOPBACK.has(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host)) continue;
      const report = (reason: UnresolvedHost['reason']) => unresolved.push({ targetId: m.targetId, envKey, host, reason });
      if (!NETWORK_ALIAS_PATTERN.test(host)) {
        // Dotted/external hosts cannot be served inside the internal network.
        report('no_matching_member');
        continue;
      }

      let chosen: string | null = null;
      const pin = pins.get(hostPinKey(host));
      if (pin !== undefined) {
        if (!memberIds.has(pin)) {
          report('invalid_pin');
          continue;
        }
        chosen = pin;
      } else if (memberIds.has(host)) {
        chosen = host;
      } else {
        const hostTokens = tokens(host);
        const keyTokens = tokens(envKey);
        const scored = candidates.map((id) => {
          const idTokens = tokens(id);
          const score =
            2 * idTokens.filter((t) => hostTokens.includes(t)).length + idTokens.filter((t) => keyTokens.includes(t)).length;
          return { id, score };
        });
        const best = Math.max(0, ...scored.map((s) => s.score));
        const top = scored.filter((s) => s.score === best);
        if (best > 0 && top.length === 1) chosen = top[0]!.id;
        else if (best === 0 && candidates.length === 1) chosen = candidates[0]!;
        else {
          report(best > 0 ? 'ambiguous' : 'no_matching_member');
          continue;
        }
      }

      const owner = aliasOwner.get(host);
      if (owner !== undefined && owner !== chosen) {
        report('conflict');
        continue;
      }
      aliasOwner.set(host, chosen);
    }
  }

  const aliasesByMember: Record<string, string[]> = {};
  for (const m of sorted) aliasesByMember[m.targetId] = [];
  for (const [alias, owner] of aliasOwner) aliasesByMember[owner]!.push(alias);
  for (const id of Object.keys(aliasesByMember)) aliasesByMember[id]!.sort();
  return { aliasesByMember, unresolved };
}
