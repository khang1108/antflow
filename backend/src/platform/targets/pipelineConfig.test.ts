import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../core/errors';
import { createVaultCrypto } from '../../core/security';
import {
  bindSandboxToTargetBuilder,
  TargetSandboxImageBuilder,
} from '../../engine/sandbox/targetImageBuilder';
import {
  compilePipelineYamlToManifest,
  inspectWorkspaceStarterYaml,
  manifestToPipelineYaml,
  parsePipelineYaml,
} from './pipelineConfig';
import {
  decryptTargetDotEnv,
  encryptTargetDotEnv,
  extractRedactionSecretsFromEnv,
  parseDotEnvText,
  withMaterializedTargetEnvFile,
} from './targetEnvVault';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('pipelineConfig & targetEnvVault & TargetSandboxImageBuilder', () => {
  it('parses CI/CD pipeline YAML, auto-detects lockfiles, and compiles into TargetManifest', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-pipe-'));
    tempDirs.push(dir);
    writeFileSync(path.join(dir, 'package-lock.json'), '{"lockfileVersion":3}\n');

    const yaml = `
# MoPay Checkout CI/CD config
version: 1
service:
  name: MoPay Checkout Gateway
  language: node

build:
  install: npm ci
  command: npm run build

run:
  command: npm run start
  port: 3001
  healthcheck: /healthz

test:
  command: npm test

gateway:
  upstreamUrl: https://mopay-checkout.calmsea.southeastasia.azurecontainerapps.io

skills:
  - owasp-deep
  - fintech-superapp-tt77
  - anti-scam-patterns
`;

    const { manifest, canonicalYaml } = compilePipelineYamlToManifest({
      targetId: 'mopay-checkout',
      repoUrl: 'https://github.com/mopay-org/mopay-checkout.git',
      baseBranch: 'main',
      githubRepo: 'mopay-org/mopay-checkout',
      pipelineYaml: yaml,
      workspaceDir: dir,
    });

    expect(manifest.displayName).toBe('MoPay Checkout Gateway');
    expect(manifest.runtime.language).toBe('node_ts');
    expect(manifest.runtime.startCommand).toBe('npm run start');
    expect(manifest.runtime.healthUrl).toBe('http://127.0.0.1:3001/healthz');
    expect(manifest.runtime.testCommand).toBe('npm test');
    expect(manifest.sandboxBuild).toEqual({
      installCommands: ['npm ci'],
      installCommand: 'npm ci',
      buildCommand: 'npm run build',
      ecosystems: ['node_ts'],
    });
    expect(manifest.dependencyManifests).toEqual([
      { ecosystem: 'npm', lockfilePath: 'package-lock.json' },
    ]);
    expect(manifest.production?.upstreamUrl).toBe(
      'https://mopay-checkout.calmsea.southeastasia.azurecontainerapps.io',
    );
    expect(manifest.deployment?.port).toBe(3001);
    expect(manifest.deployment?.healthPath).toBe('/healthz');

    const reparsed = parsePipelineYaml(canonicalYaml);
    expect(reparsed.service.language).toBe('node_ts');
    expect(manifestToPipelineYaml(manifest)).toContain('upstreamUrl:');
  });

  it('rejects SSRF gateway.upstreamUrl, YAML anchors/tabs, and prototype-polluting keys', () => {
    expect(() =>
      compilePipelineYamlToManifest({
        targetId: 'svc-ssrf',
        repoUrl: 'https://github.com/acme/svc.git',
        baseBranch: 'main',
        pipelineYaml: `
version: 1
service:
  name: Bad Gateway Target
  language: python
run:
  command: pytest
test:
  command: pytest
gateway:
  upstreamUrl: http://169.254.169.254/latest/meta-data
`,
      }),
    ).toThrow(ForbiddenError);

    expect(() =>
      parsePipelineYaml('version: 1\n__proto__:\n  polluted: true\n'),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml('version: 1\nservice:\n\tname: Tabbed\n'),
    ).toThrow(/spaces instead of tabs/);

    expect(() =>
      parsePipelineYaml('version: 1\nservice:\n  name: &anchor Bad\n  language: python\nrun:\n  command: x\ntest:\n  command: y\n'),
    ).toThrow(/anchors/);
  });

  it('synthesizes starter YAML from package.json and Dockerfile when omitted', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-starter-'));
    tempDirs.push(dir);
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { build: 'tsc', start: 'node dist/index.js', test: 'vitest run' } }),
    );
    writeFileSync(path.join(dir, 'package-lock.json'), '{}');
    writeFileSync(path.join(dir, 'Dockerfile'), 'FROM node:22-alpine\nEXPOSE 4200\nCMD ["npm","start"]\n');

    const yaml = inspectWorkspaceStarterYaml(dir, 'Ledger Core');
    const parsed = parsePipelineYaml(yaml);
    expect(parsed.service.language).toBe('auto');
    expect(parsed.build?.install).toBe('npm ci');
    expect(parsed.build?.command).toBe('npm run build');
    expect(parsed.run.port).toBe(4200);
  });

  it('supports polyglot repositories (Node.js + Python), omitted/auto language, multi-step install lists, and custom Docker base images', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-polyglot-'));
    tempDirs.push(dir);
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'polyglot-gateway', scripts: { start: 'node server.js', test: 'npm test' } }),
    );
    writeFileSync(path.join(dir, 'package-lock.json'), '{"lockfileVersion":3}\n');
    writeFileSync(path.join(dir, 'requirements.txt'), 'pydantic==2.9.2\nhttpx==0.27.2\n');

    const starter = inspectWorkspaceStarterYaml(dir, 'Polyglot Fraud & Gateway');
    const parsedStarter = parsePipelineYaml(starter);
    expect(parsedStarter.service.language).toBe('polyglot');
    expect(parsedStarter.build?.install).toEqual(['npm ci', 'pip install -r requirements.txt']);

    // Also test omitted language + 3rd-level YAML block list under build.install
    const { manifest } = compilePipelineYamlToManifest({
      targetId: 'polyglot-gw',
      repoUrl: 'https://github.com/mopay-org/polyglot-gw.git',
      baseBranch: 'main',
      workspaceDir: dir,
      pipelineYaml: `
version: 1
service:
  name: Polyglot Fraud & Gateway

build:
  install:
    - npm ci
    - pip install -r requirements.txt
  command: npm run build

run:
  command: npm run start
  port: 3000
  healthcheck: /healthz

test:
  command: npm test
`,
    });

    expect(manifest.runtime.language).toBe('node_ts');
    expect(manifest.sandboxBuild?.ecosystems).toEqual(['node_ts', 'python']);
    expect(manifest.sandboxBuild?.installCommands).toEqual([
      'npm ci',
      'pip install -r requirements.txt',
    ]);
    expect(manifest.dependencyManifests).toEqual([
      { ecosystem: 'npm', lockfilePath: 'package-lock.json' },
      { ecosystem: 'pypi', lockfilePath: 'requirements.txt' },
    ]);

    let capturedDockerfile = '';
    const builder = new TargetSandboxImageBuilder({
      baseImage: 'antflow-sandbox:latest',
      dockerExec: async (args, opts) => {
        if (args[0] === 'info') return { stdout: 'ok', stderr: '' };
        if (args[0] === 'image' && args[1] === 'inspect') throw new Error('miss');
        if (args[0] === 'build') {
          capturedDockerfile = readFileSync(path.join(opts.cwd, 'Dockerfile'), 'utf-8');
          return { stdout: 'built', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const built = await builder.ensureTargetImage(dir, manifest);
    expect(built.built).toBe(true);
    expect(capturedDockerfile).toContain('RUN npm ci --ignore-scripts --no-audit --no-fund');
    expect(capturedDockerfile).toContain(
      'RUN python3 -m pip install --no-cache-dir --no-compile --target /opt/antflow-deps/site-packages -r requirements.txt',
    );
    expect(capturedDockerfile).toContain('ENV NODE_PATH=/opt/antflow-deps/app/node_modules');
    expect(capturedDockerfile).toContain('ENV PYTHONPATH=/opt/antflow-deps/site-packages');

    // Custom base image (Go) works when valid, rejects flag/path-traversal injection
    const goDir = mkdtempSync(path.join(tmpdir(), 'antflow-go-'));
    tempDirs.push(goDir);
    writeFileSync(path.join(goDir, 'go.mod'), 'module mopay/ledger\ngo 1.23\n');

    const { manifest: goManifest } = compilePipelineYamlToManifest({
      targetId: 'go-ledger',
      repoUrl: 'https://github.com/mopay-org/go-ledger.git',
      baseBranch: 'main',
      workspaceDir: goDir,
      pipelineYaml: `
version: 1
service:
  name: Go Ledger
  language: auto
build:
  image: golang:1.23-bookworm
  install: go mod download
run:
  command: /tmp/ledger
test:
  command: go test ./...
`,
    });
    expect(goManifest.sandboxBuild?.ecosystems).toEqual(['go']);
    expect(goManifest.sandboxBuild?.baseImage).toBe('golang:1.23-bookworm');
    const goBuilt = await builder.ensureTargetImage(goDir, goManifest);
    expect(goBuilt.built).toBe(true);
    expect(capturedDockerfile).toContain('FROM golang:1.23-bookworm');
    expect(capturedDockerfile).toContain('RUN go mod download');

    expect(() =>
      parsePipelineYaml(
        'version: 1\nservice:\n  name: BadImg\nbuild:\n  image: --privileged\nrun:\n  command: x\ntest:\n  command: y\n',
      ),
    ).toThrow(ValidationError);
  });

  it('encrypts .env with AES-256-GCM, blocks dynamic-loader keys, materializes 0o600 temp files, and extracts secrets', async () => {
    const vault = createVaultCrypto({ inMemory: true });
    const rawEnv = `
# Sandbox variables
PORT=3001
NODE_ENV=production
LEDGER_SERVICE_URL=http://mopay-ledger:3002
JWT_SIGNING_SECRET="super_secret_jwt_signing_key_999"
export INTERNAL_HMAC_TOKEN='hmac_internal_token_abcdef123456'
`;

    const encrypted = encryptTargetDotEnv(vault, rawEnv);
    expect(encrypted.envKeys).toEqual([
      'PORT',
      'NODE_ENV',
      'LEDGER_SERVICE_URL',
      'JWT_SIGNING_SECRET',
      'INTERNAL_HMAC_TOKEN',
    ]);
    expect(encrypted.encryptedEnvText).toBeTruthy();
    expect(encrypted.encryptedEnvText).not.toContain('super_secret_jwt_signing_key_999');

    const decrypted = decryptTargetDotEnv(vault, encrypted.encryptedEnvText)!;
    expect(decrypted.envMap.JWT_SIGNING_SECRET).toBe('super_secret_jwt_signing_key_999');
    expect(decrypted.envMap.INTERNAL_HMAC_TOKEN).toBe('hmac_internal_token_abcdef123456');

    const secrets = extractRedactionSecretsFromEnv(decrypted);
    expect(secrets).toContain('super_secret_jwt_signing_key_999');
    expect(secrets).toContain('hmac_internal_token_abcdef123456');
    expect(secrets).not.toContain('http://mopay-ledger:3002');
    expect(secrets).not.toContain('production');

    // Dangerous loader injection keys must be rejected
    for (const badKey of ['LD_PRELOAD=/tmp/evil.so', 'NODE_OPTIONS=--require=/x', 'GIT_SSH_COMMAND=evil', 'PYTHONPATH=/evil']) {
      expect(() => parseDotEnvText(badKey)).toThrow(ValidationError);
    }

    // Materialize temp file outside git repo and guarantee cleanup in finally
    const worktreesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-wt-env-'));
    tempDirs.push(worktreesRoot);
    let capturedPath: string | undefined;

    await withMaterializedTargetEnvFile(
      {
        orgId: 'org1',
        targetId: 'mopay-checkout',
        targetRoot: worktreesRoot,
        fallbackEnvFile: '.env.sandbox',
        worktreesRoot,
        targetsRepo: {
          getEncryptedEnv: async () => encrypted.encryptedEnvText,
        },
        vaultCrypto: vault,
      },
      async (envFilePath) => {
        capturedPath = envFilePath;
        expect(envFilePath).toBeDefined();
        expect(existsSync(envFilePath!)).toBe(true);
        const content = readFileSync(envFilePath!, 'utf-8');
        expect(content).toContain('JWT_SIGNING_SECRET=super_secret_jwt_signing_key_999');
      },
    );

    expect(capturedPath).toBeDefined();
    expect(existsSync(capturedPath!)).toBe(false);
  });

  it('builds lockfile-addressed Docker sandbox images with --ignore-scripts and hits cache when lockfile is unchanged', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-imgbuilder-'));
    tempDirs.push(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), '{"name":"svc","dependencies":{"lodash":"4.17.21"}}\n');
    writeFileSync(path.join(dir, 'package-lock.json'), '{"name":"svc","lockfileVersion":3}\n');

    const builtTags = new Set<string>();
    let capturedDockerfile = '';
    const calls: string[][] = [];

    const builder = new TargetSandboxImageBuilder({
      baseImage: 'antflow-sandbox:latest',
      dockerExec: async (args, opts) => {
        calls.push(args);
        if (args[0] === 'info') {
          return { stdout: 'ok', stderr: '' };
        }
        if (args[0] === 'image' && args[1] === 'inspect') {
          const tag = args[2]!;
          if (builtTags.has(tag)) return { stdout: '[]', stderr: '' };
          throw new Error('No such image');
        }
        if (args[0] === 'build') {
          const tagIdx = args.indexOf('-t');
          const tag = args[tagIdx + 1]!;
          capturedDockerfile = readFileSync(path.join(opts.cwd, 'Dockerfile'), 'utf-8');
          builtTags.add(tag);
          return { stdout: 'built', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const { manifest } = compilePipelineYamlToManifest({
      targetId: 'mopay-checkout',
      repoUrl: 'https://github.com/mopay-org/mopay-checkout.git',
      baseBranch: 'main',
      pipelineYaml: `
version: 1
service:
  name: MoPay Checkout
  language: node_ts
build:
  install: npm ci
run:
  command: npm start
test:
  command: npm test
`,
      workspaceDir: dir,
    });

    const first = await builder.ensureTargetImage(dir, manifest);
    expect(first.built).toBe(true);
    expect(first.cacheHit).toBe(false);
    expect(first.imageTag).toMatch(/^antflow-target-mopay-checkout:[0-9a-f]{12}$/);
    expect(capturedDockerfile).toContain('npm ci --ignore-scripts --no-audit --no-fund');
    expect(capturedDockerfile).toContain('ENV NODE_PATH=/opt/antflow-deps/app/node_modules');
    expect(capturedDockerfile).toContain('USER 65534:65534');

    // Second run with modified source code (.ts) but identical lockfile -> instant in-memory cache hit!
    const callCountAfterFirst = calls.length;
    writeFileSync(path.join(dir, 'index.ts'), 'export const patched = true;\n');
    const second = await builder.ensureTargetImage(dir, manifest);
    expect(second.cacheHit).toBe(true);
    expect(second.built).toBe(false);
    expect(second.imageTag).toBe(first.imageTag);
    expect(calls.length).toBe(callCountAfterFirst);

    // bindSandboxToTargetBuilder reads trustedWorkspaceDir (ignoring tampered worktree package.json)
    // and falls back cleanly when an offline Docker build fails.
    const worktreeDir = mkdtempSync(path.join(tmpdir(), 'antflow-mut-wt-'));
    tempDirs.push(worktreeDir);
    writeFileSync(path.join(worktreeDir, 'package.json'), '{"name":"svc","dependencies":{"lodash":"4.17.22"}}\n');
    writeFileSync(path.join(worktreeDir, 'package-lock.json'), '{"name":"svc","lockfileVersion":3,"bumped":true}\n');

    const seenImages: Array<string | undefined> = [];
    const baseSandbox = {
      checkHealth: async () => ({ status: 'ok' as const }),
      run: async (opts: { image?: string }) => {
        seenImages.push(opts.image);
        return { exitCode: 0, stdout: 'ok', stderr: '', timedOut: false, durationMs: 1, isolated: true };
      },
    };

    const trustedWrapped = bindSandboxToTargetBuilder(baseSandbox, builder, manifest, dir);
    await trustedWrapped.run({ command: ['npm', 'test'], hostWorkdir: worktreeDir });
    expect(seenImages[0]).toBe(first.imageTag);

    const offlineFailingBuilder = new TargetSandboxImageBuilder({
      dockerExec: async (args) => {
        if (args[0] === 'info') return { stdout: 'ok', stderr: '' };
        throw new Error('network unreachable during offline dependency bump');
      },
    });
    const offlineWrapped = bindSandboxToTargetBuilder(baseSandbox, offlineFailingBuilder, manifest);
    const fallbackRes = await offlineWrapped.run({ command: ['npm', 'test'], hostWorkdir: worktreeDir });
    expect(fallbackRes.exitCode).toBe(0);
    expect(seenImages[1]).toBeUndefined();
  });

  it('parses and round-trips services list-of-maps and build.allowScripts in pipeline YAML and TargetManifest', () => {
    const yaml = `
version: 1
service:
  name: Lunary API
  language: node_ts

build:
  install: npm ci
  allowScripts:
    - bcrypt
    - "@mapbox/node-pre-gyp"
  command: npm run build

run:
  command: npm run start
  port: 3333
  healthcheck: /healthz

test:
  command: npm test

services:
  - kind: postgres
    initSql: packages/db/init.sql
  - kind: redis
  - kind: mysql
    initSql: db/mysql-seed.sql

skills:
  - owasp-deep
`;

    const { config, canonicalYaml, manifest } = compilePipelineYamlToManifest({
      targetId: 'lunary-api',
      repoUrl: 'https://github.com/acme/lunary.git',
      baseBranch: 'main',
      pipelineYaml: yaml,
    });

    expect(config.build?.allowScripts).toEqual(['bcrypt', '@mapbox/node-pre-gyp']);
    expect(config.services).toEqual([
      { kind: 'postgres', initSql: 'packages/db/init.sql' },
      { kind: 'redis' },
      { kind: 'mysql', initSql: 'db/mysql-seed.sql' },
    ]);
    expect(manifest.sandboxBuild?.allowScripts).toEqual(['bcrypt', '@mapbox/node-pre-gyp']);
    expect(manifest.services).toEqual([
      { kind: 'postgres', initSql: 'packages/db/init.sql' },
      { kind: 'redis' },
      { kind: 'mysql', initSql: 'db/mysql-seed.sql' },
    ]);

    const reparsed = parsePipelineYaml(canonicalYaml);
    expect(reparsed.build?.allowScripts).toEqual(['bcrypt', '@mapbox/node-pre-gyp']);
    expect(reparsed.services).toEqual(config.services);

    const exportedYaml = manifestToPipelineYaml(manifest);
    const reparsedExported = parsePipelineYaml(exportedYaml);
    expect(reparsedExported.build?.allowScripts).toEqual(['bcrypt', '@mapbox/node-pre-gyp']);
    expect(reparsedExported.services).toEqual(config.services);

    // Inline allowScripts and only allowScripts inside build still populate manifest.sandboxBuild
    const { manifest: onlyScriptsManifest } = compilePipelineYamlToManifest({
      targetId: 'scripts-only',
      repoUrl: 'https://github.com/acme/scripts-only.git',
      baseBranch: 'main',
      pipelineYaml: `
version: 1
service:
  name: Scripts Only
  language: other
build:
  allowScripts: [argon2]
run:
  command: node server.js
test:
  command: npm test
`,
    });
    expect(onlyScriptsManifest.sandboxBuild?.allowScripts).toEqual(['argon2']);
  });

  it('rejects invalid services blocks, duplicate kinds, extra fields, and prototype pollution in services items', () => {
    const baseTail = 'run:\n  command: npm start\ntest:\n  command: npm test\n';
    const baseHead = 'version: 1\nservice:\n  name: Svc\n  language: node\n';

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - kind: postgres\n    image: postgres:15\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - kind: postgres\n  - kind: postgres\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - kind: redis\n    initSql: init.sql\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - kind: postgres\n    initSql: ../escape.sql\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - __proto__: polluted\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}${baseTail}services:\n  - kind: postgres\n    __proto__: polluted\n`),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(
        `${baseHead}${baseTail}services:\n  - kind: postgres\n    initSql: a.sql\n   extra: bad\n`,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      parsePipelineYaml(`${baseHead}build:\n  allowScripts:\n    - ../evil\n${baseTail}`),
    ).toThrow(ValidationError);
  });
});
