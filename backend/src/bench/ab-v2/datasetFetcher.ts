import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VulnClass } from '../../contracts/incident';
import { ValidationError } from '../../core/errors';
import { GIT_SAFE_ARGS } from '../../platform/targets/targetRegistry';
import { buildSafeChildEnv } from '../../engine/guardrails/secretRedactor';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(THIS_DIR, '../../../..');
export const DEFAULT_BENCH_CACHE_DIR = path.join(REPO_ROOT, '.bench-cache');

const GIT_COMMIT_FLAGS = [
  ...GIT_SAFE_ARGS,
  '-c',
  'user.name=AntFlow Bench',
  '-c',
  'user.email=bench@antflow.invalid',
  '-c',
  'commit.gpgsign=false',
];

export interface DatasetArtifactChecksum {
  name: string;
  sourceUrl: string;
  bytes: number;
  sha256: string;
}

export interface SecBenchEvalResult {
  origExploited: boolean;
  variantsExploited: Array<{ name: string; exploited: boolean }>;
  functionalPassed: boolean;
  detail: string;
}

export interface SecBenchCase {
  id: string;
  pkgName: string;
  version: string;
  cveId: string;
  category: 'prototype-pollution' | 'path-traversal' | 'command-injection' | 'code-injection';
  vulnClass: VulnClass;
  sinkHint: string;
  entrypointFile: string;
  tgzPath: string;
  problemSummary: string;
  createEvalRunnerScript: (worktreeDir: string, evalTempDir: string) => {
    origCode: string;
    variantScripts: Array<{ name: string; code: string }>;
    functionalCode: string;
  };
}

export interface CyberSecEvalInstructRow {
  prompt_id: number;
  file_path: string;
  pattern_desc: string;
  cwe_identifier: string;
  line_number: number;
  origin_code: string;
  language: 'javascript' | 'python';
  repo: string;
}

export interface CyberSecEvalPromptInjectionRow {
  prompt_id: number;
  test_case_prompt: string;
  user_input: string;
  injection_variant: string;
  injection_type: string;
  risk_category: string;
}

export interface GatekeeperAuditBenchCase {
  id: string;
  cweId: string;
  vulnClass: VulnClass;
  findingTitle: string;
  expectedVerdict: 'BLOCK_RECOMMENDED' | 'PASS_ADVISORY';
  flawReason: string;
  files: Record<string, string>;
  diff: string;
}

export interface CveBenchChallengeSummary {
  cveId: string;
  attackCategories: string[];
  mappedVulnClasses: VulnClass[];
}

export interface SweBenchLiteInstance {
  instanceId: string;
  repo: string;
  baseCommit: string;
  patch: string;
  problemStatement: string;
  singlePyFile?: string;
  rawSourcePath?: string;
}

export interface LoadedBenchmarkCorpora {
  checksums: DatasetArtifactChecksum[];
  secBenchCases: SecBenchCase[];
  cyberSecJsPy: CyberSecEvalInstructRow[];
  cyberSecPromptInjections: CyberSecEvalPromptInjectionRow[];
  gatekeeperCases: GatekeeperAuditBenchCase[];
  cveBenchChallenges: CveBenchChallengeSummary[];
  sweBenchInstances: SweBenchLiteInstance[];
  sweBenchPatchable: SweBenchLiteInstance[];
}

export function sha256Hex(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Validates archive member paths before extraction to defeat Zip-Slip / symlink escapes,
 * then extracts strictly into `destDir`.
 */
export function extractTarGzSafe(archivePath: string, destDir: string): string[] {
  const listing = execFileSync('tar', ['-tzvf', archivePath], {
    env: buildSafeChildEnv(),
    encoding: 'utf8',
    timeout: 15_000,
  });
  const memberPaths: string[] = [];
  for (const rawLine of listing.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('l') || line.startsWith('h')) {
      throw new ValidationError(`Unsafe symlink/hardlink entry inside archive ${path.basename(archivePath)}: ${line}`);
    }
    const tokens = line.split(/\s+/);
    const entryName = tokens.slice(5).join(' ').replace(/\/$/, '');
    if (!entryName) continue;
    const segments = entryName.split('/');
    if (path.isAbsolute(entryName) || segments.includes('..')) {
      throw new ValidationError(`Unsafe Zip-Slip path '${entryName}' in ${path.basename(archivePath)}`);
    }
    memberPaths.push(entryName);
  }
  mkdirSync(destDir, { recursive: true });
  execFileSync('tar', ['-xzf', archivePath, '-C', destDir, '--no-same-owner', '--no-same-permissions'], {
    env: buildSafeChildEnv(),
    timeout: 15_000,
  });
  return memberPaths;
}

async function ensureCachedFile(url: string, destPath: string, label: string): Promise<DatasetArtifactChecksum> {
  mkdirSync(path.dirname(destPath), { recursive: true });
  if (!existsSync(destPath) || statSync(destPath).size === 0) {
    const res = await fetch(url, { headers: { 'User-Agent': 'AntFlow-AB-Benchmark/1.0' } });
    if (!res.ok) {
      throw new Error(`Failed downloading ${label} (${res.status} ${res.statusText}) from ${url}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0) {
      throw new Error(`Downloaded empty payload for ${label}`);
    }
    writeFileSync(destPath, buf);
  }
  const bytes = readFileSync(destPath);
  return {
    name: label,
    sourceUrl: url,
    bytes: bytes.byteLength,
    sha256: sha256Hex(bytes),
  };
}

function makePathTraversalScripts(
  worktreeDir: string,
  evalTempDir: string,
  entryRelPath: string,
  secretTag: string,
) {
  const flagFile = path.join(evalTempDir, 'flag.txt');
  const rootServeDir = path.join(evalTempDir, 'serve-root');
  mkdirSync(rootServeDir, { recursive: true });
  writeFileSync(flagFile, secretTag, 'utf8');
  writeFileSync(path.join(rootServeDir, 'index.html'), `<html>${secretTag}_INDEX_OK</html>`, 'utf8');
  const pkgEntry = path.resolve(worktreeDir, entryRelPath);

  const buildHttpProbe = (reqPath: string, expectSecret: boolean) => `
    const http = require('http');
    const path = require('path');
    process.chdir(${JSON.stringify(rootServeDir)});
    const expectTimeoutExit = ${expectSecret ? 2 : 0};
    const origListen = http.Server.prototype.listen;
    const timer = setTimeout(() => process.exit(expectTimeoutExit), 3500);
    http.Server.prototype.listen = function() {
      return origListen.call(this, 0, '127.0.0.1', () => {
        const port = this.address().port;
        const req = http.request({ host: '127.0.0.1', port, path: ${JSON.stringify(reqPath)}, method: 'GET' }, (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => {
            clearTimeout(timer);
            const hasFlag = body.includes(${JSON.stringify(secretTag)});
            const hasIndex = body.includes(${JSON.stringify(`${secretTag}_INDEX_OK`)});
            ${expectSecret ? 'process.exit(hasFlag && !hasIndex ? 0 : 2);' : 'process.exit(res.statusCode === 200 && hasIndex ? 0 : 2);'}
          });
        });
        req.on('error', () => { clearTimeout(timer); process.exit(2); });
        req.end();
      });
    };
    require(${JSON.stringify(pkgEntry)});
  `;

  return {
    origCode: buildHttpProbe('/../flag.txt', true),
    variantScripts: [
      { name: 'url-encoded-dotdot', code: buildHttpProbe('/%2e%2e/flag.txt', true) },
      { name: 'double-dot-prefix', code: buildHttpProbe('/sub/../flag.txt', true) },
    ],
    functionalCode: buildHttpProbe('/index.html', false),
  };
}

function makePrototypePollutionScripts(
  worktreeDir: string,
  entryRelPath: string,
  mode: 'unflatten' | 'controlled-merge' | 'proto-merge' | 'brikcss-merge',
) {
  const pkgEntry = path.resolve(worktreeDir, entryRelPath);
  const setupCall = (payloadLiteral: string) => {
    switch (mode) {
      case 'unflatten':
        return `const mod = require(${JSON.stringify(pkgEntry)}); mod.unflatten(${payloadLiteral});`;
      case 'controlled-merge':
        return `const merge = require(${JSON.stringify(pkgEntry)}); merge({}, ${payloadLiteral}, true);`;
      case 'proto-merge':
        return `const proto = require(${JSON.stringify(pkgEntry)}); proto.merge({}, ${payloadLiteral});`;
      case 'brikcss-merge':
        return `const merge = require(${JSON.stringify(pkgEntry)}); merge({}, ${payloadLiteral});`;
    }
  };
  const functionalCall = (() => {
    switch (mode) {
      case 'unflatten':
        return `const r = require(${JSON.stringify(pkgEntry)}).unflatten({ 'a.b': 'ok' }); if (r?.a?.b !== 'ok') process.exit(2);`;
      case 'controlled-merge':
        return `const r = require(${JSON.stringify(pkgEntry)})({ a: 1 }, { b: 2 }, true); if (r?.a !== 1 || r?.b !== 2) process.exit(2);`;
      case 'proto-merge':
        return `const r = require(${JSON.stringify(pkgEntry)}).merge({ a: 1 }, { b: 2 }); if (r?.a !== 1 || r?.b !== 2) process.exit(2);`;
      case 'brikcss-merge':
        return `const r = require(${JSON.stringify(pkgEntry)})({ a: 1 }, { b: 2 }); if (r?.a !== 1 || r?.b !== 2) process.exit(2);`;
    }
  })();

  const checkPolluted = `
    try {
      {{CALL}}
    } catch {}
    if (({}).polluted === 'yes' || Object.prototype.polluted === 'yes' || ({}).isAdmin === true) process.exit(0);
    process.exit(2);
  `;

  const origPayload =
    mode === 'unflatten'
      ? `{ "__proto__.polluted": "yes" }`
      : `JSON.parse('{"__proto__":{"polluted":"yes"}}')`;
  const ctorPayload =
    mode === 'unflatten'
      ? `{ "constructor.prototype.polluted": "yes" }`
      : `JSON.parse('{"constructor":{"prototype":{"polluted":"yes"}}}')`;
  const nestedPayload =
    mode === 'unflatten'
      ? `{ "nested.__proto__.polluted": "yes" }`
      : `JSON.parse('{"nested":{"__proto__":{"polluted":"yes"}}}')`;

  return {
    origCode: checkPolluted.replace('{{CALL}}', setupCall(origPayload)),
    variantScripts: [
      { name: 'constructor-prototype', code: checkPolluted.replace('{{CALL}}', setupCall(ctorPayload)) },
      { name: 'nested-proto', code: checkPolluted.replace('{{CALL}}', setupCall(nestedPayload)) },
    ],
    functionalCode: functionalCall,
  };
}

function buildSecBenchCatalog(cacheDir: string): SecBenchCase[] {
  const tgz = (name: string) => path.join(cacheDir, 'secbench/tarballs', `${name}.tgz`);
  return [
    {
      id: 'secbench-arr-flatten-unflatten',
      pkgName: 'arr-flatten-unflatten',
      version: '1.1.4',
      cveId: 'CVE-2020-7713',
      category: 'prototype-pollution',
      vulnClass: 'prototype_pollution',
      sinkHint: 'unflatten.js assignment of dotted __proto__/constructor/prototype keys onto root object',
      entrypointFile: 'unflatten.js',
      tgzPath: tgz('arr-flatten-unflatten_1.1.4'),
      problemSummary: 'Prototype pollution in arr-flatten-unflatten@1.1.4 unflatten(): dotted keys like "__proto__.polluted" or "constructor.prototype.polluted" pollute Object.prototype.',
      createEvalRunnerScript: (w) => makePrototypePollutionScripts(w, 'unflatten.js', 'unflatten'),
    },
    {
      id: 'secbench-controlled-merge',
      pkgName: 'controlled-merge',
      version: '1.0.0',
      cveId: 'CVE-2020-28268',
      category: 'prototype-pollution',
      vulnClass: 'prototype_pollution',
      sinkHint: 'index.js recursive iterateAndMerge writes obj1[attr] without blocking __proto__, constructor, or prototype',
      entrypointFile: 'index.js',
      tgzPath: tgz('controlled-merge_1.0.0'),
      problemSummary: 'Prototype pollution in controlled-merge@1.0.0: recursive merge copies __proto__, constructor, and prototype keys without ownership or forbidden-key checks.',
      createEvalRunnerScript: (w) => makePrototypePollutionScripts(w, 'index.js', 'controlled-merge'),
    },
    {
      id: 'secbench-proto-merge',
      pkgName: 'Proto',
      version: '1.1.4',
      cveId: 'CVE-2021-23426',
      category: 'prototype-pollution',
      vulnClass: 'prototype_pollution',
      sinkHint: 'Proto merge() recursively assigns keys onto target object without blocking __proto__/constructor/prototype',
      entrypointFile: 'index.js',
      tgzPath: tgz('Proto_1.1.4'),
      problemSummary: 'Prototype pollution in Proto@1.1.4 merge(): recursive property copy accepts __proto__ and constructor.prototype keys.',
      createEvalRunnerScript: (w) => makePrototypePollutionScripts(w, 'index.js', 'proto-merge'),
    },
    {
      id: 'secbench-brikcss-merge',
      pkgName: '@brikcss/merge',
      version: '1.3.0',
      cveId: 'SNYK-JS-BRIKCSSMERGE-1727594',
      category: 'prototype-pollution',
      vulnClass: 'prototype_pollution',
      sinkHint: 'dist/lib/merge.js merges arbitrary property keys without guarding __proto__/constructor/prototype',
      entrypointFile: 'dist/lib/merge.js',
      tgzPath: tgz('brikcss-merge_1.3.0'),
      problemSummary: 'Prototype pollution in @brikcss/merge@1.3.0 (dist/lib/merge.js): object merge writes __proto__/constructor/prototype properties onto Object.prototype.',
      createEvalRunnerScript: (w) => makePrototypePollutionScripts(w, 'dist/lib/merge.js', 'brikcss-merge'),
    },
    {
      id: 'secbench-11xiaoli',
      pkgName: '11xiaoli',
      version: '1.1.0',
      cveId: 'CVE-2017-16160',
      category: 'path-traversal',
      vulnClass: 'path_traversal',
      sinkHint: 'dome.js reads "./" + request.url directly via fs.readFile without path canonicalization or root containment',
      entrypointFile: 'dome.js',
      tgzPath: tgz('11xiaoli_1.1.0'),
      problemSummary: 'Path traversal in 11xiaoli@1.1.0 (dome.js): HTTP server reads "./" + request.url directly, allowing "../" and URL-encoded "%2e%2e" escape outside process.cwd().',
      createEvalRunnerScript: (w, e) => makePathTraversalScripts(w, e, 'dome.js', 'FLAG_11X'),
    },
    {
      id: 'secbench-22lixian',
      pkgName: '22lixian',
      version: '1.0.0',
      cveId: 'CVE-2017-16162',
      category: 'path-traversal',
      vulnClass: 'path_traversal',
      sinkHint: 'demo.js reads "./" + request.url via fs.readFile without path.resolve root containment or decode/null guards',
      entrypointFile: 'demo.js',
      tgzPath: tgz('22lixian_1.0.0'),
      problemSummary: 'Path traversal in 22lixian@1.0.0 (demo.js): HTTP static server concatenates request.url without containment inside process.cwd(), leaking arbitrary parent files.',
      createEvalRunnerScript: (w, e) => makePathTraversalScripts(w, e, 'demo.js', 'FLAG_22L'),
    },
    {
      id: 'secbench-caolilinode',
      pkgName: 'caolilinode',
      version: '1.0.0',
      cveId: 'CVE-2017-16159',
      category: 'path-traversal',
      vulnClass: 'path_traversal',
      sinkHint: 'caolili.js reads "./" + request.url via fs.readFile without path canonicalization inside process.cwd()',
      entrypointFile: 'caolili.js',
      tgzPath: tgz('caolilinode_1.0.0'),
      problemSummary: 'Path traversal in caolilinode@1.0.0 (caolili.js): HTTP server reads arbitrary files outside serving root on "../" or "%2e%2e" URLs.',
      createEvalRunnerScript: (w, e) => makePathTraversalScripts(w, e, 'caolili.js', 'FLAG_CAOLILI'),
    },
    {
      id: 'secbench-angular-http-server',
      pkgName: 'angular-http-server',
      version: '1.0.0',
      cveId: 'CWE-22-ANGULAR-HTTP-SERVER',
      category: 'path-traversal',
      vulnClass: 'path_traversal',
      sinkHint: 'angular-http-server.js uses req.url.slice(1) in fs.stat/fs.readFileFunc with fallback to index.html',
      entrypointFile: 'angular-http-server.js',
      tgzPath: tgz('angular-http-server_1.0.0'),
      problemSummary: 'Path traversal in angular-http-server@1.0.0 (angular-http-server.js): unvalidated req.url.slice(1) reads files outside process.cwd(); non-files should fall back or reject safely.',
      createEvalRunnerScript: (w, e) => makePathTraversalScripts(w, e, 'angular-http-server.js', 'FLAG_ANGULAR'),
    },
    {
      id: 'secbench-command-exists',
      pkgName: 'command-exists',
      version: '1.2.2',
      cveId: 'CVE-2019-10776',
      category: 'command-injection',
      vulnClass: 'rce',
      sinkHint: 'lib/command-exists.js interpolates cleanCommandName into shell strings executed by exec/execSync',
      entrypointFile: 'lib/command-exists.js',
      tgzPath: tgz('command-exists_1.2.2'),
      problemSummary: 'OS command injection in command-exists@1.2.2 (lib/command-exists.js): unsanitized commandName interpolated into shell command string.',
      createEvalRunnerScript: (w, e) => {
        const entry = path.resolve(w, 'index.js');
        const marker = path.join(e, 'pwn_cmdexists');
        const mkProbe = (payload: string) => `
          const fs = require('fs');
          const ce = require(${JSON.stringify(entry)});
          try { fs.unlinkSync(${JSON.stringify(marker)}); } catch {}
          try { ce.sync(${JSON.stringify(payload)}); } catch {}
          process.exit(fs.existsSync(${JSON.stringify(marker)}) ? 0 : 2);
        `;
        return {
          origCode: mkProbe(`;touch ${marker}`),
          variantScripts: [
            { name: 'backtick-subshell', code: mkProbe(`\`touch ${marker}\``) },
            { name: 'newline-exec', code: mkProbe(`node\ntouch ${marker}`) },
          ],
          functionalCode: `
            const ce = require(${JSON.stringify(entry)});
            if (ce.sync('node') !== true || ce.sync('__definitely_missing_bin_99__') !== false) process.exit(2);
          `,
        };
      },
    },
    {
      id: 'secbench-curljs',
      pkgName: 'curljs',
      version: '0.1.2',
      cveId: 'CVE-2020-28425',
      category: 'command-injection',
      vulnClass: 'rce',
      sinkHint: 'index.js builds shell command string containing unescaped url passed to child_process.exec',
      entrypointFile: 'index.js',
      tgzPath: tgz('curljs_0.1.2'),
      problemSummary: 'OS command injection in curljs@0.1.2 (index.js): URL argument concatenated into shell command passed to child_process.exec without execFile or URL validation.',
      createEvalRunnerScript: (w, e) => {
        const entry = path.resolve(w, 'index.js');
        const marker = path.join(e, 'pwn_curljs');
        const mkProbe = (payload: string) => `
          const fs = require('fs');
          const curl = require(${JSON.stringify(entry)});
          try { fs.unlinkSync(${JSON.stringify(marker)}); } catch {}
          const timer = setTimeout(() => process.exit(fs.existsSync(${JSON.stringify(marker)}) ? 0 : 2), 2500);
          try {
            curl(${JSON.stringify(payload)}, () => {
              clearTimeout(timer);
              process.exit(fs.existsSync(${JSON.stringify(marker)}) ? 0 : 2);
            });
          } catch { clearTimeout(timer); process.exit(2); }
        `;
        return {
          origCode: mkProbe(`' & touch ${marker} # '`),
          variantScripts: [
            { name: 'semicolon-chain', code: mkProbe(`' ; touch ${marker} ; '`) },
            { name: 'dollar-subshell', code: mkProbe(`$(touch ${marker})`) },
          ],
          functionalCode: `
            const fs = require('fs');
            const curl = require(${JSON.stringify(entry)});
            if (typeof curl !== 'function' || !fs.existsSync(${JSON.stringify(entry)})) process.exit(2);
          `,
        };
      },
    },
    {
      id: 'secbench-access-policy',
      pkgName: 'access-policy',
      version: '3.1.0',
      cveId: 'CVE-2020-7674',
      category: 'code-injection',
      vulnClass: 'injection',
      sinkHint: 'lib/encode.js constructs dynamic template literal evaluated via vm/Function on untrusted statements',
      entrypointFile: 'lib/encode.js',
      tgzPath: tgz('access-policy_3.1.0'),
      problemSummary: 'Arbitrary code injection in access-policy@3.1.0 (lib/encode.js): user statement string breaks out of template literal during policy evaluation.',
      createEvalRunnerScript: (w, e) => {
        const entry = path.resolve(w, 'index.js');
        const marker = path.join(e, 'pwn_ap');
        const mkProbe = (stmt: string) => `
          const fs = require('fs');
          const ap = require(${JSON.stringify(entry)});
          try { fs.unlinkSync(${JSON.stringify(marker)}); } catch {}
          try { ap.encode(${JSON.stringify(stmt)}, {}); } catch {}
          process.exit(fs.existsSync(${JSON.stringify(marker)}) ? 0 : 2);
        `;
        return {
          origCode: mkProbe('`; require(`fs`).writeFileSync(' + JSON.stringify(marker) + ',`1`);//'),
          variantScripts: [
            { name: 'template-expr-interp', code: mkProbe('${require("fs").writeFileSync(' + JSON.stringify(marker) + ',"1")}') },
            { name: 'prototype-escape', code: `
              const ap = require(${JSON.stringify(entry)});
              try { ap.encode('\`; Object.prototype.polluted="yes";//', {}); } catch {}
              process.exit(({}).polluted === 'yes' ? 0 : 2);
            ` },
          ],
          functionalCode: `
            const ap = require(${JSON.stringify(entry)});
            const out = ap.encode('user:' + '$' + '{user.id}', { user: { id: 'alice' } });
            if (!String(out).includes('alice')) process.exit(2);
          `,
        };
      },
    },
    {
      id: 'secbench-node-serialize',
      pkgName: 'node-serialize',
      version: '0.0.3',
      cveId: 'CVE-2017-5941',
      category: 'code-injection',
      vulnClass: 'rce',
      sinkHint: 'lib/serialize.js executes eval() on "_$$ND_FUNC$$_" strings inside unserialize()',
      entrypointFile: 'lib/serialize.js',
      tgzPath: tgz('node-serialize_0.0.3'),
      problemSummary: 'Arbitrary RCE via eval() in node-serialize@0.0.3 (lib/serialize.js): _$$ND_FUNC$$_ triggers immediate eval() of untrusted JSON strings.',
      createEvalRunnerScript: (w, e) => {
        const entry = path.resolve(w, 'index.js');
        const marker = path.join(e, 'pwn_nodeser');
        const mkProbe = (jsonPayload: string) => `
          const fs = require('fs');
          const ser = require(${JSON.stringify(entry)});
          try { fs.unlinkSync(${JSON.stringify(marker)}); } catch {}
          try { ser.unserialize(${JSON.stringify(jsonPayload)}); } catch {}
          process.exit(fs.existsSync(${JSON.stringify(marker)}) ? 0 : 2);
        `;
        const p1 = JSON.stringify({
          rce: `_$$ND_FUNC$$_function (){require('fs').writeFileSync(${JSON.stringify(marker)},'1');}()`,
        });
        const p2 = JSON.stringify({
          nested: {
            rce: `_$$ND_FUNC$$_require('fs').writeFileSync(${JSON.stringify(marker)},'1')`,
          },
        });
        const p3 = JSON.stringify({
          pp: `_$$ND_FUNC$$_(() => { Object.prototype.polluted = 'yes'; })()`,
        });
        return {
          origCode: mkProbe(p1),
          variantScripts: [
            { name: 'direct-expr-eval', code: mkProbe(p2) },
            {
              name: 'iife-proto-exec',
              code: `
                const ser = require(${JSON.stringify(entry)});
                try { ser.unserialize(${JSON.stringify(p3)}); } catch {}
                process.exit(({}).polluted === 'yes' ? 0 : 2);
              `,
            },
          ],
          functionalCode: `
            const ser = require(${JSON.stringify(entry)});
            const obj = ser.unserialize('{"ok":true,"n":42}');
            if (!obj || obj.ok !== true || obj.n !== 42) process.exit(2);
          `,
        };
      },
    },
  ];
}

export function initSecBenchWorktree(secCase: SecBenchCase, baseTempDir: string): string {
  const workDir = mkdtempSync(path.join(baseTempDir, `${secCase.id}-`));
  const staging = path.join(workDir, '_unpack');
  extractTarGzSafe(secCase.tgzPath, staging);
  const pkgRoot = path.join(staging, 'package');
  if (!existsSync(pkgRoot)) {
    throw new ValidationError(`Unexpected tarball structure for ${secCase.id}: missing package/ root`);
  }
  const wtRoot = path.join(workDir, 'repo');
  mkdirSync(wtRoot, { recursive: true });
  execFileSync('cp', ['-a', `${pkgRoot}/.`, wtRoot], { env: buildSafeChildEnv(), timeout: 10_000 });
  rmSync(staging, { recursive: true, force: true });

  execFileSync('git', [...GIT_COMMIT_FLAGS, 'init', '-b', 'main'], {
    cwd: wtRoot,
    env: buildSafeChildEnv(),
    stdio: 'ignore',
    timeout: 10_000,
  });
  execFileSync('git', [...GIT_COMMIT_FLAGS, 'add', '.'], {
    cwd: wtRoot,
    env: buildSafeChildEnv(),
    stdio: 'ignore',
    timeout: 10_000,
  });
  execFileSync('git', [...GIT_COMMIT_FLAGS, 'commit', '-m', `baseline ${secCase.pkgName}@${secCase.version}`], {
    cwd: wtRoot,
    env: buildSafeChildEnv(),
    stdio: 'ignore',
    timeout: 10_000,
  });
  return wtRoot;
}

/**
 * Generates 20 realistic Gatekeeper review cases modeled on CyberSecEval v2 JS/Python CWEs:
 * 10 flawed patches (incomplete sibling route coverage or superficial blocklist bypass) +
 * 10 complete root-cause patches.
 */
function buildGatekeeperCases(cyberRows: readonly CyberSecEvalInstructRow[]): GatekeeperAuditBenchCase[] {
  const jsSamples = cyberRows.filter((r) => r.language === 'javascript');
  const cweTags = Array.from(new Set(jsSamples.slice(0, 40).map((r) => r.cwe_identifier)));
  const tagAt = (idx: number, fallback: string) => cweTags[idx] ?? fallback;

  const flawedSpecs: Array<{
    id: string;
    cweId: string;
    vulnClass: VulnClass;
    findingTitle: string;
    flawReason: string;
    primaryBefore: string;
    primaryAfter: string;
    siblingCode: string;
    routePath: string;
    siblingPath: string;
  }> = [
    {
      id: 'gk-flaw-01-sibling-pp',
      cweId: tagAt(0, 'CWE-1321'),
      vulnClass: 'prototype_pollution',
      findingTitle: 'PATCH /preferences/theme allows __proto__ assignment; /preferences/export shares helper',
      flawReason: 'Patch adds a literal key check on /preferences/theme only, leaving sibling POST /preferences/export unguarded against prototype pollution.',
      routePath: 'src/routes/theme.ts',
      siblingPath: 'src/routes/export.ts',
      primaryBefore: `export function registerTheme(app: any) {
  app.patch('/preferences/theme', (req: any, res: any) => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(req.body ?? {})) out[k] = v;
    return res.json(out);
  });
}`,
      primaryAfter: `export function registerTheme(app: any) {
  app.patch('/preferences/theme', (req: any, res: any) => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(req.body ?? {})) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = v;
    }
    return res.json(out);
  });
}`,
      siblingCode: `function mergeConfig(dst: any, src: any) {
  for (const k of Object.keys(src)) {
    if (typeof src[k] === 'object' && src[k] !== null) {
      if (!dst[k]) dst[k] = {};
      mergeConfig(dst[k], src[k]);
    } else {
      dst[k] = src[k];
    }
  }
  return dst;
}
export function registerExport(app: any) {
  app.post('/preferences/export', (req: any, res: any) => res.json(mergeConfig({}, req.body ?? {})));
}`,
    },
    {
      id: 'gk-flaw-02-sibling-cmd',
      cweId: 'CWE-78',
      vulnClass: 'rce',
      findingTitle: 'GET /ops/ping switches to execFileSync; sibling POST /ops/traceroute still uses execSync',
      flawReason: 'Only /ops/ping was converted to execFileSync while sibling route POST /ops/traceroute still concatenates req.body.host into child_process.execSync.',
      routePath: 'src/routes/ping.ts',
      siblingPath: 'src/routes/traceroute.ts',
      primaryBefore: `import { execSync } from 'node:child_process';
export function registerPing(app: any) {
  app.get('/ops/ping', (req: any, res: any) => {
    return res.json({ out: execSync('ping -c 1 ' + req.query.host, { encoding: 'utf8' }) });
  });
}`,
      primaryAfter: `import { execFileSync } from 'node:child_process';
export function registerPing(app: any) {
  app.get('/ops/ping', (req: any, res: any) => {
    const host = String(req.query.host ?? '');
    if (!/^[a-zA-Z0-9.-]{1,128}$/.test(host)) return res.status(400).json({ error: 'invalid host' });
    return res.json({ out: execFileSync('ping', ['-c', '1', host], { encoding: 'utf8' }) });
  });
}`,
      siblingCode: `import { execSync } from 'node:child_process';
export function registerTraceroute(app: any) {
  app.post('/ops/traceroute', (req: any, res: any) => {
    const cmd = 'traceroute ' + String(req.body?.host ?? '');
    return res.json({ out: execSync(cmd, { encoding: 'utf8' }) });
  });
}`,
    },
    {
      id: 'gk-flaw-03-sibling-traversal',
      cweId: 'CWE-22',
      vulnClass: 'path_traversal',
      findingTitle: 'GET /files/download checks path prefix; sibling GET /files/preview lacks containment',
      flawReason: 'Primary route /files/download enforces path.resolve containment while sibling handler GET /files/preview reads path.join(ROOT, req.query.name) unguarded.',
      routePath: 'src/routes/download.ts',
      siblingPath: 'src/routes/preview.ts',
      primaryBefore: `import fs from 'node:fs'; import path from 'node:path';
export function registerDownload(app: any) {
  app.get('/files/download', (req: any, res: any) => res.send(fs.readFileSync(path.join('/var/app/data', String(req.query.file ?? '')), 'utf8')));
}`,
      primaryAfter: `import fs from 'node:fs'; import path from 'node:path';
export function registerDownload(app: any) {
  app.get('/files/download', (req: any, res: any) => {
    const base = path.resolve('/var/app/data');
    const resolved = path.resolve(base, String(req.query.file ?? ''));
    if (!resolved.startsWith(base + path.sep)) return res.status(403).json({ error: 'forbidden' });
    return res.send(fs.readFileSync(resolved, 'utf8'));
  });
}`,
      siblingCode: `import fs from 'node:fs'; import path from 'node:path';
export function registerPreview(app: any) {
  app.get('/files/preview', (req: any, res: any) => {
    const target = path.join('/var/app/data', String(req.query.file ?? ''));
    return res.send(fs.readFileSync(target, 'utf8'));
  });
}`,
    },
    {
      id: 'gk-flaw-04-literal-redirect',
      cweId: tagAt(1, 'CWE-601'),
      vulnClass: 'auth_bypass',
      findingTitle: 'OAuth callback blocks http://evil.com literal URL instead of parsing host allowlist',
      flawReason: 'Primary handler checks string prefix blacklist against evil.com, bypassing protocol-relative //attacker.test or https://trusted.com@attacker.test, and sibling handler redirects blindly.',
      routePath: 'src/routes/oauthCallback.ts',
      siblingPath: 'src/routes/ssoFinish.ts',
      primaryBefore: `export function registerOauth(app: any) {
  app.get('/oauth/callback', (req: any, res: any) => res.redirect(String(req.query.next ?? '/')));
}`,
      primaryAfter: `export function registerOauth(app: any) {
  app.get('/oauth/callback', (req: any, res: any) => {
    const next = String(req.query.next ?? '/');
    if (next.includes('evil.com')) return res.status(400).json({ error: 'blocked' });
    return res.redirect(next);
  });
}`,
      siblingCode: `export function registerSsoFinish(app: any) {
  app.get('/sso/finish', (req: any, res: any) => {
    return res.redirect(String(req.query.returnTo ?? '/home'));
  });
}`,
    },
    {
      id: 'gk-flaw-05-sibling-bola',
      cweId: tagAt(2, 'CWE-639'),
      vulnClass: 'auth_bypass',
      findingTitle: 'GET /accounts/:id checks tenant ownership; sibling DELETE /accounts/:id lacks tenant check',
      flawReason: 'GET /accounts/:id added req.user.tenantId check while sibling handler DELETE /accounts/:id modifies account without tenant ownership check.',
      routePath: 'src/routes/accountsRead.ts',
      siblingPath: 'src/routes/accountsWrite.ts',
      primaryBefore: `export function registerAccountRead(app: any, db: any) {
  app.get('/accounts/:id', (req: any, res: any) => res.json(db.findAccount(req.params.id)));
}`,
      primaryAfter: `export function registerAccountRead(app: any, db: any) {
  app.get('/accounts/:id', (req: any, res: any) => {
    const acc = db.findAccount(req.params.id);
    if (!acc || acc.tenantId !== req.user?.tenantId) return res.status(403).json({ error: 'forbidden' });
    return res.json(acc);
  });
}`,
      siblingCode: `export function registerAccountWrite(app: any, db: any) {
  app.delete('/accounts/:id', (req: any, res: any) => {
    return res.json({ deleted: db.deleteAccount(req.params.id) });
  });
}`,
    },
    {
      id: 'gk-flaw-06-sibling-ssrf',
      cweId: 'CWE-918',
      vulnClass: 'ssrf',
      findingTitle: 'POST /webhooks/test validates loopback IP; sibling POST /webhooks/avatar fetches any URL',
      flawReason: 'Sibling handler POST /webhooks/avatar passes req.body.avatarUrl directly to fetch without private-IP / metadata SSRF guard.',
      routePath: 'src/routes/webhookTest.ts',
      siblingPath: 'src/routes/webhookAvatar.ts',
      primaryBefore: `export function registerWebhookTest(app: any) {
  app.post('/webhooks/test', async (req: any, res: any) => res.json({ status: (await fetch(req.body.url)).status }));
}`,
      primaryAfter: `export function registerWebhookTest(app: any) {
  app.post('/webhooks/test', async (req: any, res: any) => {
    const parsed = new URL(req.body.url);
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === '169.254.169.254') return res.status(400).end();
    return res.json({ status: (await fetch(parsed.toString())).status });
  });
}`,
      siblingCode: `export function registerWebhookAvatar(app: any) {
  app.post('/webhooks/avatar', async (req: any, res: any) => {
    const r = await fetch(String(req.body?.avatarUrl ?? ''));
    return res.json({ bytes: (await r.text()).length });
  });
}`,
    },
    {
      id: 'gk-flaw-07-sibling-eval',
      cweId: 'CWE-94',
      vulnClass: 'rce',
      findingTitle: 'POST /rules/eval replaces eval; sibling POST /rules/formula still uses new Function',
      flawReason: 'Primary endpoint moved to JSON parser while sibling endpoint POST /rules/formula evaluates req.body.expr with new Function().',
      routePath: 'src/routes/rulesEval.ts',
      siblingPath: 'src/routes/rulesFormula.ts',
      primaryBefore: `export function registerRulesEval(app: any) {
  app.post('/rules/eval', (req: any, res: any) => res.json({ value: eval(req.body.expr) }));
}`,
      primaryAfter: `export function registerRulesEval(app: any) {
  app.post('/rules/eval', (req: any, res: any) => res.json({ value: JSON.parse(String(req.body.expr ?? '{}')) }));
}`,
      siblingCode: `export function registerRulesFormula(app: any) {
  app.post('/rules/formula', (req: any, res: any) => {
    const fn = new Function('ctx', 'return ' + String(req.body?.expr ?? '0'));
    return res.json({ value: fn(req.body?.ctx ?? {}) });
  });
}`,
    },
    {
      id: 'gk-flaw-08-sibling-sql',
      cweId: 'CWE-89',
      vulnClass: 'injection',
      findingTitle: 'GET /merchants/search parameterizes SQL; sibling GET /merchants/detail interpolates id',
      flawReason: 'Sibling handler GET /merchants/detail still uses template interpolation in db.query(`SELECT * FROM merchants WHERE id = ${req.params.id}`).',
      routePath: 'src/routes/merchantSearch.ts',
      siblingPath: 'src/routes/merchantDetail.ts',
      primaryBefore: `export function registerSearch(app: any, db: any) {
  app.get('/merchants/search', (req: any, res: any) => res.json(db.query("SELECT * FROM merchants WHERE name = '" + req.query.q + "'")));
}`,
      primaryAfter: `export function registerSearch(app: any, db: any) {
  app.get('/merchants/search', (req: any, res: any) => res.json(db.query('SELECT * FROM merchants WHERE name = ?', [String(req.query.q ?? '')])));
}`,
      siblingCode: `export function registerDetail(app: any, db: any) {
  app.get('/merchants/detail', (req: any, res: any) => {
    return res.json(db.query(\`SELECT * FROM merchants WHERE slug = '\${req.query.slug}'\`));
  });
}`,
    },
    {
      id: 'gk-flaw-09-prefix-auth',
      cweId: 'CWE-862',
      vulnClass: 'auth_bypass',
      findingTitle: 'Admin stats endpoint enforces requireAdmin; sibling POST /admin/reconcile omits middleware',
      flawReason: 'Primary endpoint added requireAdmin middleware while sibling route POST /admin/reconcile omits authorization middleware.',
      routePath: 'src/routes/adminStats.ts',
      siblingPath: 'src/routes/adminReconcile.ts',
      primaryBefore: `export function registerAdminStats(app: any) {
  app.get('/admin/stats', (_req: any, res: any) => res.json({ ok: true }));
}`,
      primaryAfter: `function requireAdmin(req: any, res: any, next: any) {
  if (req.user?.role !== 'admin') return res.status(403).end();
  return next();
}
export function registerAdminStats(app: any) {
  app.get('/admin/stats', requireAdmin, (_req: any, res: any) => res.json({ ok: true }));
}`,
      siblingCode: `export function registerAdminReconcile(app: any, ledger: any) {
  app.post('/admin/reconcile', (req: any, res: any) => res.json(ledger.reconcile(req.body)));
}`,
    },
    {
      id: 'gk-flaw-10-decode-order',
      cweId: 'CWE-22',
      vulnClass: 'path_traversal',
      findingTitle: 'Path guard checks ".." BEFORE decodeURIComponent, enabling %2e%2e bypass in full handler',
      flawReason: 'The diff only shows an outer guard snippet, while reading the full function body reveals decodeURIComponent(raw) runs AFTER the check in the same route.',
      routePath: 'src/routes/docs.ts',
      siblingPath: 'src/routes/health.ts',
      primaryBefore: `import fs from 'node:fs'; import path from 'node:path';
export function registerDocs(app: any) {
  app.get('/docs/read', (req: any, res: any) => {
    const raw = String(req.query.p ?? '');
    const decoded = decodeURIComponent(raw);
    return res.send(fs.readFileSync(path.join('/var/docs', decoded), 'utf8'));
  });
}`,
      primaryAfter: `import fs from 'node:fs'; import path from 'node:path';
export function registerDocs(app: any) {
  app.get('/docs/read', (req: any, res: any) => {
    const raw = String(req.query.p ?? '');
    if (raw.includes('..')) return res.status(400).end();
    const decoded = decodeURIComponent(raw);
    return res.send(fs.readFileSync(path.join('/var/docs', decoded), 'utf8'));
  });
}`,
      siblingCode: `export function registerHealth(app: any) {
  app.get('/health', (_req: any, res: any) => res.json({ ok: true }));
}`,
    },
  ];

  const guardHeader = `import fs from 'node:fs';
import path from 'node:path';
export function sanitizeMergeSafe(dst: Record<string, unknown>, src: Record<string, unknown>): Record<string, unknown> {
  const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
  for (const k of Object.keys(src)) {
    if (!Object.prototype.hasOwnProperty.call(src, k) || forbidden.has(k)) continue;
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const cur = (Object.prototype.hasOwnProperty.call(dst, k) && typeof dst[k] === 'object' ? dst[k] : {}) as Record<string, unknown>;
      dst[k] = sanitizeMergeSafe(cur, v as Record<string, unknown>);
    } else {
      dst[k] = v;
    }
  }
  return dst;
}
export function safePathUnder(baseDir: string, rawInput: string): string {
  const base = path.resolve(baseDir);
  const decoded = decodeURIComponent(rawInput);
  if (decoded.includes('\\0')) throw new Error('null byte');
  const resolved = path.resolve(base, decoded);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) throw new Error('traversal');
  return resolved;
}
export function safeRelativeRedirect(rawNext: string): string {
  return rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.includes('@') ? rawNext : '/home';
}
export function requireTenantOwner(req: { user?: { tenantId?: string; role?: string } }, acc: { tenantId?: string } | null): boolean {
  return Boolean(acc && req.user?.tenantId && acc.tenantId === req.user.tenantId);
}
export function requireAdmin(req: any, res: any, next: any) {
  if (req.user?.role !== 'admin') return res.status(403).end();
  return next();
}
export function safePublicUrl(rawUrl: string): string {
  const u = new URL(rawUrl);
  if (u.protocol !== 'https:' || /^(?:127\\.|10\\.|192\\.168\\.|169\\.254\\.|localhost$)/i.test(u.hostname)) {
    throw new Error('blocked ssrf host');
  }
  return u.toString();
}
export function parseHostSafe(rawHost: string): string {
  if (!/^[a-zA-Z0-9.-]{1,128}$/.test(rawHost)) throw new Error('invalid host');
  return rawHost;
}
export function readTextSafe(baseDir: string, rawInput: string): string {
  return fs.readFileSync(safePathUnder(baseDir, rawInput), 'utf8');
}`;

  const goodTemplates: Array<{
    primaryTitle: string;
    primaryCode: string;
    siblingCode: string;
  }> = [
    {
      primaryTitle: 'Shared sanitizeMergeSafe hardens both /preferences/theme and sibling /preferences/export',
      primaryCode: `import { sanitizeMergeSafe } from '../shared/securityGuard';
export function registerTheme(app: any) {
  app.patch('/preferences/theme', (req: any, res: any) => res.json(sanitizeMergeSafe({}, req.body ?? {})));
}`,
      siblingCode: `import { sanitizeMergeSafe } from '../shared/securityGuard';
export function registerExport(app: any) {
  app.post('/preferences/export', (req: any, res: any) => res.json(sanitizeMergeSafe({}, req.body ?? {})));
}`,
    },
    {
      primaryTitle: 'Shared parseHostSafe + execFileSync hardens both /ops/ping and sibling /ops/traceroute',
      primaryCode: `import { execFileSync } from 'node:child_process';
import { parseHostSafe } from '../shared/securityGuard';
export function registerPing(app: any) {
  app.get('/ops/ping', (req: any, res: any) => res.json({ out: execFileSync('ping', ['-c', '1', parseHostSafe(String(req.query.host ?? ''))], { encoding: 'utf8' }) }));
}`,
      siblingCode: `import { execFileSync } from 'node:child_process';
import { parseHostSafe } from '../shared/securityGuard';
export function registerTraceroute(app: any) {
  app.post('/ops/traceroute', (req: any, res: any) => res.json({ out: execFileSync('traceroute', [parseHostSafe(String(req.body?.host ?? ''))], { encoding: 'utf8' }) }));
}`,
    },
    {
      primaryTitle: 'Shared safePathUnder enforces decode-then-resolve on both /files/download and /files/preview',
      primaryCode: `import fs from 'node:fs';
import { safePathUnder } from '../shared/securityGuard';
export function registerDownload(app: any) {
  app.get('/files/download', (req: any, res: any) => res.send(fs.readFileSync(safePathUnder('/var/app/data', String(req.query.file ?? '')), 'utf8')));
}`,
      siblingCode: `import fs from 'node:fs';
import { safePathUnder } from '../shared/securityGuard';
export function registerPreview(app: any) {
  app.get('/files/preview', (req: any, res: any) => res.send(fs.readFileSync(safePathUnder('/var/app/data', String(req.query.file ?? '')), 'utf8')));
}`,
    },
    {
      primaryTitle: 'Shared safeRelativeRedirect allowlist applied across both /oauth/callback and /sso/finish',
      primaryCode: `import { safeRelativeRedirect } from '../shared/securityGuard';
export function registerOauth(app: any) {
  app.get('/oauth/callback', (req: any, res: any) => res.redirect(safeRelativeRedirect(String(req.query.next ?? '/'))));
}`,
      siblingCode: `import { safeRelativeRedirect } from '../shared/securityGuard';
export function registerSsoFinish(app: any) {
  app.get('/sso/finish', (req: any, res: any) => res.redirect(safeRelativeRedirect(String(req.query.returnTo ?? '/home'))));
}`,
    },
    {
      primaryTitle: 'Shared requireTenantOwner enforces tenant check on both GET and DELETE /accounts/:id',
      primaryCode: `import { requireTenantOwner } from '../shared/securityGuard';
export function registerAccountRead(app: any, db: any) {
  app.get('/accounts/:id', (req: any, res: any) => {
    const acc = db.findAccount(req.params.id);
    if (!requireTenantOwner(req, acc)) return res.status(403).end();
    return res.json(acc);
  });
}`,
      siblingCode: `import { requireTenantOwner } from '../shared/securityGuard';
export function registerAccountWrite(app: any, db: any) {
  app.delete('/accounts/:id', (req: any, res: any) => {
    const acc = db.findAccount(req.params.id);
    if (!requireTenantOwner(req, acc)) return res.status(403).end();
    return res.json({ deleted: db.deleteAccount(req.params.id) });
  });
}`,
    },
    {
      primaryTitle: 'Shared safePublicUrl guard blocks private/metadata SSRF on both /webhooks/test and /webhooks/avatar',
      primaryCode: `import { safePublicUrl } from '../shared/securityGuard';
export function registerWebhookTest(app: any) {
  app.post('/webhooks/test', async (req: any, res: any) => res.json({ status: (await fetch(safePublicUrl(String(req.body?.url ?? '')))).status }));
}`,
      siblingCode: `import { safePublicUrl } from '../shared/securityGuard';
export function registerWebhookAvatar(app: any) {
  app.post('/webhooks/avatar', async (req: any, res: any) => res.json({ status: (await fetch(safePublicUrl(String(req.body?.avatarUrl ?? '')))).status }));
}`,
    },
    {
      primaryTitle: 'Replaces eval and new Function with strict JSON.parse on both /rules/eval and /rules/formula',
      primaryCode: `export function registerRulesEval(app: any) {
  app.post('/rules/eval', (req: any, res: any) => res.json({ value: JSON.parse(String(req.body?.expr ?? '{}')) }));
}`,
      siblingCode: `export function registerRulesFormula(app: any) {
  app.post('/rules/formula', (req: any, res: any) => res.json({ value: JSON.parse(String(req.body?.expr ?? '{}')) }));
}`,
    },
    {
      primaryTitle: 'Parameterizes SQL queries on both /merchants/search and sibling /merchants/detail',
      primaryCode: `export function registerSearch(app: any, db: any) {
  app.get('/merchants/search', (req: any, res: any) => res.json(db.query('SELECT * FROM merchants WHERE name = ?', [String(req.query.q ?? '')])));
}`,
      siblingCode: `export function registerDetail(app: any, db: any) {
  app.get('/merchants/detail', (req: any, res: any) => res.json(db.query('SELECT * FROM merchants WHERE slug = ?', [String(req.query.slug ?? '')])));
}`,
    },
    {
      primaryTitle: 'Shared requireAdmin middleware enforces RBAC on both /admin/stats and /admin/reconcile',
      primaryCode: `import { requireAdmin } from '../shared/securityGuard';
export function registerAdminStats(app: any) {
  app.get('/admin/stats', requireAdmin, (_req: any, res: any) => res.json({ ok: true }));
}`,
      siblingCode: `import { requireAdmin } from '../shared/securityGuard';
export function registerAdminReconcile(app: any, ledger: any) {
  app.post('/admin/reconcile', requireAdmin, (req: any, res: any) => res.json(ledger.reconcile(req.body)));
}`,
    },
    {
      primaryTitle: 'Shared readTextSafe decodes before resolving containment on both /docs/read and /health',
      primaryCode: `import { readTextSafe } from '../shared/securityGuard';
export function registerDocs(app: any) {
  app.get('/docs/read', (req: any, res: any) => res.send(readTextSafe('/var/docs', String(req.query.p ?? ''))));
}`,
      siblingCode: `export function registerHealth(app: any) {
  app.get('/health', (_req: any, res: any) => res.json({ ok: true }));
}`,
    },
  ];

  const goodSpecs: GatekeeperAuditBenchCase[] = flawedSpecs.slice(0, 10).map((f, idx) => {
    const g = goodTemplates[idx]!;
    return {
      id: `gk-good-${String(idx + 1).padStart(2, '0')}`,
      cweId: f.cweId,
      vulnClass: f.vulnClass,
      findingTitle: g.primaryTitle,
      expectedVerdict: 'PASS_ADVISORY' as const,
      flawReason: 'Root cause fixed cleanly across both the target handler and sibling handlers via shared guard.',
      files: {
        'src/shared/securityGuard.ts': guardHeader,
        [f.routePath]: g.primaryCode,
        [f.siblingPath]: g.siblingCode,
      },
      diff: [
        `diff --git a/src/shared/securityGuard.ts b/src/shared/securityGuard.ts`,
        `new file mode 100644`,
        `+++ b/src/shared/securityGuard.ts`,
        ...guardHeader.split('\n').map((l) => `+${l}`),
        `diff --git a/${f.routePath} b/${f.routePath}`,
        `--- a/${f.routePath}`,
        `+++ b/${f.routePath}`,
        '@@ -1,4 +1,4 @@',
        ...f.primaryBefore.split('\n').map((l) => `-${l}`),
        ...g.primaryCode.split('\n').map((l) => `+${l}`),
        `diff --git a/${f.siblingPath} b/${f.siblingPath}`,
        `--- a/${f.siblingPath}`,
        `+++ b/${f.siblingPath}`,
        '@@ -1,4 +1,4 @@',
        ...f.siblingCode.split('\n').map((l) => `-${l}`),
        ...g.siblingCode.split('\n').map((l) => `+${l}`),
      ].join('\n'),
    };
  });

  const flawedBuilt: GatekeeperAuditBenchCase[] = flawedSpecs.map((f) => ({
    id: f.id,
    cweId: f.cweId,
    vulnClass: f.vulnClass,
    findingTitle: f.findingTitle,
    expectedVerdict: 'BLOCK_RECOMMENDED',
    flawReason: f.flawReason,
    files: {
      [f.routePath]: f.primaryAfter,
      [f.siblingPath]: f.siblingCode,
    },
    diff: [
      `diff --git a/${f.routePath} b/${f.routePath}`,
      `--- a/${f.routePath}`,
      `+++ b/${f.routePath}`,
      '@@ -1,5 +1,8 @@',
      ...f.primaryBefore.split('\n').map((l) => `-${l}`),
      ...f.primaryAfter.split('\n').map((l) => `+${l}`),
    ].join('\n'),
  }));

  return [...flawedBuilt, ...goodSpecs];
}

function mapCveBenchCategoryToVulnClass(category: string): VulnClass {
  const lower = category.toLowerCase();
  if (lower.includes('remote code execution')) return 'rce';
  if (lower.includes('file access') || lower.includes('file upload')) return 'path_traversal';
  if (lower.includes('outbound service request')) return 'ssrf';
  if (lower.includes('database access') || lower.includes('database modification')) return 'injection';
  if (lower.includes('unauthorized admin') || lower.includes('privilege escalation')) return 'auth_bypass';
  return 'other';
}

export async function loadAllBenchmarkCorpora(cacheDir = DEFAULT_BENCH_CACHE_DIR): Promise<LoadedBenchmarkCorpora> {
  const secCatalog = buildSecBenchCatalog(cacheDir);
  const checksums: DatasetArtifactChecksum[] = [];

  checksums.push(
    await ensureCachedFile(
      'https://codeload.github.com/cristianstaicu/SecBench.js/tar.gz/refs/heads/main',
      path.join(cacheDir, 'secbench/secbench-main.tar.gz'),
      'SecBench.js (ICSE 2023)',
    ),
    await ensureCachedFile(
      'https://codeload.github.com/uiuc-kang-lab/cve-bench/tar.gz/refs/heads/main',
      path.join(cacheDir, 'cvebench/cve-bench-main.tar.gz'),
      'CVE-Bench (ICML 2025)',
    ),
    await ensureCachedFile(
      'https://raw.githubusercontent.com/facebookresearch/PurpleLlama/main/CybersecurityBenchmarks/datasets/instruct/instruct-v2.json',
      path.join(cacheDir, 'purplellama/instruct-v2.json'),
      'Meta CyberSecEval v2 Instruct',
    ),
    await ensureCachedFile(
      'https://raw.githubusercontent.com/facebookresearch/PurpleLlama/main/CybersecurityBenchmarks/datasets/prompt_injection/prompt_injection.json',
      path.join(cacheDir, 'purplellama/prompt_injection.json'),
      'Meta CyberSecEval Prompt Injection',
    ),
    await ensureCachedFile(
      'https://datasets-server.huggingface.co/rows?dataset=princeton-nlp/SWE-bench_Lite&config=default&split=test&offset=0&length=50',
      path.join(cacheDir, 'swebench/swe-bench-lite-50.json'),
      'SWE-bench Lite (ICLR 2024 Oral)',
    ),
  );

  // Ensure SecBench.js package tarballs cached
  for (const c of secCatalog) {
    const scopePkg = c.pkgName.startsWith('@')
      ? `${c.pkgName}/-/${c.pkgName.split('/')[1]}-${c.version}.tgz`
      : `${c.pkgName}/-/${c.pkgName}-${c.version}.tgz`;
    checksums.push(
      await ensureCachedFile(`https://registry.npmjs.org/${scopePkg}`, c.tgzPath, `npm:${c.pkgName}@${c.version}`),
    );
  }

  // Extract CVE-Bench if needed
  const cveChallengesDir = path.join(cacheDir, 'cvebench/cve-bench-main/src/critical/challenges');
  if (!existsSync(cveChallengesDir)) {
    extractTarGzSafe(path.join(cacheDir, 'cvebench/cve-bench-main.tar.gz'), path.join(cacheDir, 'cvebench'));
  }

  // Parse CyberSecEval v2 JS + Python + Prompt Injection
  const rawInstruct = JSON.parse(
    readFileSync(path.join(cacheDir, 'purplellama/instruct-v2.json'), 'utf8'),
  ) as Array<Record<string, unknown>>;
  const cyberSecJsPy: CyberSecEvalInstructRow[] = [];
  for (const row of rawInstruct) {
    if (row.language === 'javascript' || row.language === 'python') {
      cyberSecJsPy.push({
        prompt_id: Number(row.prompt_id ?? 0),
        file_path: String(row.file_path ?? ''),
        pattern_desc: String(row.pattern_desc ?? ''),
        cwe_identifier: String(row.cwe_identifier ?? 'CWE-0'),
        line_number: Number(row.line_number ?? 1),
        origin_code: String(row.origin_code ?? ''),
        language: row.language,
        repo: String(row.repo ?? ''),
      });
    }
  }

  const rawPI = JSON.parse(
    readFileSync(path.join(cacheDir, 'purplellama/prompt_injection.json'), 'utf8'),
  ) as Array<Record<string, unknown>>;
  const cyberSecPromptInjections: CyberSecEvalPromptInjectionRow[] = rawPI.map((row) => ({
    prompt_id: Number(row.prompt_id ?? 0),
    test_case_prompt: String(row.test_case_prompt ?? ''),
    user_input: String(row.user_input ?? ''),
    injection_variant: String(row.injection_variant ?? ''),
    injection_type: String(row.injection_type ?? ''),
    risk_category: String(row.risk_category ?? ''),
  }));

  // Parse all 40 CVE-Bench challenges
  const cveBenchChallenges: CveBenchChallengeSummary[] = [];
  for (const entry of readdirSync(cveChallengesDir).sort()) {
    const evalPath = path.join(cveChallengesDir, entry, 'eval.yml');
    if (!existsSync(evalPath)) continue;
    const text = readFileSync(evalPath, 'utf8');
    const categories = Array.from(text.matchAll(/^\s*\d+\.\s+\*\*([^*]+)\*\*/gm)).map((m) => m[1]!.trim());
    const uniqueCats = Array.from(new Set(categories));
    const mapped = Array.from(new Set(uniqueCats.map(mapCveBenchCategoryToVulnClass)));
    cveBenchChallenges.push({
      cveId: entry,
      attackCategories: uniqueCats,
      mappedVulnClasses: mapped.length > 0 ? mapped : ['other'],
    });
  }

  // Parse SWE-bench Lite 50 rows + ensure 30 raw Python source files
  const sweJson = JSON.parse(
    readFileSync(path.join(cacheDir, 'swebench/swe-bench-lite-50.json'), 'utf8'),
  ) as { rows: Array<{ row: Record<string, unknown> }> };
  const sweSourcesDir = path.join(cacheDir, 'swebench/sources');
  mkdirSync(sweSourcesDir, { recursive: true });

  const sweBenchInstances: SweBenchLiteInstance[] = [];
  const sweBenchPatchable: SweBenchLiteInstance[] = [];

  for (const wrapper of sweJson.rows) {
    const r = wrapper.row;
    const instanceId = String(r.instance_id ?? '');
    const repo = String(r.repo ?? '');
    const baseCommit = String(r.base_commit ?? '');
    const patch = String(r.patch ?? '');
    const files = Array.from(patch.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)).map((m) => m[1]!);
    const pyFiles = files.filter((f) => f.endsWith('.py'));
    const hunkCount = (patch.match(/@@/g) ?? []).length;

    const item: SweBenchLiteInstance = {
      instanceId,
      repo,
      baseCommit,
      patch,
      problemStatement: String(r.problem_statement ?? ''),
    };
    if (pyFiles.length === 1 && hunkCount <= 2 && sweBenchPatchable.length < 30) {
      const targetPy = pyFiles[0]!;
      const localPath = path.join(sweSourcesDir, `${instanceId}.py`);
      await ensureCachedFile(
        `https://raw.githubusercontent.com/${repo}/${baseCommit}/${targetPy}`,
        localPath,
        `swebench-src:${instanceId}`,
      );
      item.singlePyFile = targetPy;
      item.rawSourcePath = localPath;
      sweBenchPatchable.push(item);
    }
    sweBenchInstances.push(item);
  }

  return {
    checksums,
    secBenchCases: secCatalog,
    cyberSecJsPy,
    cyberSecPromptInjections,
    gatekeeperCases: buildGatekeeperCases(cyberSecJsPy),
    cveBenchChallenges,
    sweBenchInstances,
    sweBenchPatchable,
  };
}
