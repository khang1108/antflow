import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import { tool } from 'ai';
import { z } from 'zod';
import { LocalProcessSandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import {
  DEFAULT_BENCH_CACHE_DIR,
  extractTarGzSafe,
  initSecBenchWorktree,
  loadAllBenchmarkCorpora,
} from './datasetFetcher';
import { mcnemarExactPValue, pairedDeltaPercent, summarizeNumbers, wilsonInterval } from './stats';
import { runV1UnconstrainedLoop } from './v1BaselineHarness';

describe('A/B Benchmark v2 infrastructure (stats, zip-slip guard, v1 baseline harness)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('computes accurate 95% Wilson score confidence intervals and exact two-sided McNemar p-values', () => {
    const perfect = wilsonInterval(20, 20);
    expect(perfect.rate).toBe(1);
    expect(perfect.high).toBe(1);
    expect(perfect.low).toBeGreaterThan(0.8);

    const zero = wilsonInterval(0, 20);
    expect(zero.rate).toBe(0);
    expect(zero.low).toBe(0);
    expect(zero.high).toBeLessThan(0.2);

    // 0 discordant v1-only vs 10 discordant v2-only -> exact p = 2 * (0.5^10) = 0.001953125
    expect(mcnemarExactPValue(0, 10)).toBeCloseTo(0.00195313, 6);
    expect(mcnemarExactPValue(5, 5)).toBe(1);
    expect(mcnemarExactPValue(0, 0)).toBe(1);

    const num = summarizeNumbers([10, 20, 30, 40, 100]);
    expect(num.mean).toBe(40);
    expect(num.median).toBe(30);
    expect(num.p95).toBe(100);
    expect(pairedDeltaPercent(100, 40)).toBe(-60);
  });

  it('rejects Zip-Slip path traversal members inside .tgz archives before extraction', () => {
    const td = mkdtempSync(path.join(tmpdir(), 'ab-zipslip-'));
    tempDirs.push(td);
    const badTar = path.join(td, 'evil.tar.gz');
    const dest = path.join(td, 'out');
    execFileSync('python3', [
      '-c',
      `import io, tarfile, sys
with tarfile.open(sys.argv[1], 'w:gz') as tf:
  info = tarfile.TarInfo('../escape.txt')
  data = b'evil'
  info.size = len(data)
  tf.addfile(info, io.BytesIO(data))`,
      badTar,
    ]);

    expect(() => extractTarGzSafe(badTar, dest)).toThrow(/Unsafe Zip-Slip path/);
  });

  it('runs faithful v1 unconstrained loop capturing tool calls, token counts, and empty silence detection', async () => {
    let submitted: unknown = null;
    const model = new MockLanguageModelV3({
      doGenerate: [
        {
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc1',
              toolName: 'submit',
              input: JSON.stringify({ ok: true }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage: {
            inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 18, text: 18, reasoning: 0 },
          },
          warnings: [],
        },
        {
          content: [{ type: 'text', text: 'Done' }],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: {
            inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 5, text: 5, reasoning: 0 },
          },
          warnings: [],
        },
      ],
    });

    const res = await runV1UnconstrainedLoop({
      model,
      instructions: 'Do task',
      prompt: 'Go',
      maxSteps: 4,
      tools: {
        submit: tool({
          description: 'submit',
          inputSchema: z.object({ ok: z.boolean() }),
          execute: async (inp) => {
            submitted = inp;
            return inp;
          },
        }),
      },
      extractOutput: () => submitted,
    });

    expect(res.output).toEqual({ ok: true });
    expect(res.totalInputTokens).toBe(160);
    expect(res.totalOutputTokens).toBe(23);
    expect(res.hadEmptySilence).toBe(false);
  });

  it('verifies unpatched SecBench.js package reproduces live exploit against isolated tarball when cache exists', async () => {
    const fs = await import('node:fs');
    const secZip = path.join(DEFAULT_BENCH_CACHE_DIR, 'secbench/tarballs/controlled-merge_1.0.0.tgz');
    if (!fs.existsSync(secZip)) {
      return;
    }
    const corpora = await loadAllBenchmarkCorpora();
    const target = corpora.secBenchCases.find((c) => c.id === 'secbench-controlled-merge')!;
    const td = mkdtempSync(path.join(tmpdir(), 'ab-sec-repro-'));
    tempDirs.push(td);
    const wt = initSecBenchWorktree(target, td);
    const evalDir = mkdtempSync(path.join(tmpdir(), 'ab-sec-eval-'));
    tempDirs.push(evalDir);
    const scripts = target.createEvalRunnerScript(wt, evalDir);
    const runnerPath = path.join(evalDir, 'orig.cjs');
    writeFileSync(runnerPath, scripts.origCode, 'utf8');
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 8_000 });
    const runRes = await sandbox.run({ command: ['node', runnerPath], hostWorkdir: evalDir });
    expect(runRes.exitCode).toBe(0);
  });
});
