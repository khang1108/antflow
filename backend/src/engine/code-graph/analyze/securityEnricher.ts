import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import type { RouteInputField, TechnicalIoEffect } from '../../../contracts/types';
import type {
  ExtractedSchemaDef,
  FileExtraction,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  RouterMountHint,
} from '../types';

const MAX_REEXPORT_DEPTH = 5;
const MAX_TRANSITIVE_EFFECT_DEPTH = 6;

interface TsPathAliasConfig {
  baseUrl: string;
  paths: Record<string, string[]>;
}

function isContainedInsideRoot(rootReal: string, candidatePath: string): boolean {
  try {
    if (!existsSync(candidatePath)) return false;
    const candReal = realpathSync(candidatePath);
    const rel = path.relative(rootReal, candReal);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

function loadTsPathAliasConfig(workspaceRoot?: string): TsPathAliasConfig | null {
  if (!workspaceRoot) return null;
  let rootReal: string;
  try {
    if (!existsSync(workspaceRoot)) return null;
    rootReal = realpathSync(workspaceRoot);
  } catch {
    return null;
  }

  const tsconfigPath = path.join(rootReal, 'tsconfig.json');
  if (!isContainedInsideRoot(rootReal, tsconfigPath)) return null;

  const readContainedCompilerOptions = (
    cfgPath: string,
    depth = 0,
  ): { baseUrl?: string; paths?: Record<string, string[]>; cfgDir: string } | null => {
    if (depth > 2 || !isContainedInsideRoot(rootReal, cfgPath)) return null;
    const parsed = ts.readConfigFile(cfgPath, ts.sys.readFile);
    if (parsed.error || !parsed.config || typeof parsed.config !== 'object') return null;

    const rawCfg = parsed.config as {
      extends?: unknown;
      compilerOptions?: { baseUrl?: unknown; paths?: unknown };
    };
    const cfgDir = path.dirname(cfgPath);

    let parentOpts: { baseUrl?: string; paths?: Record<string, string[]>; cfgDir: string } | null = null;
    if (typeof rawCfg.extends === 'string' && rawCfg.extends.startsWith('.')) {
      const extCandidate = rawCfg.extends.endsWith('.json')
        ? path.resolve(cfgDir, rawCfg.extends)
        : path.resolve(cfgDir, `${rawCfg.extends}.json`);
      parentOpts = readContainedCompilerOptions(extCandidate, depth + 1);
    }

    const co = rawCfg.compilerOptions;
    const ownBaseUrl = typeof co?.baseUrl === 'string' ? co.baseUrl : undefined;
    let ownPaths: Record<string, string[]> | undefined;
    if (co?.paths && typeof co.paths === 'object' && !Array.isArray(co.paths)) {
      ownPaths = {};
      for (const [k, v] of Object.entries(co.paths as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          const strs = v.filter((item): item is string => typeof item === 'string');
          if (strs.length > 0) ownPaths[k] = strs;
        }
      }
    }

    return {
      baseUrl: ownBaseUrl ?? parentOpts?.baseUrl,
      paths: ownPaths ?? parentOpts?.paths,
      cfgDir: ownBaseUrl || ownPaths ? cfgDir : (parentOpts?.cfgDir ?? cfgDir),
    };
  };

  const resolvedOpts = readContainedCompilerOptions(tsconfigPath);
  if (!resolvedOpts || (!resolvedOpts.baseUrl && !resolvedOpts.paths)) {
    return null;
  }

  const absBase = path.resolve(resolvedOpts.cfgDir, resolvedOpts.baseUrl ?? '.');
  const relBase = path.relative(rootReal, absBase).replace(/\\/g, '/');
  if (relBase.startsWith('..') || path.isAbsolute(relBase)) {
    return null;
  }

  return {
    baseUrl: relBase || '.',
    paths: resolvedOpts.paths ?? {},
  };
}

function probeCandidateInKnownFiles(
  rawCandidate: string,
  knownFiles: ReadonlySet<string>,
): string | null {
  const normalized = path.posix.normalize(rawCandidate).replace(/^\.\//, '');
  if (!normalized || normalized.startsWith('..')) return null;

  const candidates: string[] = [normalized];

  // Support TypeScript NodeNext ESM `.js` / `.mjs` / `.jsx` specifiers resolving to `.ts` / `.mts` / `.tsx`
  if (/\.(?:c|m)?jsx?$/i.test(normalized)) {
    const stem = normalized.replace(/\.(?:c|m)?jsx?$/i, '');
    candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.cts`);
  }

  candidates.push(
    `${normalized}.ts`,
    `${normalized}.tsx`,
    `${normalized}.mts`,
    `${normalized}.cts`,
    `${normalized}.js`,
    `${normalized}.jsx`,
    `${normalized}.mjs`,
    `${normalized}.py`,
    `${normalized}/index.ts`,
    `${normalized}/index.tsx`,
    `${normalized}/index.js`,
    `${normalized}/index.mjs`,
    `${normalized}/__init__.py`,
  );

  for (const cand of candidates) {
    const clean = cand.replace(/^\.\//, '');
    if (knownFiles.has(clean)) {
      return clean;
    }
  }
  return null;
}

function resolveModuleSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: ReadonlySet<string>,
  tsPathConfig: TsPathAliasConfig | null,
): string | null {
  if (!specifier || specifier.startsWith('node:')) return null;
  const fromDir = path.posix.dirname(fromFile);

  // 1. Relative TS/JS or Python relative import
  if (specifier.startsWith('.')) {
    if (specifier.includes('/') || specifier === '.' || specifier === '..') {
      const joined = path.posix.join(fromDir, specifier);
      return probeCandidateInKnownFiles(joined, knownFiles);
    }
    // Python relative import like ".routes" or "..auth"
    const dotsMatch = /^(\.+)(.*)$/.exec(specifier);
    if (dotsMatch) {
      const upLevels = (dotsMatch[1]?.length ?? 1) - 1;
      const modPart = (dotsMatch[2] ?? '').replace(/\./g, '/');
      let baseDir = fromDir;
      for (let i = 0; i < upLevels; i += 1) {
        baseDir = path.posix.dirname(baseDir);
      }
      return probeCandidateInKnownFiles(path.posix.join(baseDir, modPart), knownFiles);
    }
    return null;
  }

  // 2. tsconfig.json `paths` aliases & `baseUrl`
  if (tsPathConfig) {
    for (const [pattern, targets] of Object.entries(tsPathConfig.paths)) {
      const starIdx = pattern.indexOf('*');
      if (starIdx === -1) {
        if (pattern === specifier) {
          for (const tgt of targets) {
            const mapped = path.posix.join(tsPathConfig.baseUrl, tgt);
            const hit = probeCandidateInKnownFiles(mapped, knownFiles);
            if (hit) return hit;
          }
        }
      } else {
        const prefix = pattern.slice(0, starIdx);
        const suffix = pattern.slice(starIdx + 1);
        if (
          specifier.startsWith(prefix) &&
          specifier.endsWith(suffix) &&
          specifier.length >= prefix.length + suffix.length
        ) {
          const wildcardMatch = specifier.slice(prefix.length, specifier.length - suffix.length);
          for (const tgt of targets) {
            const replaced = tgt.replace('*', wildcardMatch);
            const mapped = path.posix.join(tsPathConfig.baseUrl, replaced);
            const hit = probeCandidateInKnownFiles(mapped, knownFiles);
            if (hit) return hit;
          }
        }
      }
    }

    if (tsPathConfig.baseUrl) {
      const viaBaseUrl = probeCandidateInKnownFiles(
        path.posix.join(tsPathConfig.baseUrl, specifier),
        knownFiles,
      );
      if (viaBaseUrl) return viaBaseUrl;
    }
  }

  // 3. Python package-style dotted or top-level module import (e.g. `app.routes.docs` or `auth`)
  if (!specifier.includes('/')) {
    const dottedAsPath = specifier.replace(/\./g, '/');
    const rootHit = probeCandidateInKnownFiles(dottedAsPath, knownFiles);
    if (rootHit) return rootHit;
    if (fromFile.endsWith('.py')) {
      const siblingHit = probeCandidateInKnownFiles(path.posix.join(fromDir, dottedAsPath), knownFiles);
      if (siblingHit) return siblingHit;
    }
  }

  return null;
}

function mergeInputFields(
  existing: readonly RouteInputField[] | undefined,
  incoming: readonly RouteInputField[],
): RouteInputField[] {
  const map = new Map<string, RouteInputField>();
  for (const f of existing ?? []) {
    map.set(`${f.source ?? 'body'}:${f.name}`, f);
  }
  for (const f of incoming) {
    const key = `${f.source ?? 'body'}:${f.name}`;
    const prev = map.get(key);
    if (!prev || (prev.validator === 'route_param' && f.validator !== 'route_param')) {
      map.set(key, f);
    }
  }
  return Array.from(map.values());
}

function extractRoutePathParams(routePath: string): RouteInputField[] {
  const fields: RouteInputField[] = [];
  const seen = new Set<string>();
  for (const m of routePath.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)(?::[^}]+)?\}/g)) {
    const pName = m[1] ?? m[2];
    if (pName && !seen.has(pName)) {
      seen.add(pName);
      fields.push({
        name: pName,
        type: 'string',
        required: true,
        source: 'params',
        validator: 'route_param',
      });
    }
  }
  return fields;
}

function enclosingClassOfCaller(callerId: string): { file: string; className: string; classId: string } | null {
  if (callerId.startsWith('class:')) {
    const rest = callerId.slice('class:'.length);
    const sep = rest.lastIndexOf(':');
    if (sep <= 0) return null;
    const file = rest.slice(0, sep);
    const className = rest.slice(sep + 1);
    return { file, className, classId: callerId };
  }
  if (callerId.startsWith('fn:')) {
    const rest = callerId.slice('fn:'.length);
    const sep = rest.lastIndexOf(':');
    if (sep <= 0) return null;
    const file = rest.slice(0, sep);
    const symbol = rest.slice(sep + 1);
    const dotIdx = symbol.indexOf('.');
    if (dotIdx <= 0) return null;
    const className = symbol.slice(0, dotIdx);
    return { file, className, classId: `class:${file}:${className}` };
  }
  return null;
}

export interface MergeExtractionsOptions {
  workspaceRoot?: string;
}

export function mergeAndEnrichExtractions(
  extractions: readonly FileExtraction[],
  options?: MergeExtractionsOptions,
): {
  nodes: RawCodeGraphNode[];
  edges: RawCodeGraphEdge[];
} {
  const nodesMap = new Map<string, RawCodeGraphNode>();
  const edgeKeys = new Set<string>();
  const edges: RawCodeGraphEdge[] = [];
  const knownFiles = new Set(extractions.map((e) => e.relativePath));
  const tsPathConfig = loadTsPathAliasConfig(options?.workspaceRoot);

  const addNode = (node: RawCodeGraphNode) => {
    if (!nodesMap.has(node.id)) {
      nodesMap.set(node.id, node);
    }
  };

  const addEdge = (edge: RawCodeGraphEdge) => {
    const key = `${edge.source}|${edge.target}|${edge.relation}`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push(edge);
    }
  };

  for (const ext of extractions) {
    for (const node of ext.nodes) addNode(node);
    for (const edge of ext.edges) addEdge(edge);
  }

  // Index functions, classes, methods, schemas, and declared symbols per file
  const nodesByBareName = new Map<string, RawCodeGraphNode[]>();
  const fnNodeByFileAndSymbol = new Map<string, RawCodeGraphNode>();
  const classNodeByFileAndName = new Map<string, RawCodeGraphNode>();
  const classesByName = new Map<string, RawCodeGraphNode[]>();
  const declaredSymbolsByFile = new Map<string, Set<string>>();
  const schemasByFileAndName = new Map<string, ExtractedSchemaDef>();
  const schemasByName = new Map<string, ExtractedSchemaDef[]>();
  const propertyTypeMap = new Map<string, string>(); // `${ownerId}:${propName}` -> typeName

  const markDeclaredSymbol = (file: string, sym: string) => {
    const set = declaredSymbolsByFile.get(file) ?? new Set<string>();
    set.add(sym);
    declaredSymbolsByFile.set(file, set);
  };

  for (const node of nodesMap.values()) {
    if (node.kind === 'function') {
      const bare = node.label.replace(/^\./, '').replace(/\(\)$/, '');
      const list = nodesByBareName.get(bare) ?? [];
      list.push(node);
      nodesByBareName.set(bare, list);

      const prefix = `fn:${node.sourceFile}:`;
      if (node.id.startsWith(prefix)) {
        const symPart = node.id.slice(prefix.length);
        fnNodeByFileAndSymbol.set(`${node.sourceFile}:${symPart}`, node);
        if (!symPart.includes('.')) {
          markDeclaredSymbol(node.sourceFile, symPart);
        }
      }
    } else if (node.kind === 'class') {
      const bare = node.label;
      const list = nodesByBareName.get(bare) ?? [];
      list.push(node);
      nodesByBareName.set(bare, list);

      classNodeByFileAndName.set(`${node.sourceFile}:${bare}`, node);
      const clsList = classesByName.get(bare) ?? [];
      clsList.push(node);
      classesByName.set(bare, clsList);
      markDeclaredSymbol(node.sourceFile, bare);
    }
  }

  for (const ext of extractions) {
    for (const propType of ext.propertyTypes ?? []) {
      propertyTypeMap.set(`${propType.ownerId}:${propType.propertyName}`, propType.typeName);
    }
    for (const schema of ext.schemas ?? []) {
      schemasByFileAndName.set(`${schema.sourceFile}:${schema.name}`, schema);
      const sList = schemasByName.get(schema.name) ?? [];
      sList.push(schema);
      schemasByName.set(schema.name, sList);
      markDeclaredSymbol(schema.sourceFile, schema.name);
    }
    // Also treat routers/stores declared in a file (e.g. `export const adminRouter = Router()`) as declared in that file
    for (const node of ext.nodes) {
      if (node.kind === 'state_store') {
        markDeclaredSymbol(ext.relativePath, node.label);
      } else if (node.kind === 'entry_http' && node.metadata?.routerVar) {
        markDeclaredSymbol(ext.relativePath, node.metadata.routerVar);
      }
    }
  }

  // Index barrel re-exports per file
  const reExportsByFile = new Map<
    string,
    Array<{ targetFile: string; exportedName: string; sourceName: string }>
  >();

  for (const ext of extractions) {
    if (!ext.reExports || ext.reExports.length === 0) continue;
    const list = reExportsByFile.get(ext.relativePath) ?? [];
    for (const reExp of ext.reExports) {
      const targetFile = resolveModuleSpecifier(
        reExp.fromFile,
        reExp.specifier,
        knownFiles,
        tsPathConfig,
      );
      if (!targetFile) continue;
      addEdge({
        source: `file:${ext.relativePath}`,
        target: `file:${targetFile}`,
        relation: 'imports',
        confidence: 'EXTRACTED',
      });
      for (const exp of reExp.exportedNames) {
        list.push({
          targetFile,
          exportedName: exp.exportedName,
          sourceName: exp.sourceName,
        });
      }
    }
    if (list.length > 0) {
      reExportsByFile.set(ext.relativePath, list);
    }
  }

  const resolveSymbolDefinition = (
    startFile: string,
    symbolName: string,
    depth = 0,
    visited = new Set<string>(),
  ): { definingFile: string; symbolName: string } => {
    const visitKey = `${startFile}:${symbolName}`;
    if (depth > MAX_REEXPORT_DEPTH || visited.has(visitKey)) {
      return { definingFile: startFile, symbolName };
    }
    visited.add(visitKey);

    if (
      symbolName !== '*' &&
      symbolName !== 'default' &&
      declaredSymbolsByFile.get(startFile)?.has(symbolName)
    ) {
      return { definingFile: startFile, symbolName };
    }

    const reExps = reExportsByFile.get(startFile);
    if (!reExps || reExps.length === 0) {
      return { definingFile: startFile, symbolName };
    }

    // 1. Explicit named re-export (`export { Foo as Bar } from './foo'`)
    for (const r of reExps) {
      if (r.exportedName === symbolName && r.exportedName !== '*') {
        if (r.sourceName === '*') {
          return { definingFile: r.targetFile, symbolName: '*' };
        }
        return resolveSymbolDefinition(r.targetFile, r.sourceName, depth + 1, visited);
      }
    }

    // 2. Wildcard barrel re-export (`export * from './foo'`)
    if (symbolName !== '*') {
      for (const r of reExps) {
        if (r.exportedName === '*') {
          const sub = resolveSymbolDefinition(r.targetFile, symbolName, depth + 1, new Set(visited));
          if (declaredSymbolsByFile.get(sub.definingFile)?.has(sub.symbolName)) {
            return sub;
          }
        }
      }
    }

    return { definingFile: startFile, symbolName };
  };

  // Resolve imports (relative, tsconfig alias, Python package, and barrel re-exports)
  const importedSymbolMap = new Map<string, { definingFile: string; symbolName: string }>();
  const importedFilesByFile = new Map<string, Set<string>>();

  for (const ext of extractions) {
    const fileImports = new Set<string>();
    for (const imp of ext.imports) {
      const directTarget = resolveModuleSpecifier(
        imp.fromFile,
        imp.specifier,
        knownFiles,
        tsPathConfig,
      );
      if (!directTarget) continue;
      fileImports.add(directTarget);
      addEdge({
        source: `file:${ext.relativePath}`,
        target: `file:${directTarget}`,
        relation: 'imports',
        confidence: 'EXTRACTED',
      });
      for (const sym of imp.importedNames) {
        const resolved = resolveSymbolDefinition(directTarget, sym.exportedName);
        importedSymbolMap.set(`${ext.relativePath}:${sym.localName}`, resolved);
        fileImports.add(resolved.definingFile);
      }
    }
    importedFilesByFile.set(ext.relativePath, fileImports);
  }

  const resolveClassLocation = (
    fromFile: string,
    typeName: string,
  ): { file: string; className: string } | null => {
    if (classNodeByFileAndName.has(`${fromFile}:${typeName}`)) {
      return { file: fromFile, className: typeName };
    }
    const imported = importedSymbolMap.get(`${fromFile}:${typeName}`);
    if (imported) {
      const clsName = imported.symbolName === 'default' || imported.symbolName === '*'
        ? typeName
        : imported.symbolName;
      if (classNodeByFileAndName.has(`${imported.definingFile}:${clsName}`)) {
        return { file: imported.definingFile, className: clsName };
      }
    }
    const globalMatches = classesByName.get(typeName);
    if (globalMatches && globalMatches.length === 1 && globalMatches[0]) {
      return { file: globalMatches[0].sourceFile, className: globalMatches[0].label };
    }
    return null;
  };

  // Resolve intra-class, DI property/parameter, cross-file, and intra-file calls
  for (const ext of extractions) {
    const callerImports = importedFilesByFile.get(ext.relativePath) ?? new Set<string>();

    for (const call of ext.unresolvedCalls) {
      let resolvedTarget: RawCodeGraphNode | undefined;
      let resolvedConfidence: 'EXTRACTED' | 'INFERRED' = 'EXTRACTED';

      const encClass = enclosingClassOfCaller(call.callerId);

      // 1. Intra-class `this.helper()` / `self.helper()`
      if (call.qualifier === 'this' || call.qualifier === 'self' || call.qualifier === 'cls') {
        if (encClass) {
          resolvedTarget = fnNodeByFileAndSymbol.get(
            `${encClass.file}:${encClass.className}.${call.calleeName}`,
          );
        }
        if (!resolvedTarget) {
          resolvedTarget = fnNodeByFileAndSymbol.get(`${ext.relativePath}:${call.calleeName}`);
        }
      }

      // 2. DI class property `this.<prop>.<method>()` / `self.<prop>.<method>()`
      if (!resolvedTarget && call.qualifier) {
        const selfPropMatch = /^(?:this|self|cls)\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(call.qualifier);
        if (selfPropMatch?.[1]) {
          const propName = selfPropMatch[1];
          const typeName =
            (encClass ? propertyTypeMap.get(`${encClass.classId}:${propName}`) : undefined) ??
            propertyTypeMap.get(`${call.callerId}:${propName}`);
          if (typeName) {
            const clsLoc = resolveClassLocation(ext.relativePath, typeName);
            if (clsLoc) {
              resolvedTarget = fnNodeByFileAndSymbol.get(
                `${clsLoc.file}:${clsLoc.className}.${call.calleeName}`,
              );
            }
          }
        }
      }

      // 3. DI parameter / local instance `<svc>.<method>()` or namespace/object import `<mod>.<fn>()`
      if (!resolvedTarget && call.qualifier && !call.qualifier.includes('.')) {
        const paramType = propertyTypeMap.get(`${call.callerId}:${call.qualifier}`);
        if (paramType) {
          const clsLoc = resolveClassLocation(ext.relativePath, paramType);
          if (clsLoc) {
            resolvedTarget = fnNodeByFileAndSymbol.get(
              `${clsLoc.file}:${clsLoc.className}.${call.calleeName}`,
            );
          }
        }

        if (!resolvedTarget) {
          const qualImp = importedSymbolMap.get(`${ext.relativePath}:${call.qualifier}`);
          if (qualImp) {
            if (qualImp.symbolName !== '*' && qualImp.symbolName !== 'default') {
              resolvedTarget = fnNodeByFileAndSymbol.get(
                `${qualImp.definingFile}:${qualImp.symbolName}.${call.calleeName}`,
              );
            }
            if (!resolvedTarget) {
              const throughBarrel = resolveSymbolDefinition(qualImp.definingFile, call.calleeName);
              resolvedTarget = fnNodeByFileAndSymbol.get(
                `${throughBarrel.definingFile}:${throughBarrel.symbolName}`,
              );
            }
          }
        }
      }

      // 4. Direct named / aliased / barrel-resolved / same-file / unique global function call
      if (!resolvedTarget) {
        if (!call.qualifier) {
          const directImp = importedSymbolMap.get(`${ext.relativePath}:${call.calleeName}`);
          if (directImp && directImp.symbolName !== '*' && directImp.symbolName !== 'default') {
            resolvedTarget = fnNodeByFileAndSymbol.get(
              `${directImp.definingFile}:${directImp.symbolName}`,
            );
          }
        }

        if (!resolvedTarget) {
          const candidates = nodesByBareName.get(call.calleeName);
          if (candidates && candidates.length > 0) {
            const directFile = importedSymbolMap.get(
              `${ext.relativePath}:${call.calleeName}`,
            )?.definingFile;
            const rootQual = call.qualifier?.split('.')[0];
            const qualifierFile = rootQual
              ? importedSymbolMap.get(`${ext.relativePath}:${rootQual}`)?.definingFile
              : undefined;

            const preferred =
              candidates.find((c) => c.sourceFile === directFile || c.sourceFile === qualifierFile) ??
              candidates.find((c) => c.sourceFile === ext.relativePath) ??
              candidates.find((c) => callerImports.has(c.sourceFile));

            if (preferred) {
              resolvedTarget = preferred;
              resolvedConfidence = 'EXTRACTED';
            } else if (candidates.length === 1) {
              resolvedTarget = candidates[0];
              resolvedConfidence = 'INFERRED';
            }
          }
        }
      }

      if (resolvedTarget && resolvedTarget.id !== call.callerId) {
        addEdge({
          source: call.callerId,
          target: resolvedTarget.id,
          relation: 'calls',
          confidence: resolvedConfidence,
          location: call.location,
        });
      }
    }
  }

  // Resolve router mounts and propagate GUARDED_BY middleware chains from parent routers to leaf routes
  const allMounts: RouterMountHint[] = extractions.flatMap((e) => e.mounts);
  const entryNodes = Array.from(nodesMap.values()).filter((n) => n.kind.startsWith('entry_'));

  const ensureMiddleware = (guardName: string, sourceFile: string, line: number): string => {
    const mwId = `mw:${guardName}`;
    addNode({
      id: mwId,
      label: guardName,
      kind: 'middleware',
      sourceFile,
      line,
      metadata: { guardName },
    });
    return mwId;
  };

  // 1) Direct file-level global middleware `.use(mw)` on the same router var before the route
  for (const entry of entryNodes) {
    const routerVar = entry.metadata?.routerVar;
    if (!routerVar) continue;
    for (const mount of allMounts) {
      if (
        mount.mountFile === entry.sourceFile &&
        mount.childTargetHint === '*' &&
        mount.parentRouterName === routerVar &&
        mount.mountLine <= entry.line
      ) {
        for (const mw of mount.middlewares) {
          const mwId = ensureMiddleware(mw, mount.mountFile, mount.mountLine);
          addEdge({
            source: entry.id,
            target: mwId,
            relation: 'guarded_by',
            confidence: 'INFERRED',
            location: `${mount.mountFile}:${mount.mountLine}`,
          });
        }
      }
    }
  }

  // 2) Cross-file (and same-file) mounted routers: `app.use('/admin', requireRole(...), adminRouter)`
  for (const mount of allMounts) {
    if (mount.childTargetHint === '*') continue;
    const baseHint = mount.childTargetHint.split('.')[0] ?? mount.childTargetHint;
    const targetFile =
      importedSymbolMap.get(`${mount.mountFile}:${mount.childTargetHint}`)?.definingFile ??
      importedSymbolMap.get(`${mount.mountFile}:${baseHint}`)?.definingFile ??
      (declaredSymbolsByFile.get(mount.mountFile)?.has(baseHint) ? mount.mountFile : undefined);
    if (!targetFile) continue;

    const inheritedFromParent = allMounts
      .filter(
        (m) =>
          m.mountFile === mount.mountFile &&
          m.mountFunctionId === mount.mountFunctionId &&
          m.parentRouterName === mount.parentRouterName &&
          m.childTargetHint === '*' &&
          m.mountLine <= mount.mountLine,
      )
      .flatMap((m) => m.middlewares);

    const combinedGuards = Array.from(new Set([...inheritedFromParent, ...mount.middlewares]));
    const childEntries = entryNodes.filter((e) => {
      if (e.sourceFile !== targetFile) return false;
      if (targetFile === mount.mountFile && e.metadata?.routerVar) {
        return e.metadata.routerVar === baseHint;
      }
      return true;
    });

    for (const entry of childEntries) {
      addEdge({
        source: mount.mountFunctionId,
        target: entry.id,
        relation: 'mounts',
        confidence: 'EXTRACTED',
        location: `${mount.mountFile}:${mount.mountLine}`,
      });

      if (mount.prefix && entry.metadata?.routePath && !entry.metadata.routePath.startsWith(mount.prefix)) {
        const joinedRoute = path.posix.join('/', mount.prefix, entry.metadata.routePath);
        entry.metadata.routePath = joinedRoute;
        if (entry.metadata.httpMethod) {
          entry.label = `${entry.metadata.httpMethod} ${joinedRoute}`;
        }
        const prefixParams = extractRoutePathParams(joinedRoute);
        if (prefixParams.length > 0) {
          entry.metadata.inputSchemaFields = mergeInputFields(
            entry.metadata.inputSchemaFields,
            prefixParams,
          );
        }
      }

      for (const mw of combinedGuards) {
        const mwId = ensureMiddleware(mw, mount.mountFile, mount.mountLine);
        addEdge({
          source: entry.id,
          target: mwId,
          relation: 'guarded_by',
          confidence: 'EXTRACTED',
          location: `${mount.mountFile}:${mount.mountLine}`,
        });
      }
    }
  }

  // Build forward call adjacency and direct write source set for schema & transitive effect enrichment
  const callsAdj = new Map<string, string[]>();
  const resolvedCallsBySite = new Map<string, string[]>();
  const writeEdgesBySource = new Map<string, RawCodeGraphEdge[]>();
  const directWriteSources = new Set<string>();

  for (const edge of edges) {
    if (edge.relation === 'calls') {
      const list = callsAdj.get(edge.source) ?? [];
      list.push(edge.target);
      callsAdj.set(edge.source, list);
      if (edge.location) {
        const siteKey = `${edge.source}|${edge.location}`;
        const siteTargets = resolvedCallsBySite.get(siteKey) ?? [];
        siteTargets.push(edge.target);
        resolvedCallsBySite.set(siteKey, siteTargets);
      }
    } else if (edge.relation === 'writes_state') {
      directWriteSources.add(edge.source);
      const wList = writeEdgesBySource.get(edge.source) ?? [];
      wList.push(edge);
      writeEdgesBySource.set(edge.source, wList);
    }
  }
  for (const node of nodesMap.values()) {
    if (node.metadata?.ioEffects?.includes('DB_WRITE')) {
      directWriteSources.add(node.id);
    }
  }

  const resolveSchema = (fromFile: string, schemaName: string): ExtractedSchemaDef | undefined => {
    const sameFile = schemasByFileAndName.get(`${fromFile}:${schemaName}`);
    if (sameFile) return sameFile;

    const imp = importedSymbolMap.get(`${fromFile}:${schemaName}`);
    if (imp) {
      const sym = imp.symbolName === 'default' || imp.symbolName === '*' ? schemaName : imp.symbolName;
      const fromImp = schemasByFileAndName.get(`${imp.definingFile}:${sym}`);
      if (fromImp) return fromImp;
    }

    const fileImps = importedFilesByFile.get(fromFile);
    if (fileImps) {
      for (const f of fileImps) {
        const hit = schemasByFileAndName.get(`${f}:${schemaName}`);
        if (hit) return hit;
      }
    }

    const allWithName = schemasByName.get(schemaName);
    return allWithName && allWithName.length === 1 ? allWithName[0] : undefined;
  };

  // Snapshot local TX and await-race hints before transitive propagation onto entrypoints
  const localTxByNode = new Map<string, boolean>();
  const localAwaitRaceByNode = new Map<string, boolean>();
  for (const node of nodesMap.values()) {
    localTxByNode.set(
      node.id,
      node.metadata?.txScoped === true || node.metadata?.hasAtomicLockHint === true,
    );
    localAwaitRaceByNode.set(node.id, Boolean(node.metadata?.hasAwaitBetweenReadAndWrite));
  }

  // Upgrade intermediate wrapper methods (e.g. `this.repo.consumeSafe()`) whose `writes_state`
  // edge at a call site delegates 100% to a resolved callee that enforces `TX_SCOPE`.
  const isCalleeTxProtected = (nodeId: string, depth = 0, seen = new Set<string>()): boolean => {
    if (localTxByNode.get(nodeId)) return true;
    if (depth >= MAX_TRANSITIVE_EFFECT_DEPTH || seen.has(nodeId)) return false;
    seen.add(nodeId);

    const ownWrites = writeEdgesBySource.get(nodeId) ?? [];
    if (ownWrites.length === 0) return false;

    return ownWrites.every((wEdge) => {
      if (!wEdge.location) return false;
      const targets = resolvedCallsBySite.get(`${nodeId}|${wEdge.location}`);
      if (!targets || targets.length === 0) return false;
      return targets.every((tId) => isCalleeTxProtected(tId, depth + 1, new Set(seen)));
    });
  };

  for (const nodeId of directWriteSources) {
    if (!localTxByNode.get(nodeId) && isCalleeTxProtected(nodeId)) {
      localTxByNode.set(nodeId, true);
      const node = nodesMap.get(nodeId);
      if (node) {
        const effects = new Set<TechnicalIoEffect>(node.metadata?.ioEffects ?? []);
        effects.add('TX_SCOPE');
        node.metadata = {
          ...(node.metadata ?? {}),
          txScoped: true,
          hasAtomicLockHint: true,
          ioEffects: Array.from(effects),
        };
      }
    }
  }

  for (const entry of entryNodes) {
    const meta = { ...(entry.metadata ?? {}) };
    const directTargets = callsAdj.get(entry.id) ?? [];

    // 1. Propagate direct handler schema & acceptedHeaders onto entrypoint
    for (const targetId of directTargets) {
      const handlerNode = nodesMap.get(targetId);
      if (!handlerNode?.metadata) continue;
      if (!meta.inputSchemaName && handlerNode.metadata.inputSchemaName) {
        meta.inputSchemaName = handlerNode.metadata.inputSchemaName;
      }
      if (handlerNode.metadata.inputSchemaFields && handlerNode.metadata.inputSchemaFields.length > 0) {
        meta.inputSchemaFields = mergeInputFields(
          meta.inputSchemaFields,
          handlerNode.metadata.inputSchemaFields,
        );
      }
      if (handlerNode.metadata.acceptedHeaders && handlerNode.metadata.acceptedHeaders.length > 0) {
        meta.acceptedHeaders = Array.from(
          new Set([...(meta.acceptedHeaders ?? []), ...handlerNode.metadata.acceptedHeaders]),
        );
      }
    }

    // 2. Resolve cross-file / barrel-exported `inputSchemaName`
    if (meta.inputSchemaName) {
      let schemaDef = resolveSchema(entry.sourceFile, meta.inputSchemaName);
      if (!schemaDef) {
        for (const targetId of directTargets) {
          const handlerNode = nodesMap.get(targetId);
          if (handlerNode) {
            schemaDef = resolveSchema(handlerNode.sourceFile, meta.inputSchemaName);
            if (schemaDef) break;
          }
        }
      }
      if (schemaDef) {
        meta.inputSchemaFields = mergeInputFields(meta.inputSchemaFields, schemaDef.fields);
      }
    }

    // 3. Propagate transitive `ioEffects`, `txScoped`, and `hasAwaitBetweenReadAndWrite` up to 6 hops
    const aggEffects = new Set<TechnicalIoEffect>(meta.ioEffects ?? []);
    let sawWritePath = false;
    let sawProtectedWritePath = false;
    let sawUnprotectedWritePath = false;
    let sawUnprotectedAwaitRace = false;

    const entryLocalTx = Boolean(localTxByNode.get(entry.id));
    const queue: Array<{ id: string; depth: number; pathProtected: boolean }> = [
      { id: entry.id, depth: 0, pathProtected: entryLocalTx },
    ];
    const visitedState = new Set<string>([`${entry.id}:${entryLocalTx ? 1 : 0}`]);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const curNode = nodesMap.get(current.id);
      if (!curNode) continue;

      for (const eff of curNode.metadata?.ioEffects ?? []) {
        aggEffects.add(eff);
      }

      const hereProtected = current.pathProtected || Boolean(localTxByNode.get(current.id));
      if (hereProtected && current.id !== entry.id && localTxByNode.get(current.id)) {
        aggEffects.add('TX_SCOPE');
      }

      if (directWriteSources.has(current.id)) {
        sawWritePath = true;
        if (hereProtected) {
          sawProtectedWritePath = true;
          aggEffects.add('TX_SCOPE');
        } else {
          sawUnprotectedWritePath = true;
          if (localAwaitRaceByNode.get(current.id)) {
            sawUnprotectedAwaitRace = true;
          }
        }
      }

      if (current.depth >= MAX_TRANSITIVE_EFFECT_DEPTH) continue;
      for (const nextId of callsAdj.get(current.id) ?? []) {
        const nextProtected = hereProtected || Boolean(localTxByNode.get(nextId));
        const stateKey = `${nextId}:${nextProtected ? 1 : 0}`;
        if (!visitedState.has(stateKey)) {
          visitedState.add(stateKey);
          queue.push({
            id: nextId,
            depth: current.depth + 1,
            pathProtected: nextProtected,
          });
        }
      }
    }

    if (aggEffects.size > 0) {
      meta.ioEffects = Array.from(aggEffects);
    }
    if (sawWritePath) {
      const allWritesProtected = !sawUnprotectedWritePath && sawProtectedWritePath;
      meta.txScoped = allWritesProtected;
      meta.hasAtomicLockHint = allWritesProtected;
      if (sawUnprotectedAwaitRace) {
        meta.hasAwaitBetweenReadAndWrite = true;
      }
    }

    entry.metadata = meta;
  }

  // Strip degree-0 isolated helper nodes while preserving files, entries, sinks, stores, and middlewares
  const degreeMap = new Map<string, number>();
  for (const edge of edges) {
    degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1);
    degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1);
  }

  const prunedNodes = Array.from(nodesMap.values()).filter((node) => {
    if (
      node.kind === 'file' ||
      node.kind.startsWith('entry_') ||
      node.kind === 'sink' ||
      node.kind === 'state_store' ||
      node.kind === 'middleware'
    ) {
      return true;
    }
    return (degreeMap.get(node.id) ?? 0) > 0;
  });

  const activeNodeIds = new Set(prunedNodes.map((n) => n.id));
  const prunedEdges = edges.filter((e) => activeNodeIds.has(e.source) && activeNodeIds.has(e.target));

  return {
    nodes: prunedNodes,
    edges: prunedEdges,
  };
}
