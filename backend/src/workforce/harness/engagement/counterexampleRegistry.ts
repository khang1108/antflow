import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';

export type CounterexampleFailureKind =
  | 'syntax_or_apply'
  | 'local_verify_failed'
  | 'original_not_blocked'
  | 'bypassed_by_variant'
  | 'trust_gate_rejected'
  | 'duplicate_diff';

export interface CounterexampleEntry {
  round: number;
  diffSha256: string;
  changedFiles: string[];
  strategy: string;
  failureKind: CounterexampleFailureKind;
  summary: string;
  failedGateIds?: string[];
}

export interface SanitizedCounterexample {
  round: number;
  diffSha256: string;
  changedFiles: string[];
  failureKind: CounterexampleFailureKind;
  summary: string;
  failedGateIds?: string[];
}

const DEFAULT_REDACTOR = createSecretRedactor();
const ORACLE_FRAGMENT_KEYS = ['"probes"', '"responseProbes"', '"jsonPath"', '"scriptSha256"'];
const MAX_SUMMARY_CHARS = 500;

function stripOracleJsonObjects(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] !== '{') {
      out += input[i];
      i += 1;
      continue;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = i; j < input.length; j += 1) {
      const ch = input[j]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end !== -1) {
      const candidate = input.slice(i, end + 1);
      if (ORACLE_FRAGMENT_KEYS.some((key) => candidate.includes(key))) {
        out += '[redacted-oracle]';
        i = end + 1;
        continue;
      }
    }
    out += input[i];
    i += 1;
  }
  return out;
}

export function sanitizeCounterexampleSummary(
  summary: string,
  extraForbiddenLiterals: readonly string[] = [],
): string {
  let text = DEFAULT_REDACTOR.redact(summary);
  text = stripOracleJsonObjects(text);
  for (const literal of extraForbiddenLiterals) {
    if (literal.length >= 3) {
      text = text.split(literal).join('[redacted]');
    }
  }
  text = text
    .replace(/\bscriptSha256\s*[:=]\s*\S+/gi, 'scriptSha256=[redacted]')
    .replace(/\b[a-f0-9]{64}\b/gi, '[redacted-sha256]')
    .replace(/\bred-[A-Za-z0-9_-]+\b/gi, '[redacted-variant]')
    .replace(/\b[A-Za-z0-9]+-(?:held|public)-[A-Za-z0-9_-]+\b/gi, '[redacted-variant]')
    .replace(/\bheld[-_ ]?out\b/gi, '[redacted]')
    .replace(/\/debug\/[^\s"',;)]+/gi, '[redacted-path]');
  return text.slice(0, MAX_SUMMARY_CHARS);
}

function cloneEntry(entry: CounterexampleEntry): CounterexampleEntry {
  return {
    round: entry.round,
    diffSha256: entry.diffSha256,
    changedFiles: [...entry.changedFiles],
    strategy: entry.strategy,
    failureKind: entry.failureKind,
    summary: entry.summary,
    ...(entry.failedGateIds ? { failedGateIds: [...entry.failedGateIds] } : {}),
  };
}

export function sanitizeCounterexampleForBlue(
  entry: Pick<CounterexampleEntry, 'round' | 'diffSha256' | 'changedFiles' | 'failureKind' | 'summary' | 'failedGateIds'>,
  extraForbiddenLiterals: readonly string[] = [],
): SanitizedCounterexample {
  return {
    round: entry.round,
    diffSha256: entry.diffSha256,
    changedFiles: [...entry.changedFiles],
    failureKind: entry.failureKind,
    summary: sanitizeCounterexampleSummary(entry.summary, extraForbiddenLiterals),
    ...(entry.failedGateIds ? { failedGateIds: [...entry.failedGateIds] } : {}),
  };
}

export class CounterexampleRegistry {
  private readonly records: CounterexampleEntry[] = [];
  private readonly diffShas = new Set<string>();

  record(entry: CounterexampleEntry): CounterexampleEntry {
    const stored = cloneEntry(entry);
    this.records.push(stored);
    if (stored.diffSha256) {
      this.diffShas.add(stored.diffSha256);
    }
    return cloneEntry(stored);
  }

  hasAttemptedDiff(diffSha256: string): boolean {
    return this.diffShas.has(diffSha256);
  }

  entries(): readonly CounterexampleEntry[] {
    return this.records.map(cloneEntry);
  }

  forBlue(extraForbiddenLiterals: readonly string[] = []): SanitizedCounterexample[] {
    return this.records.map((entry) => sanitizeCounterexampleForBlue(entry, extraForbiddenLiterals));
  }
}
