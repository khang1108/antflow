import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import type { ChannelProtocol, SinkCategory } from '../contracts/types';
import { resolveEnvPlaceholders } from './envResolver';
import type {
  ExternalPackageCall,
  ExtractedImport,
  FileExtraction,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  RouterMountHint,
  StateAccessHint,
  UnresolvedCallHint,
} from './types';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all']);
const ATOMIC_LOCK_REGEX =
  /\b(withLock|acquireLock|mutex|semaphore|transaction|BEGIN\s+IMMEDIATE|FOR\s+UPDATE|atomic)\b/i;
const STATE_STORE_NAME_REGEX =
  /(?:store|ledger|wallet|balance|balances|account|accounts|settlement|escrow|cache)/i;
const MUTATING_STORE_METHODS = new Set([
  'set',
  'delete',
  'clear',
  'push',
  'splice',
  'add',
  'debit',
  'credit',
  'refund',
  'withdraw',
  'transfer',
  'update',
  'save',
  'insert',
  'upsert',
  'write',
]);
const MUTATING_STORE_METHOD_PREFIX_REGEX =
  /^(?:debit|credit|refund|withdraw|transfer|capture|compensate|mark|record|freeze|unfreeze|revoke|apply|commit|append)/i;

function isMutatingStoreMethod(lowerMethod: string): boolean {
  return (
    MUTATING_STORE_METHODS.has(lowerMethod) ||
    MUTATING_STORE_METHOD_PREFIX_REGEX.test(lowerMethod)
  );
}
const READ_STORE_METHODS = new Set(['get', 'has', 'find', 'findOne', 'select', 'read', 'getBalance']);

// `this.walletStore.debit()` / `self.walletStore.debit()`-style qualifiers resolve to the
// receiver keyword, not the store name, under a plain `split('.')[0]`; skip it when present.
function extractStoreRoot(qualifier: string): string {
  const parts = qualifier.split('.');
  if ((parts[0] === 'this' || parts[0] === 'self') && parts.length > 1) {
    return parts[1] ?? qualifier;
  }
  return parts[0] ?? qualifier;
}

function getLineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function expressionLabel(expr: ts.Expression, sourceFile: ts.SourceFile): string {
  if (ts.isIdentifier(expr)) {
    return expr.text;
  }
  if (ts.isPropertyAccessExpression(expr)) {
    return `${expressionLabel(expr.expression, sourceFile)}.${expr.name.text}`;
  }
  if (ts.isCallExpression(expr)) {
    return expr.expression.getText(sourceFile);
  }
  return expr.getText(sourceFile);
}

function extractMiddlewareName(expr: ts.Expression, sourceFile: ts.SourceFile): string | null {
  if (ts.isIdentifier(expr)) {
    return expr.text;
  }
  if (ts.isPropertyAccessExpression(expr)) {
    return expr.name.text;
  }
  if (ts.isCallExpression(expr)) {
    const callee = expr.expression.getText(sourceFile);
    const firstArg = expr.arguments[0];
    if (firstArg && ts.isStringLiteralLike(firstArg)) {
      return `${callee}(${firstArg.text})`;
    }
    return callee;
  }
  return null;
}

// Fastify route registration passes guards via an options object (`{ preHandler: [fn] }` or
// `{ onRequest: fn }`) rather than as positional middleware arguments like Express.
function extractFastifyOptionGuards(obj: ts.ObjectLiteralExpression, sourceFile: ts.SourceFile): string[] {
  const guards: string[] = [];
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
    if (prop.name.text !== 'preHandler' && prop.name.text !== 'onRequest') continue;
    const value = prop.initializer;
    const exprs = ts.isArrayLiteralExpression(value) ? value.elements : [value];
    for (const expr of exprs) {
      const guardName = extractMiddlewareName(expr, sourceFile);
      if (guardName) guards.push(guardName);
    }
  }
  return guards;
}

function classifySinkFromCall(
  calleeText: string,
  methodName: string,
): { category: SinkCategory; label: string } | null {
  const lowerFull = calleeText.toLowerCase();
  const lowerMethod = methodName.toLowerCase();

  if (
    lowerFull === 'fetch' ||
    lowerFull.startsWith('axios.') ||
    lowerFull.startsWith('got.') ||
    lowerFull === 'got' ||
    lowerFull.startsWith('http.request') ||
    lowerFull.startsWith('https.request')
  ) {
    return { category: 'SINK_HTTP_OUTBOUND', label: calleeText };
  }

  if (
    lowerFull.endsWith('.redirect') ||
    lowerFull === 'redirect' ||
    lowerFull.includes('.location(')
  ) {
    return { category: 'SINK_REDIRECT', label: calleeText };
  }

  if (
    lowerFull.includes('extractall') ||
    lowerFull.includes('extractto') ||
    lowerFull.includes('admzip') ||
    lowerFull.includes('unzip') ||
    lowerFull.includes('tar.extract') ||
    lowerMethod === 'writefilesync' ||
    lowerMethod === 'writefile'
  ) {
    return { category: 'SINK_FS_ARCHIVE', label: calleeText };
  }

  if (
    lowerFull.includes('generatetext') ||
    lowerFull.includes('streamtext') ||
    lowerFull.includes('drafttransferproposal') ||
    lowerFull.includes('completions.create') ||
    lowerFull.includes('invokecommand')
  ) {
    return { category: 'SINK_LLM_PROMPT', label: calleeText };
  }

  if (lowerFull.includes('jwt.verify') || lowerFull.includes('jwt.decode') || lowerFull === 'jwtverify') {
    return { category: 'SINK_AUTH_VERIFY', label: calleeText };
  }

  if (
    lowerMethod === 'query' ||
    lowerMethod === 'execute' ||
    lowerMethod === 'prepare' ||
    lowerMethod === 'raw' ||
    lowerMethod === 'run'
  ) {
    return { category: 'SINK_DB_QUERY', label: calleeText };
  }

  if (STATE_STORE_NAME_REGEX.test(lowerFull) && isMutatingStoreMethod(lowerMethod)) {
    return { category: 'SINK_LEDGER_WRITE', label: calleeText };
  }

  return null;
}

interface PackageBinding {
  packageName: string;
  // Named import / destructured require: the exported member this local name refers to.
  member?: string;
  // Default/namespace import or whole-module require: `member` is unknown, accesses name it.
  whole: boolean;
  // `import merge from 'lodash/merge'`: calling the binding itself calls this member.
  subpathMember?: string;
}

function parsePackageSpecifier(
  specifier: string,
): { packageName: string; subpathMember?: string } | null {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) {
    return null;
  }
  const parts = specifier.split('/');
  const nameLength = specifier.startsWith('@') ? 2 : 1;
  if (parts.length < nameLength) return null;
  const packageName = parts.slice(0, nameLength).join('/');
  const last = parts.length > nameLength ? parts[parts.length - 1] : undefined;
  const subpathMember = last?.replace(/\.(c|m)?js$/, '');
  return { packageName, ...(subpathMember ? { subpathMember } : {}) };
}

function requireSpecifier(expr: ts.Expression): string | null {
  if (
    ts.isCallExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'require' &&
    expr.arguments[0] &&
    ts.isStringLiteralLike(expr.arguments[0])
  ) {
    return expr.arguments[0].text;
  }
  return null;
}

// Pre-pass: map local identifiers to the external package (and member) they were bound to by
// ES imports or `require`. File-scope-insensitive on purpose: a shadowed name can only
// over-approximate reachability, never hide a call.
function collectPackageBindings(sourceFile: ts.SourceFile): Map<string, PackageBinding> {
  const bindings = new Map<string, PackageBinding>();

  const bindWhole = (local: string, specifier: string) => {
    const parsed = parsePackageSpecifier(specifier);
    if (!parsed) return;
    bindings.set(local, {
      packageName: parsed.packageName,
      whole: true,
      ...(parsed.subpathMember ? { subpathMember: parsed.subpathMember } : {}),
    });
  };
  const bindNamed = (local: string, specifier: string, member: string) => {
    const parsed = parsePackageSpecifier(specifier);
    if (!parsed) return;
    bindings.set(local, { packageName: parsed.packageName, member, whole: false });
  };

  const walk = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const specifier = node.moduleSpecifier.text;
      if (clause && !clause.isTypeOnly) {
        if (clause.name) bindWhole(clause.name.text, specifier);
        const named = clause.namedBindings;
        if (named && ts.isNamespaceImport(named)) bindWhole(named.name.text, specifier);
        if (named && ts.isNamedImports(named)) {
          for (const el of named.elements) {
            if (!el.isTypeOnly) bindNamed(el.name.text, specifier, el.propertyName?.text ?? el.name.text);
          }
        }
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      bindWhole(node.name.text, node.moduleReference.expression.text);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      const direct = requireSpecifier(node.initializer);
      const viaMember =
        ts.isPropertyAccessExpression(node.initializer) && requireSpecifier(node.initializer.expression);
      if (direct) {
        if (ts.isIdentifier(node.name)) bindWhole(node.name.text, direct);
        else if (ts.isObjectBindingPattern(node.name)) {
          for (const el of node.name.elements) {
            if (ts.isIdentifier(el.name) && !el.dotDotDotToken) {
              const exported =
                el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
              bindNamed(el.name.text, direct, exported);
            }
          }
        }
      } else if (viaMember && ts.isIdentifier(node.name) && ts.isPropertyAccessExpression(node.initializer)) {
        bindNamed(node.name.text, viaMember, node.initializer.name.text);
      }
    }
    node.forEachChild(walk);
  };

  walk(sourceFile);

  // Second pass: local aliases of already-bound names, e.g. `const dd = _.defaultsDeep`,
  // `const L = _` or `const { defaultsDeep } = _`. Repeated until stable so alias chains resolve
  // (bounded: each round must add a binding, and there are finitely many declarations).
  const aliasDeclarations: ts.VariableDeclaration[] = [];
  const collectAliases = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer && !requireSpecifier(node.initializer)) {
      aliasDeclarations.push(node);
    }
    node.forEachChild(collectAliases);
  };
  collectAliases(sourceFile);

  for (let changed = true; changed; ) {
    changed = false;
    for (const decl of aliasDeclarations) {
      const ref = resolveExternalRef(decl.initializer!, bindings);
      if (!ref) continue;
      const base = skipWrappers(decl.initializer!);
      const source = ts.isIdentifier(base) ? bindings.get(base.text) : undefined;
      if (ts.isIdentifier(decl.name)) {
        if (bindings.has(decl.name.text)) continue;
        // `const L = _` copies the binding as is; `const dd = _.defaultsDeep` names a member.
        bindings.set(
          decl.name.text,
          source
            ? { ...source }
            : ref.member
              ? { packageName: ref.packageName, member: ref.member, whole: false }
              : { packageName: ref.packageName, whole: true },
        );
        changed = true;
      } else if (ts.isObjectBindingPattern(decl.name) && ref.member === undefined) {
        for (const el of decl.name.elements) {
          if (!ts.isIdentifier(el.name) || el.dotDotDotToken || bindings.has(el.name.text)) continue;
          const exported =
            el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
          bindings.set(el.name.text, { packageName: ref.packageName, member: exported, whole: false });
          changed = true;
        }
      }
    }
  }
  return bindings;
}

function skipWrappers(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (ts.isParenthesizedExpression(cur) || ts.isNonNullExpression(cur) || ts.isAsExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

// Resolves an expression to the external package member it denotes, or null. A member read off
// the result of a package call (`_.chain(x).defaultsDeep`, `_(x).merge`) is attributed to the
// package: wrapper/chain objects expose the same method names. The inner call itself is still
// recorded separately when visited.
function resolveExternalRef(
  expr: ts.Expression,
  bindings: ReadonlyMap<string, PackageBinding>,
): { packageName: string; member?: string } | null {
  let cur: ts.Expression = expr;
  let firstProp: string | undefined;
  let sawProp = false;

  for (;;) {
    if (ts.isPropertyAccessExpression(cur)) {
      firstProp = cur.name.text;
      sawProp = true;
      cur = cur.expression;
    } else if (ts.isElementAccessExpression(cur)) {
      firstProp = ts.isStringLiteralLike(cur.argumentExpression)
        ? cur.argumentExpression.text
        : undefined;
      sawProp = true;
      cur = cur.expression;
    } else if (ts.isParenthesizedExpression(cur) || ts.isNonNullExpression(cur) || ts.isAsExpression(cur)) {
      cur = cur.expression;
    } else {
      break;
    }
  }

  if (sawProp && ts.isCallExpression(cur) && !requireSpecifier(cur)) {
    const callee = resolveExternalRef(cur.expression, bindings);
    if (!callee) return null;
    return { packageName: callee.packageName, ...(firstProp ? { member: firstProp } : {}) };
  }

  const required = requireSpecifier(cur);
  if (required) {
    const parsed = parsePackageSpecifier(required);
    if (!parsed) return null;
    const member = sawProp ? firstProp : parsed.subpathMember;
    return { packageName: parsed.packageName, ...(member ? { member } : {}) };
  }

  if (!ts.isIdentifier(cur)) return null;
  const binding = bindings.get(cur.text);
  if (!binding) return null;

  const member = binding.whole
    ? sawProp
      ? firstProp
      : binding.subpathMember
    : binding.member;
  return { packageName: binding.packageName, ...(member ? { member } : {}) };
}

function isFunctionLikeNode(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  );
}

export function extractTypeScriptFile(
  absolutePath: string,
  relativePath: string,
  envMap: Record<string, string> = {},
): FileExtraction {
  const sourceText = readFileSync(absolutePath, 'utf-8');
  const scriptKind = relativePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : relativePath.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : relativePath.endsWith('.ts') || relativePath.endsWith('.mts') || relativePath.endsWith('.cts')
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;

  const sourceFile = ts.createSourceFile(relativePath, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  const fileNodeId = `file:${relativePath}`;

  const nodes: RawCodeGraphNode[] = [
    {
      id: fileNodeId,
      label: path.posix.basename(relativePath),
      kind: 'file',
      sourceFile: relativePath,
      line: 1,
    },
  ];
  const edges: RawCodeGraphEdge[] = [];
  const imports: ExtractedImport[] = [];
  const mounts: RouterMountHint[] = [];
  const unresolvedCalls: UnresolvedCallHint[] = [];
  const writesState: StateAccessHint[] = [];
  const readsState: StateAccessHint[] = [];
  const externalCalls: ExternalPackageCall[] = [];
  const externalCallKeys = new Set<string>();
  const packageBindings = collectPackageBindings(sourceFile);

  const recordExternalRef = (expr: ts.Expression, callerId: string, line: number) => {
    const ref = resolveExternalRef(expr, packageBindings);
    if (!ref) return;
    const location = `${relativePath}:${line}`;
    const key = `${callerId}|${ref.packageName}|${ref.member ?? ''}|${location}`;
    if (externalCallKeys.has(key)) return;
    externalCallKeys.add(key);
    externalCalls.push({
      callerId,
      packageName: ref.packageName,
      ...(ref.member ? { member: ref.member } : {}),
      location,
    });
  };

  const declaredNodeIds = new Set<string>([fileNodeId]);

  const addNode = (node: RawCodeGraphNode) => {
    if (!declaredNodeIds.has(node.id)) {
      declaredNodeIds.add(node.id);
      nodes.push(node);
    }
  };

  const ensureMiddlewareNode = (guardName: string, line: number): string => {
    const id = `mw:${guardName}`;
    addNode({
      id,
      label: guardName,
      kind: 'middleware',
      sourceFile: relativePath,
      line,
      metadata: { guardName },
    });
    return id;
  };

  const ensureStoreNode = (storeName: string, line: number): string => {
    const id = `store:${storeName}`;
    addNode({
      id,
      label: storeName,
      kind: 'state_store',
      sourceFile: relativePath,
      line,
      metadata: { storeName },
    });
    return id;
  };

  const recordImportDeclaration = (decl: ts.ImportDeclaration) => {
    if (!ts.isStringLiteral(decl.moduleSpecifier)) return;
    const specifier = decl.moduleSpecifier.text;
    const importedNames: Array<{ localName: string; exportedName: string }> = [];
    const clause = decl.importClause;
    if (clause) {
      if (clause.name) {
        importedNames.push({ localName: clause.name.text, exportedName: 'default' });
      }
      if (clause.namedBindings) {
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            importedNames.push({
              localName: el.name.text,
              exportedName: el.propertyName?.text ?? el.name.text,
            });
          }
        } else if (ts.isNamespaceImport(clause.namedBindings)) {
          importedNames.push({ localName: clause.namedBindings.name.text, exportedName: '*' });
        }
      }
    }
    imports.push({ fromFile: relativePath, specifier, importedNames });
  };

  const visit = (
    node: ts.Node,
    callerId: string,
    enclosingClassName?: string,
    enclosingHasLock = false,
  ): void => {
    if (ts.isImportDeclaration(node)) {
      recordImportDeclaration(node);
      return;
    }

    if (ts.isClassDeclaration(node) && node.name) {
      const line = getLineNumber(sourceFile, node);
      const classId = `class:${relativePath}:${node.name.text}`;
      addNode({
        id: classId,
        label: node.name.text,
        kind: 'class',
        sourceFile: relativePath,
        line,
      });
      edges.push({ source: fileNodeId, target: classId, relation: 'contains', confidence: 'EXTRACTED' });
      node.forEachChild((child) => visit(child, classId, node.name?.text, enclosingHasLock));
      return;
    }

    if (ts.isFunctionDeclaration(node) && node.name) {
      const line = getLineNumber(sourceFile, node);
      const fnName = node.name.text;
      const fnId = `fn:${relativePath}:${fnName}`;
      const bodyText = node.body ? node.body.getText(sourceFile) : '';
      const hasLock = ATOMIC_LOCK_REGEX.test(bodyText);
      addNode({
        id: fnId,
        label: `${fnName}()`,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: { hasAtomicLockHint: hasLock },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });
      node.body?.forEachChild((child) => visit(child, fnId, enclosingClassName, hasLock));
      return;
    }

    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
      const line = getLineNumber(sourceFile, node);
      const methodName = node.name.text;
      const label = enclosingClassName ? `.${methodName}()` : `${methodName}()`;
      const fnId = enclosingClassName
        ? `fn:${relativePath}:${enclosingClassName}.${methodName}`
        : `fn:${relativePath}:${methodName}`;
      const bodyText = node.body ? node.body.getText(sourceFile) : '';
      const hasLock = ATOMIC_LOCK_REGEX.test(bodyText);
      addNode({
        id: fnId,
        label,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: { hasAtomicLockHint: hasLock },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });
      node.body?.forEachChild((child) => visit(child, fnId, enclosingClassName, hasLock));
      return;
    }

    // Top-level or class/function variable assigned an arrow/function expression (e.g. export const handler = ...)
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      const line = getLineNumber(sourceFile, node);
      const fnName = node.name.text;
      const fnId = `fn:${relativePath}:${fnName}`;
      const bodyText = node.initializer.body.getText(sourceFile);
      const hasLock = ATOMIC_LOCK_REGEX.test(bodyText);
      addNode({
        id: fnId,
        label: `${fnName}()`,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: { hasAtomicLockHint: hasLock },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });
      if (ts.isBlock(node.initializer.body)) {
        node.initializer.body.forEachChild((child) => visit(child, fnId, enclosingClassName, hasLock));
      } else {
        visit(node.initializer.body, fnId, enclosingClassName, hasLock);
      }
      return;
    }

    // Track property assignments mutating state stores (e.g. wallet.balance -= amount)
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const leftText = node.left.getText(sourceFile);
      if (STATE_STORE_NAME_REGEX.test(leftText)) {
        const line = getLineNumber(sourceFile, node);
        const rootIdent = leftText.split('.')[0]?.replace(/\[.*$/, '') ?? leftText;
        const storeId = ensureStoreNode(rootIdent, line);
        edges.push({ source: callerId, target: storeId, relation: 'writes_state', confidence: 'INFERRED', location: `${relativePath}:${line}` });
        writesState.push({ callerId, storeName: rootIdent, line, hasAtomicLockHint: enclosingHasLock });
      }
    }

    if (ts.isCallExpression(node)) {
      const line = getLineNumber(sourceFile, node);
      const args = node.arguments;

      // External package usage: the call itself, and function values handed to other calls
      // (e.g. `list.map(_.merge)`), which would otherwise hide the reference.
      recordExternalRef(node.expression, callerId, line);
      for (const arg of args) {
        if (ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg) || ts.isElementAccessExpression(arg)) {
          recordExternalRef(arg, callerId, line);
        }
      }

      // Detect require('./path')
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require' && args[0] && ts.isStringLiteralLike(args[0])) {
        imports.push({ fromFile: relativePath, specifier: args[0].text, importedNames: [] });
      }

      const emitChannel = (
        protocol: ChannelProtocol,
        rawName: string,
        relation: 'publishes_to' | 'consumes_from',
      ) => {
        const channelName = resolveEnvPlaceholders(rawName, envMap).trim();
        if (!channelName) return;
        const channelId = `channel:${protocol}:${channelName}`;
        if (!nodes.some((n) => n.id === channelId)) {
          nodes.push({
            id: channelId,
            label: `${protocol.toUpperCase()} ${channelName}`,
            kind: 'channel',
            sourceFile: relativePath,
            line,
            metadata: { channelProtocol: protocol, channelName },
          });
        }
        edges.push({
          source: relation === 'publishes_to' ? callerId : channelId,
          target: relation === 'publishes_to' ? channelId : callerId,
          relation,
          confidence: 'EXTRACTED',
          location: `${relativePath}:${line}`,
        });
      };

      const extractStringOrEnvExpr = (expr: ts.Expression | undefined): string | null => {
        if (!expr) return null;
        if (ts.isStringLiteralLike(expr)) return expr.text;
        if (ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
        if (ts.isTemplateExpression(expr)) {
          let out = expr.head.text;
          for (const span of expr.templateSpans) {
            out += `\${${span.expression.getText(sourceFile)}}${span.literal.text}`;
          }
          return out;
        }
        const text = expr.getText(sourceFile);
        if (text.startsWith('process.env.')) return text;
        return null;
      };

      // Cross-service HTTP: fetch(url)
      if (ts.isIdentifier(node.expression) && node.expression.text === 'fetch') {
        const url = extractStringOrEnvExpr(args[0]);
        if (url) emitChannel('http', url, 'publishes_to');
      }

      if (ts.isPropertyAccessExpression(node.expression)) {
        const routerVar = node.expression.expression.getText(sourceFile);
        const methodName = node.expression.name.text;
        const lowerMethod = methodName.toLowerCase();

        // Cross-service HTTP: axios.get/post/put/patch/delete(url)
        if (
          routerVar === 'axios' &&
          ['get', 'post', 'put', 'patch', 'delete', 'request'].includes(lowerMethod)
        ) {
          const url = extractStringOrEnvExpr(args[0]);
          if (url) emitChannel('http', url, 'publishes_to');
        }

        // Cross-service Kafka (kafkajs): producer.send({ topic }) / consumer.subscribe({ topic })
        if (
          (methodName === 'send' || methodName === 'subscribe') &&
          args[0] &&
          ts.isObjectLiteralExpression(args[0])
        ) {
          const topicProp = args[0].properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) &&
              ts.isIdentifier(p.name) &&
              p.name.text === 'topic',
          );
          const topicVal = extractStringOrEnvExpr(topicProp?.initializer);
          if (topicVal) {
            emitChannel('kafka', topicVal, methodName === 'send' ? 'publishes_to' : 'consumes_from');
          }
        }

        // Cross-service MQ (amqplib): publish(exchange, routingKey), sendToQueue(queue), consume(queue)
        if (methodName === 'publish' && args.length >= 2) {
          const exchange = extractStringOrEnvExpr(args[0]) ?? '';
          const routingKey = extractStringOrEnvExpr(args[1]);
          if (routingKey) {
            emitChannel('mq', exchange ? `${exchange}:${routingKey}` : routingKey, 'publishes_to');
          }
        } else if (methodName === 'sendToQueue' || methodName === 'consume') {
          const queue = extractStringOrEnvExpr(args[0]);
          if (queue) {
            emitChannel('mq', queue, methodName === 'sendToQueue' ? 'publishes_to' : 'consumes_from');
          }
        }

        // 1. HTTP route registrations: app.get('/path', ...middlewares, handler)
        if (HTTP_METHODS.has(lowerMethod) && args.length >= 2 && args[0] && ts.isStringLiteralLike(args[0])) {
          const routePath = args[0].text;
          const httpMethod = lowerMethod.toUpperCase();
          const entryId = `entry:${relativePath}:${line}:${httpMethod}:${routePath}`;
          addNode({
            id: entryId,
            label: `${httpMethod} ${routePath}`,
            kind: 'entry_http',
            sourceFile: relativePath,
            line,
            metadata: { httpMethod, routePath, routerVar },
          });
          edges.push({ source: callerId, target: entryId, relation: 'contains', confidence: 'EXTRACTED' });

          // Middleware args (1 .. n-2): Express-style positional middleware, or a Fastify
          // route-options object carrying guards under `preHandler`/`onRequest`.
          for (let i = 1; i < args.length - 1; i += 1) {
            const mwArg = args[i];
            if (!mwArg) continue;
            const guardNames = ts.isObjectLiteralExpression(mwArg)
              ? extractFastifyOptionGuards(mwArg, sourceFile)
              : [extractMiddlewareName(mwArg, sourceFile)].filter((n): n is string => Boolean(n));
            for (const guardName of guardNames) {
              const mwId = ensureMiddlewareNode(guardName, line);
              edges.push({ source: entryId, target: mwId, relation: 'guarded_by', confidence: 'EXTRACTED', location: `${relativePath}:${line}` });
            }
          }

          // Final handler arg
          const handlerArg = args[args.length - 1];
          if (handlerArg) {
            if (isFunctionLikeNode(handlerArg)) {
              const bodyText = handlerArg.body ? handlerArg.body.getText(sourceFile) : '';
              const handlerLock = enclosingHasLock || ATOMIC_LOCK_REGEX.test(bodyText);
              // An expression-bodied handler (`(req) => _.merge(a, req.body)`) is itself the call
              // expression, so visit the body node rather than only its children.
              if (handlerArg.body) {
                if (ts.isBlock(handlerArg.body)) {
                  handlerArg.body.forEachChild((child) =>
                    visit(child, entryId, enclosingClassName, handlerLock),
                  );
                } else {
                  visit(handlerArg.body, entryId, enclosingClassName, handlerLock);
                }
              }
            } else if (ts.isIdentifier(handlerArg) || ts.isPropertyAccessExpression(handlerArg)) {
              const callee = handlerArg.getText(sourceFile);
              unresolvedCalls.push({
                callerId: entryId,
                calleeName: callee.includes('.') ? callee.split('.').pop() ?? callee : callee,
                qualifier: callee.includes('.') ? callee.split('.')[0] : undefined,
                location: `${relativePath}:${line}`,
              });
            }
          }
          return;
        }

        // 2. Router mounts & router middleware: app.use('/admin', requireRole('SUPER_ADMIN'), adminRouter)
        if (lowerMethod === 'use' && args.length >= 1) {
          let prefix = '';
          let startIdx = 0;
          if (args[0] && ts.isStringLiteralLike(args[0])) {
            prefix = args[0].text;
            startIdx = 1;
          }
          const restArgs = args.slice(startIdx);
          if (restArgs.length >= 1) {
            const lastArg = restArgs[restArgs.length - 1]!;
            const lastName = extractMiddlewareName(lastArg, sourceFile);
            const looksLikeRouter = Boolean(lastName && /router|routes|controller/i.test(lastName));
            const mwExprs = looksLikeRouter ? restArgs.slice(0, -1) : restArgs;
            const middlewares = mwExprs
              .map((expr) => extractMiddlewareName(expr, sourceFile))
              .filter((name): name is string => Boolean(name));

            for (const mw of middlewares) {
              ensureMiddlewareNode(mw, line);
            }

            mounts.push({
              mountFile: relativePath,
              mountLine: line,
              mountFunctionId: callerId,
              parentRouterName: routerVar,
              prefix,
              childTargetHint: looksLikeRouter && lastName ? lastName : '*',
              middlewares,
            });
          }
        }

        // 2b. Fastify plugin/encapsulation mounts: guards applied via `childApp.addHook(...)`
        // inside the register callback, e.g.
        //   app.register(async (adminApp) => {
        //     adminApp.addHook('preHandler', requireAuth);
        //     registerAdminRoutes(adminApp);
        //   }, { prefix: '/admin' });
        if (lowerMethod === 'register' && args.length >= 1) {
          const cbArg = args[0];
          const optsArg = args[1];
          let prefix = '';
          if (optsArg && ts.isObjectLiteralExpression(optsArg)) {
            for (const prop of optsArg.properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                ts.isIdentifier(prop.name) &&
                prop.name.text === 'prefix' &&
                ts.isStringLiteralLike(prop.initializer)
              ) {
                prefix = prop.initializer.text;
              }
            }
          }
          if (cbArg && isFunctionLikeNode(cbArg) && cbArg.parameters[0] && ts.isIdentifier(cbArg.parameters[0].name) && cbArg.body) {
            const childParam = cbArg.parameters[0].name.text;
            const hookGuards: string[] = [];
            const registeredFnNames: string[] = [];
            const scanCallback = (n: ts.Node): void => {
              if (ts.isCallExpression(n)) {
                if (
                  ts.isPropertyAccessExpression(n.expression) &&
                  n.expression.expression.getText(sourceFile) === childParam &&
                  n.expression.name.text === 'addHook' &&
                  n.arguments.length >= 2
                ) {
                  const hookNameArg = n.arguments[0];
                  const hookFnArg = n.arguments[1];
                  if (
                    hookNameArg &&
                    ts.isStringLiteralLike(hookNameArg) &&
                    (hookNameArg.text === 'preHandler' || hookNameArg.text === 'onRequest') &&
                    hookFnArg
                  ) {
                    const guardName = extractMiddlewareName(hookFnArg, sourceFile);
                    if (guardName) hookGuards.push(guardName);
                  }
                } else if (
                  ts.isIdentifier(n.expression) &&
                  n.arguments.some((a) => ts.isIdentifier(a) && a.text === childParam)
                ) {
                  registeredFnNames.push(n.expression.text);
                }
              }
              n.forEachChild(scanCallback);
            };
            cbArg.body.forEachChild(scanCallback);

            for (const mw of hookGuards) {
              ensureMiddlewareNode(mw, line);
            }
            for (const fnName of registeredFnNames) {
              mounts.push({
                mountFile: relativePath,
                mountLine: line,
                mountFunctionId: callerId,
                parentRouterName: routerVar,
                prefix,
                childTargetHint: fnName,
                middlewares: hookGuards,
              });
            }
          }
        }

        // 3. Shared State Store reads/writes
        if (STATE_STORE_NAME_REGEX.test(routerVar)) {
          const rootStore = extractStoreRoot(routerVar);
          const storeId = ensureStoreNode(rootStore, line);
          if (isMutatingStoreMethod(lowerMethod)) {
            edges.push({ source: callerId, target: storeId, relation: 'writes_state', confidence: 'EXTRACTED', location: `${relativePath}:${line}` });
            writesState.push({ callerId, storeName: rootStore, line, hasAtomicLockHint: enclosingHasLock });
          } else if (READ_STORE_METHODS.has(lowerMethod)) {
            edges.push({ source: callerId, target: storeId, relation: 'reads_state', confidence: 'EXTRACTED', location: `${relativePath}:${line}` });
            readsState.push({ callerId, storeName: rootStore, line, hasAtomicLockHint: enclosingHasLock });
          }
        }
      }

      // 4. Sensitive Sinks & Calls
      const fullCallee = expressionLabel(node.expression, sourceFile);
      const methodPart = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : fullCallee;
      const sinkInfo = classifySinkFromCall(fullCallee, methodPart);
      if (sinkInfo) {
        const sinkId = `sink:${sinkInfo.category}:${relativePath}:${line}`;
        addNode({
          id: sinkId,
          label: `${sinkInfo.category}:${sinkInfo.label}`,
          kind: 'sink',
          sourceFile: relativePath,
          line,
          metadata: { sinkCategory: sinkInfo.category },
        });
        edges.push({ source: callerId, target: sinkId, relation: 'reaches_sink', confidence: 'EXTRACTED', location: `${relativePath}:${line}` });
      }
      // Sink classification and call-graph resolution are orthogonal: a call matching a sink
      // name pattern (e.g. a `debitWallet()` wrapper around a ledger mutation) is still a real
      // call that cross-function analyses (shared-state contention, attack paths) must be able
      // to trace into, so always attempt to resolve it too instead of treating the two as
      // mutually exclusive.
      if (ts.isIdentifier(node.expression)) {
        unresolvedCalls.push({ callerId, calleeName: node.expression.text, location: `${relativePath}:${line}` });
      } else if (ts.isPropertyAccessExpression(node.expression)) {
        const qualifier = node.expression.expression.getText(sourceFile);
        unresolvedCalls.push({
          callerId,
          calleeName: node.expression.name.text,
          qualifier,
          location: `${relativePath}:${line}`,
        });
      }
    }

    node.forEachChild((child) => visit(child, callerId, enclosingClassName, enclosingHasLock));
  };

  sourceFile.forEachChild((child) => visit(child, fileNodeId));

  return {
    relativePath,
    language: 'ts_js',
    nodes,
    edges,
    imports,
    mounts,
    unresolvedCalls,
    writesState,
    readsState,
    externalCalls,
  };
}
