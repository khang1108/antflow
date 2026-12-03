import type { EnvironmentPlanDto } from '@/shared/api/security/environmentTypes';

export interface YamlDiffLine {
  kind: 'context' | 'added' | 'removed';
  text: string;
}

function normalizeYamlLines(yaml: string): string[] {
  const lines = yaml.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function pushRange(
  out: YamlDiffLine[],
  lines: readonly string[],
  start: number,
  end: number,
  kind: YamlDiffLine['kind'],
): void {
  for (let i = start; i < end; i += 1) {
    const text = lines[i];
    if (text !== undefined) {
      out.push({ kind, text });
    }
  }
}

export function computeYamlDiff(beforeYaml: string, afterYaml: string): YamlDiffLine[] {
  const before = normalizeYamlLines(beforeYaml);
  const after = normalizeYamlLines(afterYaml);

  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const out: YamlDiffLine[] = [];
  pushRange(out, before, 0, prefix, 'context');

  const beforeMid = before.slice(prefix, before.length - suffix);
  const afterMid = after.slice(prefix, after.length - suffix);
  const m = beforeMid.length;
  const n = afterMid.length;

  if (m > 0 || n > 0) {
    const cols = n + 1;
    const dp = new Int32Array((m + 1) * cols);

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i * cols + j] =
          beforeMid[i] === afterMid[j]
            ? (dp[(i + 1) * cols + (j + 1)] ?? 0) + 1
            : Math.max(dp[(i + 1) * cols + j] ?? 0, dp[i * cols + (j + 1)] ?? 0);
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      const bLine = beforeMid[i];
      const aLine = afterMid[j];
      if (bLine === undefined || aLine === undefined) break;

      if (bLine === aLine) {
        out.push({ kind: 'context', text: bLine });
        i += 1;
        j += 1;
      } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + (j + 1)] ?? 0)) {
        out.push({ kind: 'removed', text: bLine });
        i += 1;
      } else {
        out.push({ kind: 'added', text: aLine });
        j += 1;
      }
    }

    pushRange(out, beforeMid, i, m, 'removed');
    pushRange(out, afterMid, j, n, 'added');
  }

  pushRange(out, before, before.length - suffix, before.length, 'context');
  return out;
}

export function formatAllowScriptsNotice(allowScripts: readonly string[]): string | null {
  return allowScripts.length > 0 ? `Runs install scripts of: ${allowScripts.join(', ')}` : null;
}

export function buildProposedLiteralEnvLines(
  plan: EnvironmentPlanDto,
  existingEnvKeys: readonly string[],
): string {
  const existing = new Set(existingEnvKeys);
  return plan.env
    .filter(
      (entry) =>
        entry.value !== undefined && entry.from === undefined && !existing.has(entry.name),
    )
    .map((entry) => `${entry.name}=${entry.value ?? ''}`)
    .join('\n');
}
