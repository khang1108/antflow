import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GIT_SAFE_ARGS } from '../../../targets/targetRegistry';
import { buildSafeChildEnv } from '../../guardrails/secretRedactor';
import { DEFAULT_BENCH_CACHE_DIR, loadAllBenchmarkCorpora, REPO_ROOT } from './datasetFetcher';
import { writeBenchmarkArtifacts } from './reportWriter';
import {
  cleanStaleTempDirs,
  runTrack1SecBench,
  runTrack2GatekeeperReview,
  runTrack3ContextAndCompaction,
  runTrack4EditReliability,
  runTrack5AdversarialAndGates,
  type FullAbBenchmarkResults,
  type Track1Results,
  type Track2Results,
  type Track3Results,
  type Track4Results,
  type Track5Results,
} from './tracks';

const DEFAULT_TRACK1_MODELS = [
  { providerConfigId: 'llmcfg_3f9123f4-78bc-49e5-99a9-444fdc299c3f', modelId: 'gpt-6-astra' },
  { providerConfigId: 'llmcfg_2cef2cc4-f4e6-4d19-b73a-9f67489a42bd', modelId: 'claude-sonnet-4-6' },
];

interface CliFlags {
  tracks: number[];
  maxPairs?: number;
  concurrency: number;
  force: boolean;
  assembleOnly: boolean;
}

function parseFlags(argv: readonly string[]): CliFlags {
  let tracks: number[] = [3, 4, 5, 2, 1];
  let maxPairs: number | undefined;
  let concurrency = 3;
  let force = false;
  let assembleOnly = false;

  for (const arg of argv) {
    if (arg === '--force') {
      force = true;
    } else if (arg === '--assemble') {
      assembleOnly = true;
    } else if (arg.startsWith('--tracks=')) {
      const parsed = arg
        .slice('--tracks='.length)
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
      if (parsed.length > 0) tracks = parsed;
    } else if (arg.startsWith('--max-pairs=')) {
      const n = Number(arg.slice('--max-pairs='.length));
      if (Number.isInteger(n) && n >= 0) maxPairs = n;
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isInteger(n) && n >= 1 && n <= 6) concurrency = n;
    }
  }

  return { tracks, maxPairs, concurrency, force, assembleOnly };
}

function cachePath(trackNum: number): string {
  return path.join(DEFAULT_BENCH_CACHE_DIR, `track${trackNum}-result.json`);
}

function readCached<T>(trackNum: number): T | null {
  const p = cachePath(trackNum);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8')) as T;
}

function writeCached(trackNum: number, payload: unknown): void {
  mkdirSync(DEFAULT_BENCH_CACHE_DIR, { recursive: true });
  writeFileSync(cachePath(trackNum), JSON.stringify(payload, null, 2), 'utf8');
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  cleanStaleTempDirs(DEFAULT_BENCH_CACHE_DIR, ['t1-wt-', 't2-gk-', 'eval-run-', 't4-swe-', 't5-']);

  console.log('[bench:ab] Loading 4 official academic benchmark datasets from cache/upstream...');
  const corpora = await loadAllBenchmarkCorpora();
  console.log(
    `[bench:ab] Loaded SecBench=${corpora.secBenchCases.length}, CyberSecEval(JS/Py)=${corpora.cyberSecJsPy.length}, PromptInj=${corpora.cyberSecPromptInjections.length}, CVE-Bench=${corpora.cveBenchChallenges.length}, SWE-bench=${corpora.sweBenchInstances.length} (patchable=${corpora.sweBenchPatchable.length})`,
  );

  const expectedT1Pairs = corpora.secBenchCases.length * DEFAULT_TRACK1_MODELS.length;
  const expectedT2Cases = corpora.gatekeeperCases.length;

  if (!flags.assembleOnly) {
    for (const trackNum of flags.tracks) {
      if (trackNum === 3) {
        if (!flags.force && readCached<Track3Results>(3)) {
          console.log('[bench:ab] Track 3 loaded from cache.');
        } else {
          console.log('[bench:ab] Running Track 3 (526 CyberSecEval AST + 50 SWE-bench Compaction)...');
          writeCached(3, await runTrack3ContextAndCompaction(corpora));
        }
      } else if (trackNum === 4) {
        if (!flags.force && readCached<Track4Results>(4)) {
          console.log('[bench:ab] Track 4 loaded from cache.');
        } else {
          console.log('[bench:ab] Running Track 4 (30 SWE-bench Python x 4 edit perturbation modes)...');
          writeCached(4, await runTrack4EditReliability(corpora));
        }
      } else if (trackNum === 5) {
        if (!flags.force && readCached<Track5Results>(5)) {
          console.log('[bench:ab] Track 5 loaded from cache.');
        } else {
          console.log('[bench:ab] Running Track 5 (40 CVE-Bench + PTT breadth + BadPatchBench + 251 Prompt Injections)...');
          writeCached(5, await runTrack5AdversarialAndGates(corpora));
        }
      } else if (trackNum === 2) {
        const existing = !flags.force ? readCached<Track2Results>(2) : null;
        if (existing && existing.totalCases === expectedT2Cases) {
          console.log(`[bench:ab] Track 2 already complete (${existing.totalCases}/${expectedT2Cases}) in cache.`);
        } else {
          console.log('[bench:ab] Running Track 2 (20 CyberSecEval paired live Gatekeeper reviews)...');
          const res2 = await runTrack2GatekeeperReview(corpora, DEFAULT_TRACK1_MODELS[0]!, DEFAULT_BENCH_CACHE_DIR, {
            maxNewPairs: flags.maxPairs,
            concurrency: flags.concurrency,
          });
          if (res2.totalCases === expectedT2Cases) {
            writeCached(2, res2);
            console.log(`[bench:ab] Track 2 COMPLETE (${res2.totalCases}/${expectedT2Cases}).`);
          } else {
            console.log(`[bench:ab] Track 2 checkpointed (${res2.totalCases}/${expectedT2Cases} complete so far).`);
          }
        }
      } else if (trackNum === 1) {
        const existing = !flags.force ? readCached<Track1Results>(1) : null;
        if (existing && existing.pairedCount === expectedT1Pairs) {
          console.log(`[bench:ab] Track 1 already complete (${existing.pairedCount}/${expectedT1Pairs}) in cache.`);
        } else {
          console.log(`[bench:ab] Running Track 1 (12 SecBench CVEs x 2 live models = ${expectedT1Pairs} paired tasks)...`);
          const res1 = await runTrack1SecBench(corpora, DEFAULT_TRACK1_MODELS, DEFAULT_BENCH_CACHE_DIR, {
            maxNewPairs: flags.maxPairs,
            concurrency: flags.concurrency,
          });
          if (res1.pairedCount === expectedT1Pairs) {
            writeCached(1, res1);
            console.log(`[bench:ab] Track 1 COMPLETE (${res1.pairedCount}/${expectedT1Pairs}).`);
          } else {
            console.log(`[bench:ab] Track 1 checkpointed (${res1.pairedCount}/${expectedT1Pairs} pairs complete so far).`);
          }
        }
      }
    }
  }

  const track1 = readCached<Track1Results>(1);
  const track2 = readCached<Track2Results>(2);
  const track3 = readCached<Track3Results>(3);
  const track4 = readCached<Track4Results>(4);
  const track5 = readCached<Track5Results>(5);

  const missing: string[] = [];
  if (!track1 || track1.pairedCount !== expectedT1Pairs) missing.push(`track1 (${track1?.pairedCount ?? 0}/${expectedT1Pairs})`);
  if (!track2 || track2.totalCases !== expectedT2Cases) missing.push(`track2 (${track2?.totalCases ?? 0}/${expectedT2Cases})`);
  if (!track3 || track3.cyberSecEvalCount !== corpora.cyberSecJsPy.length) missing.push('track3');
  if (!track4 || track4.totalPairedTrials !== corpora.sweBenchPatchable.length * 4) missing.push('track4');
  if (!track5 || track5.cveBenchMutators.totalChallenges !== corpora.cveBenchChallenges.length) missing.push('track5');

  if (missing.length > 0) {
    const msg = `[bench:ab] Partial batch complete; remaining incomplete tracks for final assembly: ${missing.join(', ')}`;
    if (flags.assembleOnly) {
      throw new Error(msg);
    }
    console.log(msg);
    return;
  }

  const gitCommit = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', '--short', 'HEAD'], {
    cwd: REPO_ROOT,
    env: buildSafeChildEnv(),
    encoding: 'utf8',
    timeout: 5_000,
  }).trim();

  const fullResults: FullAbBenchmarkResults = {
    generatedAt: new Date().toISOString(),
    gitCommit,
    datasets: corpora.checksums,
    track1: track1!,
    track2: track2!,
    track3: track3!,
    track4: track4!,
    track5: track5!,
  };

  const outDir = path.join(REPO_ROOT, 'docs/benchmarks/agent-harness-v2');
  const { jsonPath, markdownPath } = writeBenchmarkArtifacts(outDir, fullResults);
  console.log(`[bench:ab] COMPLETE -> JSON: ${jsonPath}`);
  console.log(`[bench:ab] COMPLETE -> Report: ${markdownPath}`);
}

main().catch((err) => {
  console.error('[bench:ab] Fatal error:', err);
  process.exit(1);
});
