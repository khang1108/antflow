import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import {
  SINK_STATE_WRITE,
  type ChannelProtocol,
  type RouteInputField,
  type SinkCategory,
  type TechnicalIoEffect,
} from '../../../contracts/types';
import { resolveEnvPlaceholders } from '../detect/envResolver';
import type {
  ExternalPackageCall,
  ExtractedImport,
  ExtractedPropertyType,
  ExtractedReExport,
  ExtractedSchemaDef,
  FileExtraction,
  GraphNodeMetadata,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  RouterMountHint,
  StateAccessHint,
  UnresolvedCallHint,
} from '../types';

const STATE_WRITE_SINK_CATEGORY: SinkCategory = SINK_STATE_WRITE;

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all']);
const NEXT_ROUTE_HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const NEXT_ROUTE_FILE_PATTERN = /(?:^|\/)route\.(?:ts|tsx|js|jsx|mjs|mts)$/i;

const EXACT_TECHNICAL_STORE_RECEIVERS = new Set([
  'prisma',
  'db',
  'database',
  'knex',
  'sequelize',
  'typeorm',
  'drizzle',
  'mongoose',
  'redis',
  'cache',
  'session',
  'tx',
  'trx',
  'conn',
  'connection',
  'cursor',
  'collection',
  'table',
  'repo',
  'repository',
  'store',
  'state',
  'dao',
  'storage',
]);

const ORM_CLIENT_ROOTS = new Set([
  'prisma',
  'tx',
  'trx',
  'db',
  'database',
  'drizzle',
  'mongoose',
  'knex',
  'sequelize',
  'typeorm',
]);

const TECHNICAL_STORE_CAMEL_SUFFIX =
  /[A-Za-z0-9](?:Store|State|Repository|Repo|Dao|DAO|Cache|Collection|Table|Model|Storage|Db|Database)$/;
const TECHNICAL_STORE_SNAKE_SUFFIX =
  /_(?:store|state|repository|repo|dao|cache|collection|table|model|storage|db|database)$/i;

const STORE_PLUMBING_METHODS = new Set([
  'connect',
  'disconnect',
  'close',
  'end',
  'release',
  'ping',
  'on',
  'once',
  'off',
  'emit',
  'subscribe',
  'unsubscribe',
  'psubscribe',
  'transaction',
  '$transaction',
  'withtransaction',
  'transactionasync',
  'runintransaction',
  'begin',
  'begintransaction',
  'starttransaction',
  'commit',
  'rollback',
  'savepoint',
  'define',
  'model',
  'schema',
  'index',
  'pipe',
  'pipeline',
  'multi',
  'watch',
  'unwatch',
  'where',
  'andwhere',
  'orwhere',
  'orderby',
  'groupby',
  'having',
  'limit',
  'offset',
  'skip',
  'take',
  'join',
  'leftjoin',
  'innerjoin',
  'include',
  'populate',
  'lean',
  'returning',
  'as',
  'clone',
  'timeout',
  'options',
  'session',
  'withsession',
  '$connect',
  '$disconnect',
  '$on',
  '$use',
  '$extends',
  'prepare',
]);

const EXPLICIT_MUTATION_METHODS = new Set([
  'set',
  'mset',
  'hset',
  'hmset',
  'hincrby',
  'incr',
  'incrby',
  'decr',
  'decrby',
  'sadd',
  'srem',
  'zadd',
  'lpush',
  'rpush',
  'lpop',
  'rpop',
  'add',
  'put',
  'del',
  'delete',
  'deleteone',
  'deletemany',
  'remove',
  'clear',
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'update',
  'updateone',
  'updatemany',
  'findoneandupdate',
  'findbyidandupdate',
  'findoneanddelete',
  'findbyidanddelete',
  'findoneandreplace',
  'findandmodify',
  'replaceone',
  'save',
  'insert',
  'insertone',
  'insertmany',
  'bulkwrite',
  'create',
  'createmany',
  'upsert',
  'write',
  'increment',
  'decrement',
  'destroy',
  'truncate',
  'merge',
  'getandset',
  'getdel',
]);

const EXPLICIT_READ_METHODS = new Set([
  'get',
  'mget',
  'hget',
  'hgetall',
  'smembers',
  'sismember',
  'lrange',
  'zrange',
  'ttl',
  'exists',
  'has',
  'find',
  'findone',
  'findunique',
  'finduniqueorthrow',
  'findfirst',
  'findfirstorthrow',
  'findmany',
  'findbyid',
  'findbypk',
  'findandcountall',
  'select',
  'read',
  'fetch',
  'fetchone',
  'fetchall',
  'load',
  'count',
  'countdocuments',
  'estimateddocumentcount',
  'list',
  'lookup',
  'search',
  'aggregate',
  'distinct',
  'first',
  'all',
  'toarray',
  'pluck',
]);

const READ_METHOD_PREFIX =
  /^(?:get|find|list|read|fetch|load|has|is|count|check|select|search|lookup)(?:[A-Z_]|$)/;

const SQL_EXEC_METHODS = new Set([
  'query',
  'execute',
  'executemany',
  'raw',
  'run',
  'prepare',
  '$queryraw',
  '$executeraw',
  '$queryrawunsafe',
  '$executerawunsafe',
]);

const TX_WRAPPER_METHODS = new Set([
  'transaction',
  '$transaction',
  'withtransaction',
  'transactionasync',
  'runintransaction',
  'runexclusive',
  'withlock',
  'using',
]);

const TX_WRAPPER_FUNCTIONS = new Set([
  'runintransaction',
  'withtransaction',
  'transactional',
  'withlock',
  'acquirelock',
]);

const LOCK_ACQUIRE_METHODS = new Set(['acquire', 'acquirelock', 'lock']);

const IDENTITY_HEADER_EXACT = new Set([
  'authorization',
  'x-user-id',
  'x-tenant-id',
  'x-org-id',
  'x-principal-id',
  'x-role',
  'x-roles',
  'x-account-id',
  'x-actor-id',
  'x-internal-user',
  'x-admin',
  'x-permissions',
  'x-api-key',
]);

const IDENTITY_HEADER_PATTERN =
  /^x-(?:user|tenant|org|principal|role|roles|account|actor|internal|auth|member|customer)(?:-[a-z0-9]+)*$/;

const IDENTITY_FIELD_NAMES = new Set([
  'userId',
  'user_id',
  'tenantId',
  'tenant_id',
  'orgId',
  'org_id',
  'principalId',
  'principal_id',
  'role',
  'roles',
  'accountId',
  'account_id',
  'ownerId',
  'owner_id',
  'actorId',
  'actor_id',
  'isAdmin',
  'is_admin',
]);

const CLASS_VALIDATOR_DECORATORS = new Set([
  'IsString',
  'IsNumber',
  'IsInt',
  'IsBoolean',
  'IsEmail',
  'IsUUID',
  'IsUrl',
  'IsEnum',
  'IsArray',
  'IsObject',
  'IsDateString',
  'ValidateNested',
  'Min',
  'Max',
  'MinLength',
  'MaxLength',
  'IsPositive',
  'IsNegative',
  'IsNotEmpty',
  'IsOptional',
  'Matches',
  'Length',
  'ArrayMinSize',
  'ArrayMaxSize',
]);

const DTO_CLASS_NAME_PATTERN = /(?:Dto|DTO|Input|Request|Payload|Body|Params|Query)$/;

const NEST_HTTP_DECORATORS = new Map<string, string>([
  ['Get', 'GET'],
  ['Post', 'POST'],
  ['Put', 'PUT'],
  ['Patch', 'PATCH'],
  ['Delete', 'DELETE'],
  ['All', 'ALL'],
]);

const FS_IO_METHODS = new Set([
  'readfile',
  'readfilesync',
  'writefile',
  'writefilesync',
  'appendfile',
  'appendfilesync',
  'unlink',
  'unlinksync',
  'rm',
  'rmsync',
  'mkdir',
  'mkdirsync',
  'copyfile',
  'copyfilesync',
  'rename',
  'renamesync',
  'createreadstream',
  'createwritestream',
]);

const SUBPROCESS_METHODS = new Set([
  'exec',
  'execsync',
  'execfile',
  'execfilesync',
  'spawn',
  'spawnsync',
  'fork',
]);

function isTechnicalStoreIdent(ident: string): boolean {
  if (!ident) return false;
  if (EXACT_TECHNICAL_STORE_RECEIVERS.has(ident.toLowerCase())) return true;
  return TECHNICAL_STORE_CAMEL_SUFFIX.test(ident) || TECHNICAL_STORE_SNAKE_SUFFIX.test(ident);
}

function isOrmClientRoot(ident: string): boolean {
  if (!ident) return false;
  const low = ident.toLowerCase();
  if (ORM_CLIENT_ROOTS.has(low)) return true;
  return /(?:Prisma|Db|Database)$/.test(ident) || /_(?:prisma|db|database)$/i.test(ident);
}

function classifyStoreMethod(
  methodName: string,
  fromBuilderChain: boolean,
): 'read' | 'write' | 'plumbing' {
  const low = methodName.toLowerCase();
  if (SQL_EXEC_METHODS.has(low)) return 'plumbing';
  if (STORE_PLUMBING_METHODS.has(low)) return 'plumbing';
  if (EXPLICIT_MUTATION_METHODS.has(low)) return 'write';
  if (EXPLICIT_READ_METHODS.has(low) || READ_METHOD_PREFIX.test(methodName)) return 'read';
  if (fromBuilderChain) return 'plumbing';
  return 'write';
}

function isIdentityHeaderName(headerName: string): boolean {
  const low = headerName.trim().toLowerCase();
  return IDENTITY_HEADER_EXACT.has(low) || IDENTITY_HEADER_PATTERN.test(low);
}

function getLineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function getDecoratorsList(node: ts.Node): readonly ts.Decorator[] {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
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

function propertyNameText(name: ts.PropertyName, sourceFile: ts.SourceFile): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return name.getText(sourceFile) || null;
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

function joinRoutePaths(prefix: string, subPath: string): string {
  const cleanPrefix = prefix.trim();
  const cleanSub = subPath.trim();
  if (!cleanPrefix || cleanPrefix === '/') {
    if (!cleanSub || cleanSub === '/') return '/';
    return cleanSub.startsWith('/') ? cleanSub : `/${cleanSub}`;
  }
  if (!cleanSub || cleanSub === '/') {
    return cleanPrefix.startsWith('/') ? cleanPrefix : `/${cleanPrefix}`;
  }
  return path.posix.join('/', cleanPrefix, cleanSub);
}

function segmentByChar(input: string, sep: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (;;) {
    const idx = input.indexOf(sep, start);
    if (idx === -1) {
      out.push(input.slice(start));
      break;
    }
    out.push(input.slice(start, idx));
    start = idx + sep.length;
  }
  return out;
}

function lastDotSegment(input: string): string {
  return input.slice(input.lastIndexOf('.') + 1);
}

function inferNextAppRouterPath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/');
  const withoutExt = normalized.replace(/\/route\.(?:ts|tsx|js|jsx|mjs|mts)$/i, '');
  let routeRel = withoutExt;
  const appIdx = routeRel.indexOf('/app/');
  if (appIdx >= 0) {
    routeRel = routeRel.slice(appIdx + '/app/'.length);
  } else if (routeRel.startsWith('src/app/')) {
    routeRel = routeRel.slice('src/app/'.length);
  } else if (routeRel.startsWith('app/')) {
    routeRel = routeRel.slice('app/'.length);
  } else if (routeRel === 'app' || routeRel === 'src/app') {
    routeRel = '';
  }

  const segments = segmentByChar(routeRel, '/')
    .filter((seg) => seg.length > 0 && !/^\([^)]+\)$/.test(seg) && !seg.startsWith('@'))
    .map((seg) => {
      const catchAll = /^\[\[\.\.\.([^\]]+)\]\]$/.exec(seg) ?? /^\[\.\.\.([^\]]+)\]$/.exec(seg);
      if (catchAll?.[1]) return `:${catchAll[1]}`;
      const dynamic = /^\[([^\]]+)\]$/.exec(seg);
      if (dynamic?.[1]) return `:${dynamic[1]}`;
      return seg;
    });

  return segments.length > 0 ? `/${segments.join('/')}` : '/';
}

function extractRoutePathParams(routePath: string): RouteInputField[] {
  const fields: RouteInputField[] = [];
  const seen = new Set<string>();
  const matches = routePath.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g);
  for (const m of matches) {
    const paramName = m[1];
    if (paramName && !seen.has(paramName)) {
      seen.add(paramName);
      fields.push({
        name: paramName,
        type: 'string',
        required: true,
        source: 'params',
        validator: 'route_param',
      });
    }
  }
  return fields;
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
    lowerFull.startsWith('https.request') ||
    lowerFull.startsWith('undici.request') ||
    lowerFull.startsWith('undici.fetch')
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
    lowerFull.includes('generateobject') ||
    lowerFull.includes('streamobject') ||
    lowerFull.includes('completions.create') ||
    lowerFull.includes('messages.create') ||
    lowerFull.includes('responses.create') ||
    lowerFull.includes('invokemodel') ||
    lowerFull.includes('invokecommand')
  ) {
    return { category: 'SINK_LLM_PROMPT', label: calleeText };
  }

  if (
    lowerFull.includes('jwt.verify') ||
    lowerFull.includes('jwt.decode') ||
    lowerFull === 'jwtverify'
  ) {
    return { category: 'SINK_AUTH_VERIFY', label: calleeText };
  }

  if (SQL_EXEC_METHODS.has(lowerMethod)) {
    return { category: 'SINK_DB_QUERY', label: calleeText };
  }

  return null;
}

interface PackageBinding {
  packageName: string;
  member?: string;
  whole: boolean;
  subpathMember?: string;
}

function parsePackageSpecifier(
  specifier: string,
): { packageName: string; subpathMember?: string } | null {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) {
    return null;
  }
  const parts = segmentByChar(specifier, '/');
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

function skipWrappers(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isNonNullExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isSatisfiesExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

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
    } else if (
      ts.isParenthesizedExpression(cur) ||
      ts.isNonNullExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression(cur)
    ) {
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

function isFunctionLikeNode(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  );
}

function formatFunctionSignature(
  node: ts.FunctionLikeDeclaration,
  fallbackName: string,
  sourceFile: ts.SourceFile,
  isMethod = false,
): string {
  const asyncPrefix = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? 'async ' : '';
  const params = node.parameters.map((p) => p.getText(sourceFile)).join(', ');
  const ret = node.type ? `: ${node.type.getText(sourceFile)}` : '';
  const kindWord = isMethod ? 'method' : 'function';
  return `${asyncPrefix}${kindWord} ${fallbackName}(${params})${ret}`;
}

function extractEntityTypeName(typeNode: ts.TypeNode | undefined, sourceFile: ts.SourceFile): string | null {
  if (!typeNode) return null;
  if (ts.isTypeReferenceNode(typeNode)) {
    const rawName = typeNode.typeName.getText(sourceFile);
    if (
      (rawName === 'Partial' ||
        rawName === 'Required' ||
        rawName === 'Readonly' ||
        rawName === 'Pick' ||
        rawName === 'Omit' ||
        rawName === 'Promise') &&
      typeNode.typeArguments?.[0]
    ) {
      return extractEntityTypeName(typeNode.typeArguments[0], sourceFile);
    }
    return lastDotSegment(rawName);
  }
  return null;
}

function renderTypeNodePrimitive(typeNode: ts.TypeNode | undefined, sourceFile: ts.SourceFile): string {
  if (!typeNode) return 'unknown';
  if (typeNode.kind === ts.SyntaxKind.StringKeyword) return 'string';
  if (typeNode.kind === ts.SyntaxKind.NumberKeyword) return 'number';
  if (typeNode.kind === ts.SyntaxKind.BooleanKeyword) return 'boolean';
  if (typeNode.kind === ts.SyntaxKind.AnyKeyword || typeNode.kind === ts.SyntaxKind.UnknownKeyword) {
    return 'unknown';
  }
  if (ts.isArrayTypeNode(typeNode)) return 'array';
  if (ts.isTypeLiteralNode(typeNode)) return 'object';
  if (ts.isUnionTypeNode(typeNode)) {
    const nonNull = typeNode.types.filter(
      (t) =>
        t.kind !== ts.SyntaxKind.UndefinedKeyword &&
        t.kind !== ts.SyntaxKind.NullKeyword &&
        !(ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword),
    );
    if (nonNull.length === 1 && nonNull[0]) {
      return renderTypeNodePrimitive(nonNull[0], sourceFile);
    }
    return nonNull.map((t) => renderTypeNodePrimitive(t, sourceFile)).join('|') || 'unknown';
  }
  return typeNode.getText(sourceFile);
}

function parseZodFieldExpr(
  propName: string,
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
): RouteInputField {
  const calls: Array<{ name: string; argText?: string }> = [];
  let cur: ts.Expression = skipWrappers(expr);

  while (ts.isCallExpression(cur)) {
    if (ts.isPropertyAccessExpression(cur.expression)) {
      const mName = cur.expression.name.text;
      const firstArg = cur.arguments[0];
      const argText = firstArg ? firstArg.getText(sourceFile) : undefined;
      calls.unshift({ name: mName, ...(argText ? { argText } : {}) });
      cur = skipWrappers(cur.expression.expression);
    } else {
      break;
    }
  }

  let fieldType = 'unknown';
  let required = true;
  const constraints: string[] = [];

  for (const c of calls) {
    const low = c.name.toLowerCase();
    if (
      low === 'string' ||
      low === 'number' ||
      low === 'boolean' ||
      low === 'array' ||
      low === 'object' ||
      low === 'enum' ||
      low === 'nativeenum' ||
      low === 'record' ||
      low === 'union' ||
      low === 'literal' ||
      low === 'bigint' ||
      low === 'date'
    ) {
      fieldType = low === 'nativeenum' ? 'enum' : low;
    } else if (low === 'optional' || low === 'nullish' || low === 'default') {
      required = false;
    } else if (low === 'coerce') {
      continue;
    } else if (
      low === 'int' ||
      low === 'positive' ||
      low === 'nonnegative' ||
      low === 'negative' ||
      low === 'nonpositive' ||
      low === 'email' ||
      low === 'uuid' ||
      low === 'url' ||
      low === 'cuid' ||
      low === 'nonempty'
    ) {
      constraints.push(c.name);
    } else if (
      low === 'min' ||
      low === 'max' ||
      low === 'gt' ||
      low === 'gte' ||
      low === 'lt' ||
      low === 'lte' ||
      low === 'length' ||
      low === 'regex'
    ) {
      constraints.push(c.argText !== undefined ? `${c.name}(${c.argText})` : c.name);
    }
  }

  return {
    name: propName,
    type: fieldType,
    required,
    source: 'body',
    validator: 'zod',
    ...(constraints.length > 0 ? { constraints } : {}),
  };
}

function unwrapZodObjectLiteral(
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
): ts.ObjectLiteralExpression | null {
  let cur = skipWrappers(expr);
  while (ts.isCallExpression(cur) && ts.isPropertyAccessExpression(cur.expression)) {
    const mName = cur.expression.name.text;
    const baseText = cur.expression.expression.getText(sourceFile);
    if (
      mName === 'object' &&
      (baseText === 'z' || baseText === 'zod' || baseText.endsWith('.z')) &&
      cur.arguments[0] &&
      ts.isObjectLiteralExpression(cur.arguments[0])
    ) {
      return cur.arguments[0];
    }
    if (
      ['strict', 'passthrough', 'strip', 'partial', 'required', 'refine', 'superRefine', 'transform'].includes(
        mName,
      )
    ) {
      cur = skipWrappers(cur.expression.expression);
      continue;
    }
    break;
  }
  return null;
}

function parseTypeBoxObjectFields(
  obj: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
): RouteInputField[] {
  const fields: RouteInputField[] = [];
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const propName = propertyNameText(prop.name, sourceFile);
    if (!propName) continue;
    let init = skipWrappers(prop.initializer);
    let required = true;

    if (
      ts.isCallExpression(init) &&
      ts.isPropertyAccessExpression(init.expression) &&
      init.expression.name.text === 'Optional' &&
      init.arguments[0]
    ) {
      required = false;
      init = skipWrappers(init.arguments[0]);
    }

    let fieldType = 'unknown';
    const constraints: string[] = [];
    if (ts.isCallExpression(init) && ts.isPropertyAccessExpression(init.expression)) {
      const tName = init.expression.name.text.toLowerCase();
      if (tName === 'integer') fieldType = 'number';
      else if (['string', 'number', 'boolean', 'array', 'object', 'record', 'union', 'literal'].includes(tName)) {
        fieldType = tName;
      }
      if (tName === 'integer') constraints.push('integer');
      for (const arg of init.arguments) {
        if (ts.isObjectLiteralExpression(arg)) {
          for (const optProp of arg.properties) {
            if (ts.isPropertyAssignment(optProp)) {
              const optKey = propertyNameText(optProp.name, sourceFile);
              if (
                optKey &&
                ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'format', 'pattern'].includes(
                  optKey,
                )
              ) {
                constraints.push(`${optKey}:${optProp.initializer.getText(sourceFile)}`);
              }
            }
          }
        }
      }
    }

    fields.push({
      name: propName,
      type: fieldType,
      required,
      source: 'body',
      validator: 'typebox',
      ...(constraints.length > 0 ? { constraints } : {}),
    });
  }
  return fields;
}

function parseJoiObjectFields(
  obj: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
): RouteInputField[] {
  const fields: RouteInputField[] = [];
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const propName = propertyNameText(prop.name, sourceFile);
    if (!propName) continue;

    const calls: Array<{ name: string; argText?: string }> = [];
    let cur: ts.Expression = skipWrappers(prop.initializer);
    while (ts.isCallExpression(cur) && ts.isPropertyAccessExpression(cur.expression)) {
      const mName = cur.expression.name.text;
      const firstArg = cur.arguments[0];
      const argText = firstArg ? firstArg.getText(sourceFile) : undefined;
      calls.unshift({ name: mName, ...(argText ? { argText } : {}) });
      cur = skipWrappers(cur.expression.expression);
    }

    let fieldType = 'unknown';
    let required = false;
    const constraints: string[] = [];

    for (const c of calls) {
      const low = c.name.toLowerCase();
      if (['string', 'number', 'boolean', 'array', 'object', 'date'].includes(low)) {
        fieldType = low;
      } else if (low === 'required') {
        required = true;
      } else if (low === 'optional') {
        required = false;
      } else if (['integer', 'positive', 'negative', 'email', 'uuid', 'uri', 'alphanum'].includes(low)) {
        constraints.push(c.name);
      } else if (['min', 'max', 'greater', 'less', 'length', 'valid', 'pattern'].includes(low)) {
        constraints.push(c.argText !== undefined ? `${c.name}(${c.argText})` : c.name);
      }
    }

    fields.push({
      name: propName,
      type: fieldType,
      required,
      source: 'body',
      validator: 'joi',
      ...(constraints.length > 0 ? { constraints } : {}),
    });
  }
  return fields;
}

function parseJsonSchemaObjectFields(
  obj: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
  source: RouteInputField['source'] = 'body',
): RouteInputField[] | null {
  let propsObj: ts.ObjectLiteralExpression | undefined;
  const requiredSet = new Set<string>();

  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = propertyNameText(prop.name, sourceFile);
    if (key === 'properties' && ts.isObjectLiteralExpression(prop.initializer)) {
      propsObj = prop.initializer;
    } else if (key === 'required' && ts.isArrayLiteralExpression(prop.initializer)) {
      for (const el of prop.initializer.elements) {
        if (ts.isStringLiteralLike(el)) requiredSet.add(el.text);
      }
    }
  }

  if (!propsObj) return null;

  const fields: RouteInputField[] = [];
  for (const prop of propsObj.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) continue;
    const fieldName = propertyNameText(prop.name, sourceFile);
    if (!fieldName) continue;
    let fieldType = 'unknown';
    const constraints: string[] = [];
    for (const sub of prop.initializer.properties) {
      if (!ts.isPropertyAssignment(sub)) continue;
      const subKey = propertyNameText(sub.name, sourceFile);
      if (subKey === 'type' && ts.isStringLiteralLike(sub.initializer)) {
        fieldType = sub.initializer.text;
      } else if (
        subKey &&
        ['minimum', 'maximum', 'minLength', 'maxLength', 'format', 'pattern', 'enum'].includes(subKey)
      ) {
        constraints.push(`${subKey}:${sub.initializer.getText(sourceFile)}`);
      }
    }
    fields.push({
      name: fieldName,
      type: fieldType,
      required: requiredSet.has(fieldName),
      source,
      validator: 'json_schema',
      ...(constraints.length > 0 ? { constraints } : {}),
    });
  }
  return fields;
}

function parseTypeMembersFields(
  members: readonly ts.TypeElement[],
  sourceFile: ts.SourceFile,
  source: RouteInputField['source'] = 'body',
  forceOptional = false,
): RouteInputField[] {
  const fields: RouteInputField[] = [];
  for (const member of members) {
    if (!ts.isPropertySignature(member)) continue;
    const propName = propertyNameText(member.name, sourceFile);
    if (!propName) continue;
    const isUnionOptional =
      Boolean(member.type) &&
      ts.isUnionTypeNode(member.type!) &&
      member.type.types.some((t) => t.kind === ts.SyntaxKind.UndefinedKeyword);
    fields.push({
      name: propName,
      type: renderTypeNodePrimitive(member.type, sourceFile),
      required: !forceOptional && !member.questionToken && !isUnionOptional,
      source,
      validator: 'ts_type',
    });
  }
  return fields;
}

function parseInlineValidatorOrJsonSchema(
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
  source: RouteInputField['source'] = 'body',
): RouteInputField[] | null {
  const unwrapped = skipWrappers(expr);
  const zodObj = unwrapZodObjectLiteral(unwrapped, sourceFile);
  if (zodObj) {
    const out: RouteInputField[] = [];
    for (const prop of zodObj.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const name = propertyNameText(prop.name, sourceFile);
      if (!name) continue;
      out.push({ ...parseZodFieldExpr(name, prop.initializer, sourceFile), source });
    }
    return out;
  }

  if (
    ts.isCallExpression(unwrapped) &&
    ts.isPropertyAccessExpression(unwrapped.expression) &&
    unwrapped.arguments[0] &&
    ts.isObjectLiteralExpression(unwrapped.arguments[0])
  ) {
    const baseText = unwrapped.expression.expression.getText(sourceFile);
    const mName = unwrapped.expression.name.text;
    if (baseText === 'Type' && mName === 'Object') {
      return parseTypeBoxObjectFields(unwrapped.arguments[0], sourceFile).map((f) => ({ ...f, source }));
    }
    if ((baseText === 'Joi' || baseText === 'joi') && mName === 'object') {
      return parseJoiObjectFields(unwrapped.arguments[0], sourceFile).map((f) => ({ ...f, source }));
    }
  }

  if (ts.isObjectLiteralExpression(unwrapped)) {
    return parseJsonSchemaObjectFields(unwrapped, sourceFile, source);
  }

  return null;
}

function extractClassDtoSchema(
  node: ts.ClassDeclaration,
  relativePath: string,
  sourceFile: ts.SourceFile,
): ExtractedSchemaDef | null {
  if (!node.name) return null;
  const className = node.name.text;
  let hasValidatorDecorator = false;
  const fields: RouteInputField[] = [];

  for (const member of node.members) {
    if (!ts.isPropertyDeclaration(member)) continue;
    const propName = propertyNameText(member.name, sourceFile);
    if (!propName) continue;

    const decorators = getDecoratorsList(member);
    let optionalByDecorator = false;
    let inferredType: string | undefined;
    const constraints: string[] = [];

    for (const dec of decorators) {
      const decExpr = dec.expression;
      const decName = ts.isCallExpression(decExpr)
        ? decExpr.expression.getText(sourceFile)
        : decExpr.getText(sourceFile);
      const shortDec = lastDotSegment(decName);
      if (CLASS_VALIDATOR_DECORATORS.has(shortDec)) {
        hasValidatorDecorator = true;
      }
      if (shortDec === 'IsOptional') {
        optionalByDecorator = true;
      } else if (shortDec === 'IsString' || shortDec === 'IsEmail' || shortDec === 'IsUUID' || shortDec === 'IsUrl') {
        inferredType = 'string';
        if (shortDec !== 'IsString') constraints.push(shortDec);
      } else if (shortDec === 'IsInt') {
        inferredType = 'number';
        constraints.push('IsInt');
      } else if (shortDec === 'IsNumber') {
        inferredType = 'number';
      } else if (shortDec === 'IsBoolean') {
        inferredType = 'boolean';
      } else if (shortDec === 'IsArray') {
        inferredType = 'array';
      } else if (CLASS_VALIDATOR_DECORATORS.has(shortDec)) {
        const argText =
          ts.isCallExpression(decExpr) && decExpr.arguments[0]
            ? decExpr.arguments[0].getText(sourceFile)
            : undefined;
        constraints.push(argText !== undefined ? `${shortDec}(${argText})` : shortDec);
      }
    }

    const propType = member.type ? renderTypeNodePrimitive(member.type, sourceFile) : (inferredType ?? 'unknown');
    fields.push({
      name: propName,
      type: propType,
      required: !member.questionToken && !optionalByDecorator,
      source: 'dto',
      validator: 'class_dto',
      ...(constraints.length > 0 ? { constraints } : {}),
    });
  }

  if (fields.length === 0) return null;
  if (!hasValidatorDecorator && !DTO_CLASS_NAME_PATTERN.test(className)) return null;

  return {
    name: className,
    sourceFile: relativePath,
    line: getLineNumber(sourceFile, node),
    kind: 'class_dto',
    fields,
  };
}

function extractSchemasFromSourceFile(
  sourceFile: ts.SourceFile,
  relativePath: string,
): ExtractedSchemaDef[] {
  const schemas: ExtractedSchemaDef[] = [];

  const visitTop = (node: ts.Node): void => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const schemaName = decl.name.text;
        const line = getLineNumber(sourceFile, decl);

        const zodObj = unwrapZodObjectLiteral(decl.initializer, sourceFile);
        if (zodObj) {
          const fields: RouteInputField[] = [];
          for (const prop of zodObj.properties) {
            if (!ts.isPropertyAssignment(prop)) continue;
            const pName = propertyNameText(prop.name, sourceFile);
            if (!pName) continue;
            fields.push(parseZodFieldExpr(pName, prop.initializer, sourceFile));
          }
          schemas.push({ name: schemaName, sourceFile: relativePath, line, kind: 'zod', fields });
          continue;
        }

        const init = skipWrappers(decl.initializer);
        if (
          ts.isCallExpression(init) &&
          ts.isPropertyAccessExpression(init.expression) &&
          init.arguments[0] &&
          ts.isObjectLiteralExpression(init.arguments[0])
        ) {
          const baseText = init.expression.expression.getText(sourceFile);
          const mName = init.expression.name.text;
          if (baseText === 'Type' && mName === 'Object') {
            schemas.push({
              name: schemaName,
              sourceFile: relativePath,
              line,
              kind: 'typebox',
              fields: parseTypeBoxObjectFields(init.arguments[0], sourceFile),
            });
            continue;
          }
          if ((baseText === 'Joi' || baseText === 'joi') && mName === 'object') {
            schemas.push({
              name: schemaName,
              sourceFile: relativePath,
              line,
              kind: 'joi',
              fields: parseJoiObjectFields(init.arguments[0], sourceFile),
            });
            continue;
          }
        }
      }
    } else if (ts.isClassDeclaration(node)) {
      const dto = extractClassDtoSchema(node, relativePath, sourceFile);
      if (dto) schemas.push(dto);
    } else if (ts.isInterfaceDeclaration(node)) {
      const fields = parseTypeMembersFields(node.members, sourceFile, 'body');
      if (fields.length > 0) {
        schemas.push({
          name: node.name.text,
          sourceFile: relativePath,
          line: getLineNumber(sourceFile, node),
          kind: 'ts_type',
          fields,
        });
      }
    } else if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
      const fields = parseTypeMembersFields(node.type.members, sourceFile, 'body');
      if (fields.length > 0) {
        schemas.push({
          name: node.name.text,
          sourceFile: relativePath,
          line: getLineNumber(sourceFile, node),
          kind: 'ts_type',
          fields,
        });
      }
    }
  };

  sourceFile.forEachChild(visitTop);
  return schemas;
}

interface StatePrepassResult {
  moduleStateStores: Set<string>;
  moduleMutableVars: Set<string>;
  thisStateFields: Set<string>;
  httpClientBaseUrls: Map<string, string>;
}

function isMapOrSetNewExpr(expr: ts.Expression): boolean {
  const cur = skipWrappers(expr);
  if (!ts.isNewExpression(cur)) return false;
  if (!ts.isIdentifier(cur.expression)) return false;
  const name = cur.expression.text;
  return name === 'Map' || name === 'Set' || /(?:Cache|Store)$/.test(name);
}

function isObjectOrArrayContainerInit(expr: ts.Expression): boolean {
  const cur = skipWrappers(expr);
  if (ts.isArrayLiteralExpression(cur) || ts.isObjectLiteralExpression(cur)) return true;
  if (
    ts.isCallExpression(cur) &&
    cur.expression.getText() === 'Object.create'
  ) {
    return true;
  }
  return false;
}

function collectStateContainersAndHttpClients(
  sourceFile: ts.SourceFile,
): StatePrepassResult {
  const moduleStateStores = new Set<string>();
  const moduleMutableVars = new Set<string>();
  const candidateContainers = new Set<string>();
  const thisStateFields = new Set<string>();
  const httpClientBaseUrls = new Map<string, string>();

  const extractStaticString = (expr: ts.Expression | undefined): string | null => {
    if (!expr) return null;
    if (ts.isStringLiteralLike(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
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

  for (const stmt of sourceFile.statements) {
    if (ts.isVariableStatement(stmt)) {
      const isLet = (stmt.declarationList.flags & ts.NodeFlags.Let) !== 0;
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const varName = decl.name.text;
        const init = decl.initializer ? skipWrappers(decl.initializer) : undefined;

        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          continue;
        }

        if (
          init &&
          ts.isCallExpression(init) &&
          ts.isPropertyAccessExpression(init.expression)
        ) {
          const base = init.expression.expression.getText(sourceFile);
          const m = init.expression.name.text;
          if (
            ((base === 'axios' && m === 'create') || (base === 'got' && m === 'extend')) &&
            init.arguments[0] &&
            ts.isObjectLiteralExpression(init.arguments[0])
          ) {
            for (const p of init.arguments[0].properties) {
              if (!ts.isPropertyAssignment(p)) continue;
              const pName = propertyNameText(p.name, sourceFile);
              if (pName === 'baseURL' || pName === 'prefixUrl') {
                const urlVal = extractStaticString(p.initializer);
                if (urlVal) httpClientBaseUrls.set(varName, urlVal);
              }
            }
          }
        }

        if (isLet) {
          moduleMutableVars.add(varName);
          moduleStateStores.add(varName);
        } else if (init && isMapOrSetNewExpr(init)) {
          moduleStateStores.add(varName);
        } else if (init && isObjectOrArrayContainerInit(init)) {
          candidateContainers.add(varName);
          if (ts.isObjectLiteralExpression(init)) {
            for (const prop of init.properties) {
              if (ts.isPropertyAssignment(prop) && prop.initializer) {
                const propName = propertyNameText(prop.name, sourceFile);
                if (propName && (isMapOrSetNewExpr(prop.initializer) || ts.isArrayLiteralExpression(skipWrappers(prop.initializer)))) {
                  thisStateFields.add(propName);
                }
              }
            }
          }
        }
      }
    } else if (ts.isClassDeclaration(stmt)) {
      for (const member of stmt.members) {
        if (ts.isPropertyDeclaration(member) && member.initializer) {
          const propName = propertyNameText(member.name, sourceFile);
          if (propName && (isMapOrSetNewExpr(member.initializer) || isObjectOrArrayContainerInit(member.initializer))) {
            thisStateFields.add(propName);
          }
        }
      }
    }
  }

  if (candidateContainers.size > 0) {
    const candidateAliases = new Map<string, string>();
    const scanAliasesAndMutations = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const init = skipWrappers(node.initializer);
        if (ts.isElementAccessExpression(init) && ts.isIdentifier(init.expression)) {
          const base = init.expression.text;
          if (candidateContainers.has(base)) {
            candidateAliases.set(node.name.text, base);
          }
        }
      } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        if (ts.isIdentifier(node.expression.expression)) {
          const base = node.expression.expression.text;
          const m = node.expression.name.text.toLowerCase();
          if (candidateContainers.has(base) && EXPLICIT_MUTATION_METHODS.has(m)) {
            moduleStateStores.add(base);
          }
        }
      } else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        const left = skipWrappers(node.left);
        if (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) {
          let root: ts.Expression = left.expression;
          while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root)) {
            root = root.expression;
          }
          if (ts.isIdentifier(root)) {
            if (candidateContainers.has(root.text)) {
              moduleStateStores.add(root.text);
            }
            const aliased = candidateAliases.get(root.text);
            if (aliased) {
              moduleStateStores.add(aliased);
            }
          }
        }
      } else if (ts.isDeleteExpression(node)) {
        const expr = skipWrappers(node.expression);
        if ((ts.isElementAccessExpression(expr) || ts.isPropertyAccessExpression(expr)) && ts.isIdentifier(expr.expression)) {
          if (candidateContainers.has(expr.expression.text)) {
            moduleStateStores.add(expr.expression.text);
          }
        }
      }
      node.forEachChild(scanAliasesAndMutations);
    };
    scanAliasesAndMutations(sourceFile);
  }

  return {
    moduleStateStores,
    moduleMutableVars,
    thisStateFields,
    httpClientBaseUrls,
  };
}

interface ResolvedStoreCallTarget {
  storeName: string;
  methodName: string;
  fromBuilderChain: boolean;
}

function resolveStoreCallTarget(
  callExpr: ts.CallExpression,
  sourceFile: ts.SourceFile,
  moduleStateStores: ReadonlySet<string>,
  thisStateFields: ReadonlySet<string>,
  localStateAliases: ReadonlyMap<string, string>,
): ResolvedStoreCallTarget | null {
  if (!ts.isPropertyAccessExpression(callExpr.expression)) return null;
  const methodName = callExpr.expression.name.text;
  const recv = skipWrappers(callExpr.expression.expression);

  // 1. `<ident>.<method>()`
  if (ts.isIdentifier(recv)) {
    const ident = recv.text;
    const aliased = localStateAliases.get(ident);
    if (aliased) {
      return { storeName: aliased, methodName, fromBuilderChain: false };
    }
    if (moduleStateStores.has(ident) || isTechnicalStoreIdent(ident)) {
      return { storeName: ident, methodName, fromBuilderChain: false };
    }
    return null;
  }

  // 2. `this.<prop>.<method>()` or `<ormClient>.<model>.<method>()` or `this.<ormClient>.<model>.<method>()`
  if (ts.isPropertyAccessExpression(recv)) {
    const outerExpr = skipWrappers(recv.expression);
    const prop = recv.name.text;

    if (outerExpr.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(outerExpr) && outerExpr.text === 'self')) {
      if (thisStateFields.has(prop) || isTechnicalStoreIdent(prop)) {
        return { storeName: prop, methodName, fromBuilderChain: false };
      }
      return null;
    }

    if (ts.isIdentifier(outerExpr) && isOrmClientRoot(outerExpr.text) && !prop.startsWith('$')) {
      return { storeName: prop, methodName, fromBuilderChain: false };
    }

    if (
      ts.isIdentifier(outerExpr) &&
      (moduleStateStores.has(outerExpr.text) || isTechnicalStoreIdent(outerExpr.text))
    ) {
      return { storeName: outerExpr.text, methodName, fromBuilderChain: false };
    }

    if (ts.isPropertyAccessExpression(outerExpr)) {
      const rootExpr = skipWrappers(outerExpr.expression);
      const midProp = outerExpr.name.text;
      if (
        (rootExpr.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(rootExpr) && rootExpr.text === 'self')) &&
        isOrmClientRoot(midProp) &&
        !prop.startsWith('$')
      ) {
        return { storeName: prop, methodName, fromBuilderChain: false };
      }
    }
  }

  // 3. Query-builder table selector chain: `knex('orders').where(...).update(...)` or `db.collection('orders').updateOne(...)`
  if (ts.isCallExpression(recv)) {
    let curCall: ts.CallExpression | undefined = recv;
    let sawChainedStep = false;
    while (curCall) {
      if (ts.isIdentifier(curCall.expression) && isOrmClientRoot(curCall.expression.text)) {
        const tblArg = curCall.arguments[0];
        if (tblArg && ts.isStringLiteralLike(tblArg) && tblArg.text.trim()) {
          return { storeName: tblArg.text.trim(), methodName, fromBuilderChain: sawChainedStep };
        }
        break;
      }
      if (ts.isPropertyAccessExpression(curCall.expression)) {
        const subMethod = curCall.expression.name.text.toLowerCase();
        const subRecv = skipWrappers(curCall.expression.expression);
        if (
          (subMethod === 'collection' || subMethod === 'table' || subMethod === 'from') &&
          curCall.arguments[0] &&
          ts.isStringLiteralLike(curCall.arguments[0])
        ) {
          return {
            storeName: curCall.arguments[0].text.trim(),
            methodName,
            fromBuilderChain: sawChainedStep,
          };
        }
        if (STORE_PLUMBING_METHODS.has(subMethod) && ts.isCallExpression(subRecv)) {
          sawChainedStep = true;
          curCall = subRecv;
          continue;
        }
      }
      break;
    }
  }

  return null;
}

interface SqlEffectSummary {
  isRead: boolean;
  isWrite: boolean;
  marksTxScope: boolean;
  tableName?: string;
}

function inspectSqlText(sqlRaw: string): SqlEffectSummary | null {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();
  if (!sql) return null;

  const marksTxScope =
    /^\s*(?:BEGIN\s+(?:IMMEDIATE|EXCLUSIVE|TRANSACTION)|START\s+TRANSACTION)\b/i.test(sql) ||
    /\b(?:FOR\s+UPDATE|LOCK\s+IN\s+SHARE\s+MODE)\b/i.test(sql);

  const writeMatch =
    /\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+[`"[\]]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql) ??
    /\bREPLACE\s+INTO\s+[`"[\]]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql) ??
    /\bUPDATE\s+[`"[\]]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql) ??
    /\bDELETE\s+FROM\s+[`"[\]]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql);

  if (writeMatch?.[1]) {
    return {
      isRead: false,
      isWrite: true,
      marksTxScope,
      tableName: writeMatch[1],
    };
  }

  if (/\bSELECT\b/i.test(sql)) {
    const fromMatch = /\bFROM\s+[`"[\]]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql);
    return {
      isRead: true,
      isWrite: false,
      marksTxScope,
      ...(fromMatch?.[1] ? { tableName: fromMatch[1] } : {}),
    };
  }

  if (marksTxScope) {
    return { isRead: false, isWrite: false, marksTxScope: true };
  }

  return null;
}

function extractOutboundIdentityMetadata(
  args: readonly ts.Expression[],
  sourceFile: ts.SourceFile,
): { forwardedHeaders: string[]; forwardedFields: string[] } {
  const headers = new Set<string>();
  const fields = new Set<string>();

  const scanPayloadObject = (obj: ts.ObjectLiteralExpression, depth = 0) => {
    if (depth > 3) return;
    for (const prop of obj.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = propertyNameText(prop.name, sourceFile);
        if (key && IDENTITY_FIELD_NAMES.has(key)) {
          fields.add(key);
        }
        if (ts.isObjectLiteralExpression(prop.initializer)) {
          scanPayloadObject(prop.initializer, depth + 1);
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text;
        if (IDENTITY_FIELD_NAMES.has(key)) {
          fields.add(key);
        }
      }
    }
  };

  const scanHeadersObject = (obj: ts.ObjectLiteralExpression) => {
    for (const prop of obj.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = propertyNameText(prop.name, sourceFile);
        if (key && isIdentityHeaderName(key)) {
          headers.add(key.trim().toLowerCase());
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text;
        if (isIdentityHeaderName(key)) {
          headers.add(key.trim().toLowerCase());
        }
      }
    }
  };

  const scanArgExpr = (expr: ts.Expression) => {
    const unwrapped = skipWrappers(expr);
    if (
      ts.isCallExpression(unwrapped) &&
      unwrapped.expression.getText(sourceFile) === 'JSON.stringify' &&
      unwrapped.arguments[0] &&
      ts.isObjectLiteralExpression(skipWrappers(unwrapped.arguments[0]))
    ) {
      scanPayloadObject(skipWrappers(unwrapped.arguments[0]) as ts.ObjectLiteralExpression);
      return;
    }

    if (!ts.isObjectLiteralExpression(unwrapped)) return;
    scanPayloadObject(unwrapped);

    for (const prop of unwrapped.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const key = propertyNameText(prop.name, sourceFile);
      const val = skipWrappers(prop.initializer);
      if (key === 'headers' && ts.isObjectLiteralExpression(val)) {
        scanHeadersObject(val);
      } else if (
        (key === 'body' || key === 'json' || key === 'data' || key === 'value' || key === 'messages') &&
        ts.isObjectLiteralExpression(val)
      ) {
        scanPayloadObject(val);
      } else if (
        key === 'body' &&
        ts.isCallExpression(val) &&
        val.expression.getText(sourceFile) === 'JSON.stringify' &&
        val.arguments[0] &&
        ts.isObjectLiteralExpression(skipWrappers(val.arguments[0]))
      ) {
        scanPayloadObject(skipWrappers(val.arguments[0]) as ts.ObjectLiteralExpression);
      } else if (key === 'messages' && ts.isArrayLiteralExpression(val)) {
        for (const el of val.elements) {
          if (ts.isObjectLiteralExpression(el)) scanArgExpr(el);
        }
      }
    }
  };

  for (const arg of args) {
    scanArgExpr(arg);
  }

  return {
    forwardedHeaders: Array.from(headers),
    forwardedFields: Array.from(fields),
  };
}

interface ScopeExecutionTracker {
  nodeId: string;
  ioEffects: Set<TechnicalIoEffect>;
  sawTxScopeWrapper: boolean;
  activeSequentialTx: boolean;
  sawNonTxRead: boolean;
  sawAwaitAfterNonTxRead: boolean;
  sawNonTxWrite: boolean;
  sawTxWrite: boolean;
  hasAwaitBetweenReadAndWrite: boolean;
  localStateAliases: Map<string, string>;
  localShadowedVars: Set<string>;
  acceptedHeaders: Set<string>;
  inputSchemaName?: string;
  inputSchemaFields: RouteInputField[];
  emittedWriteHints: StateAccessHint[];
  emittedReadHints: StateAccessHint[];
}

function createScopeTracker(nodeId: string, initialTxScoped = false): ScopeExecutionTracker {
  const ioEffects = new Set<TechnicalIoEffect>();
  if (initialTxScoped) ioEffects.add('TX_SCOPE');
  return {
    nodeId,
    ioEffects,
    sawTxScopeWrapper: initialTxScoped,
    activeSequentialTx: initialTxScoped,
    sawNonTxRead: false,
    sawAwaitAfterNonTxRead: false,
    sawNonTxWrite: false,
    sawTxWrite: false,
    hasAwaitBetweenReadAndWrite: false,
    localStateAliases: new Map<string, string>(),
    localShadowedVars: new Set<string>(),
    acceptedHeaders: new Set<string>(),
    inputSchemaFields: [],
    emittedWriteHints: [],
    emittedReadHints: [],
  };
}

const AUXILIARY_LOG_STORE_RE =
  /^(?:audit|audits|audit_?logs?|audit_?events?|logs?|logger|telemetry|metrics?)$/i;

function finalizeScopeMetadata(
  targetNode: RawCodeGraphNode | undefined,
  tracker: ScopeExecutionTracker,
  sameFileSchemas: ReadonlyMap<string, ExtractedSchemaDef>,
): void {
  if (!targetNode) return;
  const meta: GraphNodeMetadata = { ...(targetNode.metadata ?? {}) };

  if (tracker.sawTxScopeWrapper || tracker.activeSequentialTx) {
    tracker.ioEffects.add('TX_SCOPE');
  }

  const hasNonTxPrimaryWrite = tracker.emittedWriteHints.some(
    (h) => !h.txScoped && !AUXILIARY_LOG_STORE_RE.test(h.storeName),
  );
  const hasTxProtection =
    tracker.sawTxWrite || tracker.sawTxScopeWrapper || tracker.activeSequentialTx;

  if (tracker.sawNonTxWrite && (hasNonTxPrimaryWrite || !hasTxProtection)) {
    meta.txScoped = false;
    meta.hasAtomicLockHint = false;
    if (tracker.hasAwaitBetweenReadAndWrite) {
      meta.hasAwaitBetweenReadAndWrite = true;
    }
    for (const h of tracker.emittedWriteHints) {
      if (!h.txScoped) {
        h.hasAtomicLockHint = false;
        h.txScoped = false;
        if (tracker.hasAwaitBetweenReadAndWrite) {
          h.hasAwaitBetweenReadAndWrite = true;
        }
      }
    }
  } else if (hasTxProtection) {
    meta.txScoped = true;
    meta.hasAtomicLockHint = true;
  } else {
    meta.hasAtomicLockHint = false;
  }

  if (tracker.ioEffects.size > 0) {
    meta.ioEffects = Array.from(tracker.ioEffects);
  }

  if (tracker.acceptedHeaders.size > 0) {
    const mergedHeaders = new Set([...(meta.acceptedHeaders ?? []), ...tracker.acceptedHeaders]);
    meta.acceptedHeaders = Array.from(mergedHeaders);
  }

  const schemaName = tracker.inputSchemaName ?? meta.inputSchemaName;
  if (schemaName) {
    meta.inputSchemaName = schemaName;
    const localSchema = sameFileSchemas.get(schemaName);
    if (localSchema) {
      meta.inputSchemaFields = mergeInputFields(meta.inputSchemaFields, localSchema.fields);
    }
  }

  if (tracker.inputSchemaFields.length > 0) {
    meta.inputSchemaFields = mergeInputFields(meta.inputSchemaFields, tracker.inputSchemaFields);
  }

  targetNode.metadata = meta;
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
  const nodeById = new Map<string, RawCodeGraphNode>([[fileNodeId, nodes[0]!]]);
  const edges: RawCodeGraphEdge[] = [];
  const imports: ExtractedImport[] = [];
  const reExports: ExtractedReExport[] = [];
  const propertyTypes: ExtractedPropertyType[] = [];
  const mounts: RouterMountHint[] = [];
  const unresolvedCalls: UnresolvedCallHint[] = [];
  const writesState: StateAccessHint[] = [];
  const readsState: StateAccessHint[] = [];
  const externalCalls: ExternalPackageCall[] = [];
  const externalCallKeys = new Set<string>();

  const packageBindings = collectPackageBindings(sourceFile);
  const { moduleStateStores, moduleMutableVars, thisStateFields, httpClientBaseUrls } =
    collectStateContainersAndHttpClients(sourceFile);
  const schemas = extractSchemasFromSourceFile(sourceFile, relativePath);
  const sameFileSchemas = new Map(schemas.map((s) => [s.name, s]));
  const isNextRouteFile = NEXT_ROUTE_FILE_PATTERN.test(relativePath);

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

  const addNode = (node: RawCodeGraphNode): RawCodeGraphNode => {
    const existing = nodeById.get(node.id);
    if (existing) return existing;
    nodeById.set(node.id, node);
    nodes.push(node);
    return node;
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

  const emitSinkNode = (
    category: SinkCategory,
    label: string,
    callerId: string,
    line: number,
  ) => {
    const sinkId = `sink:${category}:${relativePath}:${line}`;
    addNode({
      id: sinkId,
      label: `${category}:${label}`,
      kind: 'sink',
      sourceFile: relativePath,
      line,
      metadata: { sinkCategory: category },
    });
    edges.push({
      source: callerId,
      target: sinkId,
      relation: 'reaches_sink',
      confidence: 'EXTRACTED',
      location: `${relativePath}:${line}`,
    });
  };

  const recordStateRead = (
    callerId: string,
    storeName: string,
    line: number,
    tracker: ScopeExecutionTracker,
    inTxScope: boolean,
  ) => {
    const effectiveTx = inTxScope || tracker.activeSequentialTx;
    const storeId = ensureStoreNode(storeName, line);
    edges.push({
      source: callerId,
      target: storeId,
      relation: 'reads_state',
      confidence: 'EXTRACTED',
      location: `${relativePath}:${line}`,
    });
    const hint: StateAccessHint = {
      callerId,
      storeName,
      line,
      hasAtomicLockHint: effectiveTx,
      txScoped: effectiveTx,
    };
    readsState.push(hint);
    tracker.emittedReadHints.push(hint);
    tracker.ioEffects.add('DB_READ');
    if (!effectiveTx) {
      tracker.sawNonTxRead = true;
    }
  };

  const recordStateWrite = (
    callerId: string,
    storeName: string,
    line: number,
    sinkLabel: string,
    confidence: 'EXTRACTED' | 'INFERRED',
    tracker: ScopeExecutionTracker,
    inTxScope: boolean,
  ) => {
    const effectiveTx = inTxScope || tracker.activeSequentialTx;
    const storeId = ensureStoreNode(storeName, line);
    edges.push({
      source: callerId,
      target: storeId,
      relation: 'writes_state',
      confidence,
      location: `${relativePath}:${line}`,
      txScoped: effectiveTx,
    });
    const awaitRace = !effectiveTx && tracker.sawAwaitAfterNonTxRead;
    if (effectiveTx) {
      tracker.sawTxWrite = true;
      tracker.ioEffects.add('TX_SCOPE');
    } else {
      tracker.sawNonTxWrite = true;
      if (awaitRace) {
        tracker.hasAwaitBetweenReadAndWrite = true;
      }
    }
    const hint: StateAccessHint = {
      callerId,
      storeName,
      line,
      hasAtomicLockHint: effectiveTx,
      txScoped: effectiveTx,
      ...(awaitRace ? { hasAwaitBetweenReadAndWrite: true } : {}),
    };
    writesState.push(hint);
    tracker.emittedWriteHints.push(hint);
    tracker.ioEffects.add('DB_WRITE');
    emitSinkNode(STATE_WRITE_SINK_CATEGORY, sinkLabel, callerId, line);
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

  const recordExportDeclaration = (decl: ts.ExportDeclaration) => {
    if (!decl.moduleSpecifier || !ts.isStringLiteral(decl.moduleSpecifier)) return;
    const specifier = decl.moduleSpecifier.text;
    const exportedNames: Array<{ exportedName: string; sourceName: string }> = [];
    if (!decl.exportClause) {
      exportedNames.push({ exportedName: '*', sourceName: '*' });
    } else if (ts.isNamespaceExport(decl.exportClause)) {
      exportedNames.push({ exportedName: decl.exportClause.name.text, sourceName: '*' });
    } else if (ts.isNamedExports(decl.exportClause)) {
      for (const el of decl.exportClause.elements) {
        exportedNames.push({
          exportedName: el.name.text,
          sourceName: el.propertyName?.text ?? el.name.text,
        });
      }
    }
    reExports.push({ fromFile: relativePath, specifier, exportedNames });
    imports.push({
      fromFile: relativePath,
      specifier,
      importedNames: exportedNames.map((e) => ({
        localName: e.exportedName,
        exportedName: e.sourceName,
      })),
    });
  };

  const recordFunctionParamTypes = (fnId: string, params: readonly ts.ParameterDeclaration[], tracker: ScopeExecutionTracker) => {
    for (const param of params) {
      if (!ts.isIdentifier(param.name)) continue;
      const paramName = param.name.text;
      tracker.localShadowedVars.add(paramName);
      const entityType = extractEntityTypeName(param.type, sourceFile);
      if (
        entityType &&
        !['string', 'number', 'boolean', 'unknown', 'any', 'object', 'FastifyInstance', 'FastifyRequest', 'FastifyReply', 'Request', 'Response', 'NextFunction', 'NextRequest'].includes(
          entityType,
        )
      ) {
        propertyTypes.push({
          ownerId: fnId,
          propertyName: paramName,
          typeName: entityType,
        });
      }
    }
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
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = extractStringOrEnvExpr(expr.left);
      const right = extractStringOrEnvExpr(expr.right);
      if (left !== null || right !== null) {
        const lPart = left ?? `\${${expr.left.getText(sourceFile)}}`;
        const rPart = right ?? `\${${expr.right.getText(sourceFile)}}`;
        return `${lPart}${rPart}`;
      }
    }
    const text = expr.getText(sourceFile);
    if (text.startsWith('process.env.')) return text;
    return null;
  };

  const isRequestHeadersExpr = (expr: ts.Expression): boolean => {
    const unwrapped = skipWrappers(expr);
    return (
      ts.isPropertyAccessExpression(unwrapped) &&
      unwrapped.name.text === 'headers'
    );
  };

  const isRequestBodyOrParamsExpr = (expr: ts.Expression): 'body' | 'params' | 'query' | null => {
    const unwrapped = skipWrappers(expr);
    if (!ts.isPropertyAccessExpression(unwrapped)) return null;
    const prop = unwrapped.name.text;
    if (prop === 'body') return 'body';
    if (prop === 'params') return 'params';
    if (prop === 'query' || prop === 'querystring') return 'query';
    return null;
  };

  const inspectTypeAnnotationForRouteInput = (
    typeNode: ts.TypeNode,
    source: RouteInputField['source'],
    tracker: ScopeExecutionTracker,
  ) => {
    if (ts.isTypeLiteralNode(typeNode)) {
      const fields = parseTypeMembersFields(typeNode.members, sourceFile, source);
      tracker.inputSchemaFields = mergeInputFields(tracker.inputSchemaFields, fields);
      return;
    }
    if (ts.isTypeReferenceNode(typeNode)) {
      const rawName = typeNode.typeName.getText(sourceFile);
      if (rawName === 'Partial' && typeNode.typeArguments?.[0]) {
        const inner = typeNode.typeArguments[0];
        if (ts.isTypeLiteralNode(inner)) {
          const fields = parseTypeMembersFields(inner.members, sourceFile, source, true);
          tracker.inputSchemaFields = mergeInputFields(tracker.inputSchemaFields, fields);
          return;
        }
        const entity = extractEntityTypeName(inner, sourceFile);
        if (entity && source === 'body') {
          tracker.inputSchemaName = entity;
        }
        return;
      }
      const entity = extractEntityTypeName(typeNode, sourceFile);
      if (entity && entity !== 'Record') {
        if (source === 'body') {
          tracker.inputSchemaName = entity;
        } else {
          const local = sameFileSchemas.get(entity);
          if (local) {
            tracker.inputSchemaFields = mergeInputFields(
              tracker.inputSchemaFields,
              local.fields.map((f) => ({ ...f, source })),
            );
          }
        }
      }
    }
  };

  const moduleScopeTracker = createScopeTracker(fileNodeId, false);

  const visit = (
    node: ts.Node,
    callerId: string,
    tracker: ScopeExecutionTracker,
    inTxScope: boolean,
    enclosingClassName?: string,
  ): void => {
    if (ts.isImportDeclaration(node)) {
      recordImportDeclaration(node);
      return;
    }

    if (ts.isExportDeclaration(node)) {
      recordExportDeclaration(node);
      return;
    }

    if (ts.isClassDeclaration(node) && node.name) {
      const line = getLineNumber(sourceFile, node);
      const className = node.name.text;
      const classId = `class:${relativePath}:${className}`;
      addNode({
        id: classId,
        label: className,
        kind: 'class',
        sourceFile: relativePath,
        line,
        metadata: { signatureSummary: `class ${className}` },
      });
      edges.push({ source: fileNodeId, target: classId, relation: 'contains', confidence: 'EXTRACTED' });

      // NestJS @Controller + class-level @UseGuards
      let nestControllerPrefix: string | null = null;
      const nestClassGuards: string[] = [];
      for (const dec of getDecoratorsList(node)) {
        const decExpr = dec.expression;
        const decName = ts.isCallExpression(decExpr)
          ? decExpr.expression.getText(sourceFile)
          : decExpr.getText(sourceFile);
        const shortDec = lastDotSegment(decName);
        if (shortDec === 'Controller') {
          nestControllerPrefix = '/';
          if (ts.isCallExpression(decExpr) && decExpr.arguments[0]) {
            const arg0 = decExpr.arguments[0];
            if (ts.isStringLiteralLike(arg0)) {
              nestControllerPrefix = arg0.text || '/';
            } else if (ts.isObjectLiteralExpression(arg0)) {
              for (const p of arg0.properties) {
                if (ts.isPropertyAssignment(p) && propertyNameText(p.name, sourceFile) === 'path' && ts.isStringLiteralLike(p.initializer)) {
                  nestControllerPrefix = p.initializer.text || '/';
                }
              }
            }
          }
        } else if (shortDec === 'UseGuards' && ts.isCallExpression(decExpr)) {
          for (const gArg of decExpr.arguments) {
            const gName = extractMiddlewareName(gArg, sourceFile);
            if (gName) nestClassGuards.push(gName);
          }
        }
      }

      // Extract DI constructor parameters, assignments, and typed class properties
      for (const member of node.members) {
        if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
          const propName = member.name.text;
          const entityType =
            extractEntityTypeName(member.type, sourceFile) ??
            (member.initializer && ts.isNewExpression(skipWrappers(member.initializer))
              ? skipWrappers(member.initializer).getText(sourceFile).replace(/^new\s+/, '').replace(/\(.*$/, '').trim()
              : null);
          if (entityType && !['Map', 'Set', 'Array', 'Object', 'string', 'number', 'boolean'].includes(entityType)) {
            propertyTypes.push({ ownerId: classId, propertyName: propName, typeName: entityType });
          }
        } else if (ts.isConstructorDeclaration(member)) {
          const ctorParamTypes = new Map<string, string>();
          for (const param of member.parameters) {
            if (!ts.isIdentifier(param.name)) continue;
            const paramName = param.name.text;
            const entityType = extractEntityTypeName(param.type, sourceFile);
            if (!entityType) continue;
            ctorParamTypes.set(paramName, entityType);
            const hasPropModifier = Boolean(
              param.modifiers?.some(
                (m) =>
                  m.kind === ts.SyntaxKind.PrivateKeyword ||
                  m.kind === ts.SyntaxKind.ProtectedKeyword ||
                  m.kind === ts.SyntaxKind.PublicKeyword ||
                  m.kind === ts.SyntaxKind.ReadonlyKeyword,
              ),
            );
            if (hasPropModifier) {
              propertyTypes.push({ ownerId: classId, propertyName: paramName, typeName: entityType });
            }
          }
          if (member.body) {
            for (const stmt of member.body.statements) {
              if (
                ts.isExpressionStatement(stmt) &&
                ts.isBinaryExpression(stmt.expression) &&
                stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                ts.isPropertyAccessExpression(stmt.expression.left) &&
                stmt.expression.left.expression.kind === ts.SyntaxKind.ThisKeyword
              ) {
                const propName = stmt.expression.left.name.text;
                const rhs = skipWrappers(stmt.expression.right);
                if (ts.isIdentifier(rhs) && ctorParamTypes.has(rhs.text)) {
                  propertyTypes.push({
                    ownerId: classId,
                    propertyName: propName,
                    typeName: ctorParamTypes.get(rhs.text)!,
                  });
                } else if (ts.isNewExpression(rhs) && ts.isIdentifier(rhs.expression)) {
                  propertyTypes.push({
                    ownerId: classId,
                    propertyName: propName,
                    typeName: rhs.expression.text,
                  });
                }
              }
            }
          }
        }
      }

      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
          const methodLine = getLineNumber(sourceFile, member);
          const methodName = member.name.text;
          const fnId = `fn:${relativePath}:${className}.${methodName}`;
          const decorators = getDecoratorsList(member);
          const hasTxDecorator = decorators.some((d) => {
            const txt = d.expression.getText(sourceFile);
            return /^Transactional\b/.test(txt);
          });

          const fnNode = addNode({
            id: fnId,
            label: `.${methodName}()`,
            kind: 'function',
            sourceFile: relativePath,
            line: methodLine,
            metadata: {
              hasAtomicLockHint: inTxScope || hasTxDecorator,
              signatureSummary: formatFunctionSignature(member, `${className}.${methodName}`, sourceFile, true),
            },
          });
          edges.push({ source: classId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });

          const methodTracker = createScopeTracker(fnId, inTxScope || hasTxDecorator);
          recordFunctionParamTypes(fnId, member.parameters, methodTracker);

          // NestJS route method decorators
          if (nestControllerPrefix !== null) {
            const methodGuards = [...nestClassGuards];
            const nestHttpRoutes: Array<{ httpMethod: string; subPath: string }> = [];

            for (const dec of decorators) {
              const decExpr = dec.expression;
              const decName = ts.isCallExpression(decExpr)
                ? decExpr.expression.getText(sourceFile)
                : decExpr.getText(sourceFile);
              const shortDec = lastDotSegment(decName);
              const mappedHttp = NEST_HTTP_DECORATORS.get(shortDec);
              if (mappedHttp) {
                let subPath = '';
                if (ts.isCallExpression(decExpr) && decExpr.arguments[0] && ts.isStringLiteralLike(decExpr.arguments[0])) {
                  subPath = decExpr.arguments[0].text;
                }
                nestHttpRoutes.push({ httpMethod: mappedHttp, subPath });
              } else if (shortDec === 'UseGuards' && ts.isCallExpression(decExpr)) {
                for (const gArg of decExpr.arguments) {
                  const gName = extractMiddlewareName(gArg, sourceFile);
                  if (gName) methodGuards.push(gName);
                }
              }
            }

            if (nestHttpRoutes.length > 0) {
              // Extract NestJS parameter decorators (@Body, @Query, @Param, @Headers)
              for (const param of member.parameters) {
                const paramName = ts.isIdentifier(param.name) ? param.name.text : undefined;
                for (const pDec of getDecoratorsList(param)) {
                  const pExpr = pDec.expression;
                  const pDecName = ts.isCallExpression(pExpr)
                    ? pExpr.expression.getText(sourceFile)
                    : pExpr.getText(sourceFile);
                  const shortPDec = lastDotSegment(pDecName);
                  const argLit =
                    ts.isCallExpression(pExpr) && pExpr.arguments[0] && ts.isStringLiteralLike(pExpr.arguments[0])
                      ? pExpr.arguments[0].text
                      : undefined;

                  if (shortPDec === 'Headers') {
                    if (argLit) {
                      methodTracker.acceptedHeaders.add(argLit.trim().toLowerCase());
                    }
                  } else if (shortPDec === 'Body') {
                    if (argLit) {
                      methodTracker.inputSchemaFields = mergeInputFields(methodTracker.inputSchemaFields, [
                        {
                          name: argLit,
                          type: renderTypeNodePrimitive(param.type, sourceFile),
                          required: !param.questionToken,
                          source: 'body',
                          validator: 'class_dto',
                        },
                      ]);
                    } else if (param.type) {
                      inspectTypeAnnotationForRouteInput(param.type, 'body', methodTracker);
                    }
                  } else if (shortPDec === 'Param') {
                    if (argLit || paramName) {
                      const fieldName = argLit ?? paramName!;
                      if (argLit || !param.type || !ts.isTypeReferenceNode(param.type)) {
                        methodTracker.inputSchemaFields = mergeInputFields(methodTracker.inputSchemaFields, [
                          {
                            name: fieldName,
                            type: renderTypeNodePrimitive(param.type, sourceFile),
                            required: true,
                            source: 'params',
                            validator: 'class_dto',
                          },
                        ]);
                      } else {
                        inspectTypeAnnotationForRouteInput(param.type, 'params', methodTracker);
                      }
                    }
                  } else if (shortPDec === 'Query') {
                    if (argLit) {
                      methodTracker.inputSchemaFields = mergeInputFields(methodTracker.inputSchemaFields, [
                        {
                          name: argLit,
                          type: renderTypeNodePrimitive(param.type, sourceFile),
                          required: !param.questionToken && !param.initializer,
                          source: 'query',
                          validator: 'class_dto',
                        },
                      ]);
                    } else if (param.type) {
                      inspectTypeAnnotationForRouteInput(param.type, 'query', methodTracker);
                    }
                  }
                }
              }

              member.body?.forEachChild((child) =>
                visit(child, fnId, methodTracker, inTxScope || hasTxDecorator, className),
              );
              finalizeScopeMetadata(fnNode, methodTracker, sameFileSchemas);

              for (const routeSpec of nestHttpRoutes) {
                const fullRoutePath = joinRoutePaths(nestControllerPrefix, routeSpec.subPath);
                const entryId = `entry:${relativePath}:${methodLine}:${routeSpec.httpMethod}:${fullRoutePath}`;
                const routeFields = mergeInputFields(
                  extractRoutePathParams(fullRoutePath),
                  fnNode.metadata?.inputSchemaFields ?? [],
                );
                addNode({
                  id: entryId,
                  label: `${routeSpec.httpMethod} ${fullRoutePath}`,
                  kind: 'entry_http',
                  sourceFile: relativePath,
                  line: methodLine,
                  metadata: {
                    httpMethod: routeSpec.httpMethod,
                    routePath: fullRoutePath,
                    routerVar: className,
                    ...(fnNode.metadata?.inputSchemaName ? { inputSchemaName: fnNode.metadata.inputSchemaName } : {}),
                    ...(routeFields.length > 0 ? { inputSchemaFields: routeFields } : {}),
                    ...(fnNode.metadata?.acceptedHeaders ? { acceptedHeaders: fnNode.metadata.acceptedHeaders } : {}),
                  },
                });
                edges.push({ source: classId, target: entryId, relation: 'contains', confidence: 'EXTRACTED' });
                edges.push({
                  source: entryId,
                  target: fnId,
                  relation: 'calls',
                  confidence: 'EXTRACTED',
                  location: `${relativePath}:${methodLine}`,
                });
                for (const gName of Array.from(new Set(methodGuards))) {
                  const mwId = ensureMiddlewareNode(gName, methodLine);
                  edges.push({
                    source: entryId,
                    target: mwId,
                    relation: 'guarded_by',
                    confidence: 'EXTRACTED',
                    location: `${relativePath}:${methodLine}`,
                  });
                }
              }
              continue;
            }
          }

          member.body?.forEachChild((child) =>
            visit(child, fnId, methodTracker, inTxScope || hasTxDecorator, className),
          );
          finalizeScopeMetadata(fnNode, methodTracker, sameFileSchemas);
        } else {
          visit(member, classId, tracker, inTxScope, className);
        }
      }
      return;
    }

    if (ts.isFunctionDeclaration(node) && node.name) {
      const line = getLineNumber(sourceFile, node);
      const fnName = node.name.text;
      const fnId = `fn:${relativePath}:${fnName}`;
      const fnNode = addNode({
        id: fnId,
        label: `${fnName}()`,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: {
          hasAtomicLockHint: inTxScope,
          signatureSummary: formatFunctionSignature(node, fnName, sourceFile, false),
        },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });

      const fnTracker = createScopeTracker(fnId, inTxScope);
      recordFunctionParamTypes(fnId, node.parameters, fnTracker);
      node.body?.forEachChild((child) => visit(child, fnId, fnTracker, inTxScope, enclosingClassName));
      finalizeScopeMetadata(fnNode, fnTracker, sameFileSchemas);

      // Next.js App Router exported route handler (GET, POST, PUT, PATCH, DELETE)
      if (isNextRouteFile && callerId === fileNodeId && hasExportModifier(node) && NEXT_ROUTE_HTTP_METHODS.has(fnName)) {
        const routePath = inferNextAppRouterPath(relativePath);
        const entryId = `entry:${relativePath}:${line}:${fnName}:${routePath}`;
        const routeFields = mergeInputFields(
          extractRoutePathParams(routePath),
          fnNode.metadata?.inputSchemaFields ?? [],
        );
        addNode({
          id: entryId,
          label: `${fnName} ${routePath}`,
          kind: 'entry_http',
          sourceFile: relativePath,
          line,
          metadata: {
            httpMethod: fnName,
            routePath,
            ...(fnNode.metadata?.inputSchemaName ? { inputSchemaName: fnNode.metadata.inputSchemaName } : {}),
            ...(routeFields.length > 0 ? { inputSchemaFields: routeFields } : {}),
            ...(fnNode.metadata?.acceptedHeaders ? { acceptedHeaders: fnNode.metadata.acceptedHeaders } : {}),
          },
        });
        edges.push({ source: fileNodeId, target: entryId, relation: 'contains', confidence: 'EXTRACTED' });
        edges.push({
          source: entryId,
          target: fnId,
          relation: 'calls',
          confidence: 'EXTRACTED',
          location: `${relativePath}:${line}`,
        });
      }
      return;
    }

    // Standalone method outside ClassDeclaration (e.g. inside an object literal store)
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
      const line = getLineNumber(sourceFile, node);
      const methodName = node.name.text;
      const label = enclosingClassName ? `.${methodName}()` : `${methodName}()`;
      const fnId = enclosingClassName
        ? `fn:${relativePath}:${enclosingClassName}.${methodName}`
        : `fn:${relativePath}:${methodName}`;
      const fnNode = addNode({
        id: fnId,
        label,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: {
          hasAtomicLockHint: inTxScope,
          signatureSummary: formatFunctionSignature(node, methodName, sourceFile, true),
        },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });

      const fnTracker = createScopeTracker(fnId, inTxScope);
      recordFunctionParamTypes(fnId, node.parameters, fnTracker);
      node.body?.forEachChild((child) => visit(child, fnId, fnTracker, inTxScope, enclosingClassName));
      finalizeScopeMetadata(fnNode, fnTracker, sameFileSchemas);
      return;
    }

    // Variable assigned an arrow/function expression (e.g. export const handler = ...)
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      const line = getLineNumber(sourceFile, node);
      const fnName = node.name.text;
      const fnId = `fn:${relativePath}:${fnName}`;
      const fnNode = addNode({
        id: fnId,
        label: `${fnName}()`,
        kind: 'function',
        sourceFile: relativePath,
        line,
        metadata: {
          hasAtomicLockHint: inTxScope,
          signatureSummary: formatFunctionSignature(node.initializer, fnName, sourceFile, false),
        },
      });
      edges.push({ source: callerId, target: fnId, relation: 'contains', confidence: 'EXTRACTED' });

      const fnTracker = createScopeTracker(fnId, inTxScope);
      recordFunctionParamTypes(fnId, node.initializer.parameters, fnTracker);
      if (ts.isBlock(node.initializer.body)) {
        node.initializer.body.forEachChild((child) =>
          visit(child, fnId, fnTracker, inTxScope, enclosingClassName),
        );
      } else {
        visit(node.initializer.body, fnId, fnTracker, inTxScope, enclosingClassName);
      }
      finalizeScopeMetadata(fnNode, fnTracker, sameFileSchemas);

      const parentVarStmt = node.parent?.parent;
      if (
        isNextRouteFile &&
        callerId === fileNodeId &&
        parentVarStmt &&
        ts.isVariableStatement(parentVarStmt) &&
        hasExportModifier(parentVarStmt) &&
        NEXT_ROUTE_HTTP_METHODS.has(fnName)
      ) {
        const routePath = inferNextAppRouterPath(relativePath);
        const entryId = `entry:${relativePath}:${line}:${fnName}:${routePath}`;
        const routeFields = mergeInputFields(
          extractRoutePathParams(routePath),
          fnNode.metadata?.inputSchemaFields ?? [],
        );
        addNode({
          id: entryId,
          label: `${fnName} ${routePath}`,
          kind: 'entry_http',
          sourceFile: relativePath,
          line,
          metadata: {
            httpMethod: fnName,
            routePath,
            ...(fnNode.metadata?.inputSchemaName ? { inputSchemaName: fnNode.metadata.inputSchemaName } : {}),
            ...(routeFields.length > 0 ? { inputSchemaFields: routeFields } : {}),
            ...(fnNode.metadata?.acceptedHeaders ? { acceptedHeaders: fnNode.metadata.acceptedHeaders } : {}),
          },
        });
        edges.push({ source: fileNodeId, target: entryId, relation: 'contains', confidence: 'EXTRACTED' });
        edges.push({
          source: entryId,
          target: fnId,
          relation: 'calls',
          confidence: 'EXTRACTED',
          location: `${relativePath}:${line}`,
        });
      }
      return;
    }

    // Track local variable declarations: state read aliases, DI instances, typed req.body, and destructured headers
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name)) {
        const localName = node.name.text;
        if (callerId !== fileNodeId) {
          tracker.localShadowedVars.add(localName);
        }

        const rawInit = node.initializer;
        const unwrappedInit = skipWrappers(rawInit);

        // `const body: OrderDto = req.body`
        if (node.type) {
          const reqPart = isRequestBodyOrParamsExpr(unwrappedInit);
          if (reqPart) {
            inspectTypeAnnotationForRouteInput(node.type, reqPart, tracker);
          }
        }

        // `const svc = new OrderService(...)`
        if (ts.isNewExpression(unwrappedInit) && ts.isIdentifier(unwrappedInit.expression)) {
          const constructed = unwrappedInit.expression.text;
          if (!['Map', 'Set', 'Array', 'Object', 'Date', 'RegExp', 'Error', 'URL', 'Promise'].includes(constructed)) {
            propertyTypes.push({ ownerId: callerId, propertyName: localName, typeName: constructed });
          }
        }

        // Local state alias: `const rec = stateMap.get(id)` or `const rec = await repo.findUnique(...)` or `const rec = stateObj[id]`
        const maybeAwaited = ts.isAwaitExpression(unwrappedInit)
          ? skipWrappers(unwrappedInit.expression)
          : unwrappedInit;
        if (ts.isCallExpression(maybeAwaited)) {
          const storeTarget = resolveStoreCallTarget(
            maybeAwaited,
            sourceFile,
            moduleStateStores,
            thisStateFields,
            tracker.localStateAliases,
          );
          if (
            storeTarget &&
            classifyStoreMethod(storeTarget.methodName, storeTarget.fromBuilderChain) === 'read'
          ) {
            tracker.localStateAliases.set(localName, storeTarget.storeName);
          }
        } else if (ts.isElementAccessExpression(maybeAwaited)) {
          const base = skipWrappers(maybeAwaited.expression);
          if (ts.isIdentifier(base) && moduleStateStores.has(base.text)) {
            const line = getLineNumber(sourceFile, node);
            tracker.localStateAliases.set(localName, base.text);
            recordStateRead(callerId, base.text, line, tracker, inTxScope);
          } else if (
            ts.isPropertyAccessExpression(base) &&
            base.expression.kind === ts.SyntaxKind.ThisKeyword &&
            thisStateFields.has(base.name.text)
          ) {
            const line = getLineNumber(sourceFile, node);
            tracker.localStateAliases.set(localName, base.name.text);
            recordStateRead(callerId, base.name.text, line, tracker, inTxScope);
          }
        }
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const el of node.name.elements) {
          if (ts.isIdentifier(el.name)) {
            tracker.localShadowedVars.add(el.name.text);
          }
        }
        // `const { 'x-user-id': uid, authorization } = req.headers`
        if (isRequestHeadersExpr(node.initializer)) {
          for (const el of node.name.elements) {
            const rawHeader = el.propertyName
              ? propertyNameText(el.propertyName, sourceFile)
              : ts.isIdentifier(el.name)
                ? el.name.text
                : null;
            if (rawHeader) {
              tracker.acceptedHeaders.add(rawHeader.trim().toLowerCase());
            }
          }
        }
      }
    }

    // Detect `req.body as SomeType` / `req.params as { id: string }` anywhere in handler
    if (ts.isAsExpression(node)) {
      const reqPart = isRequestBodyOrParamsExpr(node.expression);
      if (reqPart) {
        inspectTypeAnnotationForRouteInput(node.type, reqPart, tracker);
      }
    }

    // Detect inbound header access: `req.headers['x-user-id']` or `req.headers.authorization`
    if (ts.isElementAccessExpression(node) && isRequestHeadersExpr(node.expression)) {
      if (ts.isStringLiteralLike(node.argumentExpression)) {
        tracker.acceptedHeaders.add(node.argumentExpression.text.trim().toLowerCase());
      }
    } else if (ts.isPropertyAccessExpression(node) && isRequestHeadersExpr(node.expression)) {
      const prop = node.name.text;
      if (prop !== 'get' && prop !== 'has' && prop !== 'entries' && prop !== 'keys') {
        tracker.acceptedHeaders.add(prop.toLowerCase());
      }
    }

    // Detect module-scope `let` reads when referenced inside a function body
    if (
      ts.isIdentifier(node) &&
      callerId !== fileNodeId &&
      moduleMutableVars.has(node.text) &&
      !tracker.localShadowedVars.has(node.text)
    ) {
      const parent = node.parent;
      const isWriteLhs =
        parent &&
        ts.isBinaryExpression(parent) &&
        parent.left === node &&
        parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
      const isDeclName = parent && ts.isVariableDeclaration(parent) && parent.name === node;
      if (!isWriteLhs && !isDeclName) {
        const line = getLineNumber(sourceFile, node);
        recordStateRead(callerId, node.text, line, tracker, inTxScope);
      }
    }

    // Track state mutations via assignment (`=`, `+=`, `-=`), `++/--`, or `delete`
    const checkMutationTarget = (targetExpr: ts.Expression, line: number) => {
      const left = skipWrappers(targetExpr);

      // Reassigning a module-scope `let` binding (`config = { ... }`)
      if (
        ts.isIdentifier(left) &&
        moduleMutableVars.has(left.text) &&
        !tracker.localShadowedVars.has(left.text)
      ) {
        recordStateWrite(callerId, left.text, line, left.text, 'INFERRED', tracker, inTxScope);
        return;
      }

      // Assigning `this.<stateField> = ...` or `this.<stateField>[k] = ...` or `<collectionOrAlias>.<prop> = ...`
      if (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) {
        const chain: string[] = [];
        let cur: ts.Expression = left;
        while (ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur)) {
          if (ts.isPropertyAccessExpression(cur)) {
            chain.unshift(cur.name.text);
          }
          cur = skipWrappers(cur.expression);
        }

        if (cur.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(cur) && cur.text === 'self')) {
          const firstField = chain[0];
          if (firstField && (thisStateFields.has(firstField) || isTechnicalStoreIdent(firstField))) {
            recordStateWrite(callerId, firstField, line, `this.${firstField}`, 'INFERRED', tracker, inTxScope);
          }
          return;
        }

        if (ts.isIdentifier(cur)) {
          const rootIdent = cur.text;
          const aliasedStore = tracker.localStateAliases.get(rootIdent);
          if (aliasedStore) {
            recordStateWrite(callerId, aliasedStore, line, `${aliasedStore}.${chain.join('.') || 'item'}`, 'INFERRED', tracker, inTxScope);
            return;
          }
          if (!tracker.localShadowedVars.has(rootIdent) && (moduleStateStores.has(rootIdent) || isTechnicalStoreIdent(rootIdent))) {
            recordStateWrite(callerId, rootIdent, line, rootIdent, 'INFERRED', tracker, inTxScope);
          }
        }
      }
    };

    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      // Visit RHS before recording LHS write so `x = await read()` orders read -> await -> write accurately!
      visit(node.right, callerId, tracker, inTxScope, enclosingClassName);
      visit(node.left, callerId, tracker, inTxScope, enclosingClassName);
      checkMutationTarget(node.left, getLineNumber(sourceFile, node));
      return;
    }

    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      visit(node.operand, callerId, tracker, inTxScope, enclosingClassName);
      checkMutationTarget(node.operand, getLineNumber(sourceFile, node));
      return;
    }

    if (ts.isDeleteExpression(node)) {
      visit(node.expression, callerId, tracker, inTxScope, enclosingClassName);
      checkMutationTarget(node.expression, getLineNumber(sourceFile, node));
      return;
    }

    // Post-order AwaitExpression tracking for non-transactional race windows
    if (ts.isAwaitExpression(node)) {
      visit(node.expression, callerId, tracker, inTxScope, enclosingClassName);
      if (!inTxScope && !tracker.activeSequentialTx && tracker.sawNonTxRead) {
        tracker.sawAwaitAfterNonTxRead = true;
      }
      return;
    }

    // Tagged SQL templates e.g. `prisma.$queryRaw`SELECT ...`` or `prisma.$executeRaw`UPDATE ...``
    if (ts.isTaggedTemplateExpression(node)) {
      const line = getLineNumber(sourceFile, node);
      const tagText = expressionLabel(node.tag, sourceFile);
      const methodPart = ts.isPropertyAccessExpression(node.tag) ? node.tag.name.text : tagText;
      if (SQL_EXEC_METHODS.has(methodPart.toLowerCase()) || methodPart.toLowerCase() === 'sql') {
        emitSinkNode('SINK_DB_QUERY', tagText, callerId, line);
        const sqlStr = extractStringOrEnvExpr(node.template);
        if (sqlStr) {
          const sqlSummary = inspectSqlText(sqlStr);
          if (sqlSummary?.marksTxScope) {
            tracker.activeSequentialTx = true;
            tracker.ioEffects.add('TX_SCOPE');
          }
          if (sqlSummary?.isWrite) {
            const tbl = sqlSummary.tableName ?? 'sql_table';
            recordStateWrite(callerId, tbl, line, tagText, 'EXTRACTED', tracker, inTxScope);
          } else if (sqlSummary?.isRead) {
            tracker.ioEffects.add('DB_READ');
            if (!inTxScope && !tracker.activeSequentialTx) tracker.sawNonTxRead = true;
            if (sqlSummary.tableName) {
              recordStateRead(callerId, sqlSummary.tableName, line, tracker, inTxScope);
            }
          }
        }
      }
      node.forEachChild((child) => visit(child, callerId, tracker, inTxScope, enclosingClassName));
      return;
    }

    if (ts.isCallExpression(node)) {
      const line = getLineNumber(sourceFile, node);
      const args = node.arguments;

      recordExternalRef(node.expression, callerId, line);
      for (const arg of args) {
        if (ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg) || ts.isElementAccessExpression(arg)) {
          recordExternalRef(arg, callerId, line);
        }
      }

      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        args[0] &&
        ts.isStringLiteralLike(args[0])
      ) {
        imports.push({ fromFile: relativePath, specifier: args[0].text, importedNames: [] });
      }

      // Inbound header getter calls: `req.headers.get('x-user-id')` / `req.header('x-user-id')` / `req.get('x-user-id')`
      if (ts.isPropertyAccessExpression(node.expression) && args[0] && ts.isStringLiteralLike(args[0])) {
        const m = node.expression.name.text;
        const recvText = node.expression.expression.getText(sourceFile);
        if (
          (m === 'get' && isRequestHeadersExpr(node.expression.expression)) ||
          ((m === 'header' || m === 'get') && /(?:^|\.)(?:req|request)$/.test(recvText))
        ) {
          tracker.acceptedHeaders.add(args[0].text.trim().toLowerCase());
        }
      }

      // Zod / Joi `.parse(req.body)` / `.safeParse(req.body)` / `.validate(req.body)`
      if (ts.isPropertyAccessExpression(node.expression) && args[0]) {
        const m = node.expression.name.text;
        if (
          (m === 'parse' || m === 'safeParse' || m === 'parseAsync' || m === 'safeParseAsync' || m === 'validate') &&
          isRequestBodyOrParamsExpr(args[0]) === 'body'
        ) {
          const schemaExpr = skipWrappers(node.expression.expression);
          if (ts.isIdentifier(schemaExpr)) {
            tracker.inputSchemaName = schemaExpr.text;
          } else {
            const inlineFields = parseInlineValidatorOrJsonSchema(schemaExpr, sourceFile, 'body');
            if (inlineFields) {
              tracker.inputSchemaFields = mergeInputFields(tracker.inputSchemaFields, inlineFields);
            }
          }
        }
      }

      const emitChannel = (
        protocol: ChannelProtocol,
        rawName: string,
        relation: 'publishes_to' | 'consumes_from',
        identityMeta?: { forwardedHeaders: string[]; forwardedFields: string[] },
      ) => {
        const channelName = resolveEnvPlaceholders(rawName, envMap).trim();
        if (!channelName) return;
        const channelId = `channel:${protocol}:${channelName}`;
        const existingChannel = nodeById.get(channelId);
        if (!existingChannel) {
          addNode({
            id: channelId,
            label: `${protocol.toUpperCase()} ${channelName}`,
            kind: 'channel',
            sourceFile: relativePath,
            line,
            metadata: {
              channelProtocol: protocol,
              channelName,
              ...(identityMeta && identityMeta.forwardedHeaders.length > 0
                ? { forwardedHeaders: identityMeta.forwardedHeaders }
                : {}),
              ...(identityMeta && identityMeta.forwardedFields.length > 0
                ? { forwardedFields: identityMeta.forwardedFields }
                : {}),
            },
          });
        } else if (identityMeta) {
          const mergedH = new Set([
            ...(existingChannel.metadata?.forwardedHeaders ?? []),
            ...identityMeta.forwardedHeaders,
          ]);
          const mergedF = new Set([
            ...(existingChannel.metadata?.forwardedFields ?? []),
            ...identityMeta.forwardedFields,
          ]);
          existingChannel.metadata = {
            ...existingChannel.metadata,
            ...(mergedH.size > 0 ? { forwardedHeaders: Array.from(mergedH) } : {}),
            ...(mergedF.size > 0 ? { forwardedFields: Array.from(mergedF) } : {}),
          };
        }
        edges.push({
          source: relation === 'publishes_to' ? callerId : channelId,
          target: relation === 'publishes_to' ? channelId : callerId,
          relation,
          confidence: 'EXTRACTED',
          location: `${relativePath}:${line}`,
        });
      };

      // Outbound HTTP: `fetch(url, opts)` or `got(url, opts)`
      if (
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 'fetch' || node.expression.text === 'got')
      ) {
        tracker.ioEffects.add('HTTP_CLIENT');
        const url = extractStringOrEnvExpr(args[0]);
        if (url) {
          const identityMeta = extractOutboundIdentityMetadata(args.slice(1), sourceFile);
          emitChannel('http', url, 'publishes_to', identityMeta);
        }
      }

      if (ts.isPropertyAccessExpression(node.expression)) {
        const routerVar = node.expression.expression.getText(sourceFile);
        const methodName = node.expression.name.text;
        const lowerMethod = methodName.toLowerCase();

        // Outbound HTTP: `axios.get/post(...)`, `got.post(...)`, or custom `apiClient.post(...)` from `axios.create`
        const clientBaseUrl = httpClientBaseUrls.get(routerVar);
        if (
          (routerVar === 'axios' || routerVar === 'got' || clientBaseUrl !== undefined) &&
          ['get', 'post', 'put', 'patch', 'delete', 'request'].includes(lowerMethod)
        ) {
          tracker.ioEffects.add('HTTP_CLIENT');
          const rawUrl = extractStringOrEnvExpr(args[0]);
          if (rawUrl) {
            const joinedUrl =
              clientBaseUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')
                ? `${clientBaseUrl.replace(/\/+$/, '')}/${rawUrl.replace(/^\/+/, '')}`
                : rawUrl;
            const identityMeta = extractOutboundIdentityMetadata(args.slice(1), sourceFile);
            emitChannel('http', joinedUrl, 'publishes_to', identityMeta);
            if (clientBaseUrl !== undefined) {
              emitSinkNode('SINK_HTTP_OUTBOUND', `${routerVar}.${methodName}`, callerId, line);
            }
          }
        }

        // Cross-service Kafka: `producer.send({ topic })` / `consumer.subscribe({ topic })`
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
            const isPub = methodName === 'send';
            tracker.ioEffects.add(isPub ? 'QUEUE_PUB' : 'QUEUE_SUB');
            const identityMeta = isPub
              ? extractOutboundIdentityMetadata(args, sourceFile)
              : undefined;
            emitChannel('kafka', topicVal, isPub ? 'publishes_to' : 'consumes_from', identityMeta);
          }
        }

        // Cross-service MQ: `publish(exchange, routingKey)`, `sendToQueue(queue)`, `consume(queue)`
        if (methodName === 'publish' && args.length >= 2) {
          const exchange = extractStringOrEnvExpr(args[0]) ?? '';
          const routingKey = extractStringOrEnvExpr(args[1]);
          if (routingKey) {
            tracker.ioEffects.add('QUEUE_PUB');
            const identityMeta = extractOutboundIdentityMetadata(args.slice(2), sourceFile);
            emitChannel('mq', exchange ? `${exchange}:${routingKey}` : routingKey, 'publishes_to', identityMeta);
          }
        } else if (methodName === 'sendToQueue' || methodName === 'consume') {
          const queue = extractStringOrEnvExpr(args[0]);
          if (queue) {
            const isPub = methodName === 'sendToQueue';
            tracker.ioEffects.add(isPub ? 'QUEUE_PUB' : 'QUEUE_SUB');
            const identityMeta = isPub
              ? extractOutboundIdentityMetadata(args.slice(1), sourceFile)
              : undefined;
            emitChannel('mq', queue, isPub ? 'publishes_to' : 'consumes_from', identityMeta);
          }
        }

        // 1. HTTP route registrations: `app.get('/path', ...middlewares, handler)`
        if (
          HTTP_METHODS.has(lowerMethod) &&
          routerVar !== 'axios' &&
          routerVar !== 'got' &&
          clientBaseUrl === undefined &&
          args.length >= 2 &&
          args[0] &&
          ts.isStringLiteralLike(args[0])
        ) {
          const routePath = args[0].text;
          const httpMethod = lowerMethod.toUpperCase();
          const entryId = `entry:${relativePath}:${line}:${httpMethod}:${routePath}`;
          const entryTracker = createScopeTracker(entryId, inTxScope);
          entryTracker.inputSchemaFields = extractRoutePathParams(routePath);

          const entryNode = addNode({
            id: entryId,
            label: `${httpMethod} ${routePath}`,
            kind: 'entry_http',
            sourceFile: relativePath,
            line,
            metadata: { httpMethod, routePath, routerVar },
          });
          edges.push({ source: callerId, target: entryId, relation: 'contains', confidence: 'EXTRACTED' });

          // Middleware / Fastify options args (1 .. n-2)
          for (let i = 1; i < args.length - 1; i += 1) {
            const mwArg = args[i];
            if (!mwArg) continue;

            if (ts.isObjectLiteralExpression(mwArg)) {
              const guardNames = extractFastifyOptionGuards(mwArg, sourceFile);
              for (const guardName of guardNames) {
                const mwId = ensureMiddlewareNode(guardName, line);
                edges.push({
                  source: entryId,
                  target: mwId,
                  relation: 'guarded_by',
                  confidence: 'EXTRACTED',
                  location: `${relativePath}:${line}`,
                });
              }

              // Fastify `{ schema: { body, params, querystring, headers } }`
              for (const prop of mwArg.properties) {
                if (!ts.isPropertyAssignment(prop) || propertyNameText(prop.name, sourceFile) !== 'schema') continue;
                if (!ts.isObjectLiteralExpression(prop.initializer)) continue;
                for (const sProp of prop.initializer.properties) {
                  if (!ts.isPropertyAssignment(sProp)) continue;
                  const sKey = propertyNameText(sProp.name, sourceFile);
                  const sVal = skipWrappers(sProp.initializer);
                  if (sKey === 'body') {
                    if (ts.isIdentifier(sVal)) {
                      entryTracker.inputSchemaName = sVal.text;
                    } else {
                      const inline = parseInlineValidatorOrJsonSchema(sVal, sourceFile, 'body');
                      if (inline) {
                        entryTracker.inputSchemaFields = mergeInputFields(entryTracker.inputSchemaFields, inline);
                      }
                    }
                  } else if (sKey === 'params' || sKey === 'querystring' || sKey === 'query') {
                    const srcKind = sKey === 'params' ? 'params' : 'query';
                    const inline = parseInlineValidatorOrJsonSchema(sVal, sourceFile, srcKind);
                    if (inline) {
                      entryTracker.inputSchemaFields = mergeInputFields(entryTracker.inputSchemaFields, inline);
                    }
                  }
                }
              }
            } else {
              const guardName = extractMiddlewareName(mwArg, sourceFile);
              if (guardName) {
                const mwId = ensureMiddlewareNode(guardName, line);
                edges.push({
                  source: entryId,
                  target: mwId,
                  relation: 'guarded_by',
                  confidence: 'EXTRACTED',
                  location: `${relativePath}:${line}`,
                });
              }

              // Express validation middleware e.g. `validate(CreateOrderSchema)` / `zValidator('json', CreateOrderSchema)`
              if (ts.isCallExpression(mwArg)) {
                const mwCallee = mwArg.expression.getText(sourceFile);
                if (/(?:validate|validator)/i.test(mwCallee)) {
                  for (const vArg of mwArg.arguments) {
                    const unwrappedVArg = skipWrappers(vArg);
                    if (ts.isIdentifier(unwrappedVArg)) {
                      entryTracker.inputSchemaName = unwrappedVArg.text;
                    } else {
                      const inline = parseInlineValidatorOrJsonSchema(unwrappedVArg, sourceFile, 'body');
                      if (inline) {
                        entryTracker.inputSchemaFields = mergeInputFields(entryTracker.inputSchemaFields, inline);
                      }
                    }
                  }
                }
              }
            }
          }

          // Final handler arg
          const handlerArg = args[args.length - 1];
          if (handlerArg) {
            if (isFunctionLikeNode(handlerArg)) {
              recordFunctionParamTypes(entryId, handlerArg.parameters, entryTracker);
              if (handlerArg.body) {
                if (ts.isBlock(handlerArg.body)) {
                  handlerArg.body.forEachChild((child) =>
                    visit(child, entryId, entryTracker, inTxScope, enclosingClassName),
                  );
                } else {
                  visit(handlerArg.body, entryId, entryTracker, inTxScope, enclosingClassName);
                }
              }
            } else if (ts.isIdentifier(handlerArg) || ts.isPropertyAccessExpression(handlerArg)) {
              const callee = handlerArg.getText(sourceFile);
              const dotIdx = callee.lastIndexOf('.');
              unresolvedCalls.push({
                callerId: entryId,
                calleeName: dotIdx >= 0 ? callee.slice(dotIdx + 1) : callee,
                qualifier: dotIdx >= 0 ? callee.slice(0, dotIdx) : undefined,
                location: `${relativePath}:${line}`,
              });
            }
          }

          finalizeScopeMetadata(entryNode, entryTracker, sameFileSchemas);
          return;
        }

        // 2. Router mounts & router middleware: `app.use('/admin', requireRole('SUPER_ADMIN'), adminRouter)`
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

        // 2b. Fastify plugin/encapsulation mounts (`app.register(...)`)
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
          if (
            cbArg &&
            isFunctionLikeNode(cbArg) &&
            cbArg.parameters[0] &&
            ts.isIdentifier(cbArg.parameters[0].name) &&
            cbArg.body
          ) {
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
      }

      // 3. Transaction / Lock Scope Wrappers & Sequential Lock Acquisition
      const fullCallee = expressionLabel(node.expression, sourceFile);
      const methodPart = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : fullCallee;
      const lowerMethodPart = methodPart.toLowerCase();

      const isTxWrapperCall = ts.isPropertyAccessExpression(node.expression)
        ? TX_WRAPPER_METHODS.has(lowerMethodPart)
        : TX_WRAPPER_FUNCTIONS.has(lowerMethodPart);

      if (isTxWrapperCall && args.some(isFunctionLikeNode)) {
        tracker.sawTxScopeWrapper = true;
        tracker.ioEffects.add('TX_SCOPE');
        visit(node.expression, callerId, tracker, inTxScope, enclosingClassName);
        for (const arg of args) {
          if (isFunctionLikeNode(arg) && arg.body) {
            recordFunctionParamTypes(callerId, arg.parameters, tracker);
            if (ts.isBlock(arg.body)) {
              arg.body.forEachChild((child) =>
                visit(child, callerId, tracker, true, enclosingClassName),
              );
            } else {
              visit(arg.body, callerId, tracker, true, enclosingClassName);
            }
          } else {
            visit(arg, callerId, tracker, inTxScope, enclosingClassName);
          }
        }
        return;
      }

      if (LOCK_ACQUIRE_METHODS.has(lowerMethodPart)) {
        const recvText = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.expression.getText(sourceFile)
          : fullCallee;
        if (/(?:lock|mutex|semaphore)/i.test(recvText) || lowerMethodPart === 'acquirelock') {
          tracker.activeSequentialTx = true;
          tracker.ioEffects.add('TX_SCOPE');
        }
      }

      // 4. SQL Query Inspection (`.query`, `.execute`, `.raw`, `.run`, `.prepare`, `.$queryRaw`, `.$executeRaw`)
      if (SQL_EXEC_METHODS.has(lowerMethodPart)) {
        const sqlText = extractStringOrEnvExpr(args[0]);
        if (sqlText) {
          const sqlSummary = inspectSqlText(sqlText);
          if (sqlSummary?.marksTxScope) {
            tracker.activeSequentialTx = true;
            tracker.ioEffects.add('TX_SCOPE');
          }
          if (sqlSummary?.isWrite) {
            const fallbackStore = ts.isPropertyAccessExpression(node.expression)
              ? node.expression.expression.getText(sourceFile).replace(/^this\./, '')
              : 'db';
            const storeName = sqlSummary.tableName ?? fallbackStore;
            recordStateWrite(callerId, storeName, line, fullCallee, 'EXTRACTED', tracker, inTxScope);
          } else if (sqlSummary?.isRead) {
            if (sqlSummary.tableName) {
              recordStateRead(callerId, sqlSummary.tableName, line, tracker, inTxScope);
            } else {
              tracker.ioEffects.add('DB_READ');
              if (!inTxScope && !tracker.activeSequentialTx) tracker.sawNonTxRead = true;
            }
          }
        }
      }

      // 5. Universal Technical Store / ORM / Tracked Collection Reads & Writes
      const storeTarget = resolveStoreCallTarget(
        node,
        sourceFile,
        moduleStateStores,
        thisStateFields,
        tracker.localStateAliases,
      );
      if (storeTarget) {
        const opKind = classifyStoreMethod(storeTarget.methodName, storeTarget.fromBuilderChain);
        if (opKind === 'write') {
          recordStateWrite(
            callerId,
            storeTarget.storeName,
            line,
            fullCallee,
            'EXTRACTED',
            tracker,
            inTxScope,
          );
        } else if (opKind === 'read') {
          recordStateRead(callerId, storeTarget.storeName, line, tracker, inTxScope);
        }
      }

      // 6. Technical IO Effects (`FS_IO`, `SUBPROCESS`, `LLM_CALL`, `HTTP_CLIENT`) & Sensitive Sinks
      if (FS_IO_METHODS.has(lowerMethodPart)) {
        tracker.ioEffects.add('FS_IO');
      }
      if (SUBPROCESS_METHODS.has(lowerMethodPart)) {
        const recvBase = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.expression.getText(sourceFile)
          : '';
        const pkgRef = resolveExternalRef(node.expression, packageBindings);
        if (
          !ts.isPropertyAccessExpression(node.expression) ||
          recvBase === 'cp' ||
          recvBase === 'child_process' ||
          recvBase === 'childProcess' ||
          pkgRef?.packageName === 'child_process'
        ) {
          tracker.ioEffects.add('SUBPROCESS');
        }
      }

      const sinkInfo = classifySinkFromCall(fullCallee, methodPart);
      if (sinkInfo) {
        if (sinkInfo.category === 'SINK_HTTP_OUTBOUND') tracker.ioEffects.add('HTTP_CLIENT');
        if (sinkInfo.category === 'SINK_FS_ARCHIVE') tracker.ioEffects.add('FS_IO');
        if (sinkInfo.category === 'SINK_LLM_PROMPT') tracker.ioEffects.add('LLM_CALL');
        emitSinkNode(sinkInfo.category, sinkInfo.label, callerId, line);
      }

      // 7. Always emit call hints for cross-file / intra-file / DI call-graph resolution
      if (ts.isIdentifier(node.expression)) {
        unresolvedCalls.push({
          callerId,
          calleeName: node.expression.text,
          location: `${relativePath}:${line}`,
        });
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

    node.forEachChild((child) => visit(child, callerId, tracker, inTxScope, enclosingClassName));
  };

  sourceFile.forEachChild((child) => visit(child, fileNodeId, moduleScopeTracker, false));

  return {
    relativePath,
    language: 'ts_js',
    nodes,
    edges,
    imports,
    ...(reExports.length > 0 ? { reExports } : {}),
    ...(propertyTypes.length > 0 ? { propertyTypes } : {}),
    ...(schemas.length > 0 ? { schemas } : {}),
    mounts,
    unresolvedCalls,
    writesState,
    readsState,
    externalCalls,
  };
}
