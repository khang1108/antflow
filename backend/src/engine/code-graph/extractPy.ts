import { execFileSync } from 'node:child_process';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import { resolveEnvPlaceholders } from './envResolver';
import type { DetectedRepoFile, FileExtraction } from './types';

const PYTHON_AST_EXTRACTOR = String.raw`
import ast, json, os, re, sys

HTTP_METHODS = {'get', 'post', 'put', 'patch', 'delete'}
LOCK_RE = re.compile(r'\b(lock|mutex|semaphore|with_lock|atomic|begin_immediate|for_update)\b', re.I)
STORE_RE = re.compile(r'(store|ledger|wallet|balance|balances|account|accounts|settlement)', re.I)
STDLIB_MODULES = set(getattr(sys, 'stdlib_module_names', ())) | {'__future__', 'src'}

def dotted_name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = dotted_name(node.value)
        return f"{base}.{node.attr}" if base else node.attr
    if isinstance(node, ast.Call):
        return dotted_name(node.func)
    return ""

def extract_guards_from_expr(expr):
    guards = []
    if isinstance(expr, (ast.List, ast.Tuple, ast.Set)):
        for el in expr.elts:
            guards.extend(extract_guards_from_expr(el))
    elif isinstance(expr, ast.Call):
        fn = dotted_name(expr.func)
        if fn.endswith('Depends') and expr.args:
            g = dotted_name(expr.args[0])
            if g:
                guards.append(g)
        elif fn:
            guards.append(fn)
    elif isinstance(expr, (ast.Name, ast.Attribute)):
        g = dotted_name(expr)
        if g:
            guards.append(g)
    return guards

def store_root_of(dotted):
    parts = dotted.split('.')
    if parts[0] in ('self', 'cls') and len(parts) > 1:
        return parts[1]
    return parts[0]

def classify_sink(full_name):
    low = full_name.lower()
    if any(k in low for k in ('httpx.', 'requests.', 'urllib.request.urlopen', 'aiohttp')):
        return 'SINK_HTTP_OUTBOUND'
    if any(k in low for k in ('zipfile', 'extractall', 'extract', 'tarfile', 'unpack_archive')):
        return 'SINK_FS_ARCHIVE'
    if 'redirectresponse' in low or low == 'redirect' or low.endswith('.redirect'):
        return 'SINK_REDIRECT'
    if '.execute' in low or '.executemany' in low or '.raw(' in low or low.endswith('.raw'):
        return 'SINK_DB_QUERY'
    if 'jwt.decode' in low:
        return 'SINK_AUTH_VERIFY'
    if STORE_RE.search(low) and any(m in low for m in ('.update', '.debit', '.credit', '.refund', '.withdraw', '.save')):
        return 'SINK_LEDGER_WRITE'
    return None

def analyze_file(rel_path):
    with open(rel_path, 'r', encoding='utf-8', errors='replace') as f:
        src = f.read()
    tree = ast.parse(src, filename=rel_path)
    file_id = f"file:{rel_path}"
    nodes = [{"id": file_id, "label": os.path.basename(rel_path), "kind": "file", "sourceFile": rel_path, "line": 1}]
    edges = []
    imports = []
    mounts = []
    unresolved_calls = []
    writes_state = []
    reads_state = []
    external_calls = []
    pkg_bindings = {}
    seen_nodes = {file_id}

    for top in tree.body:
        if isinstance(top, ast.Import):
            for alias in top.names:
                root_pkg = alias.name.split('.')[0]
                if root_pkg in STDLIB_MODULES:
                    continue
                local = alias.asname or root_pkg
                pkg_bindings[local] = (root_pkg, None)
        elif isinstance(top, ast.ImportFrom) and (top.level or 0) == 0 and top.module:
            root_pkg = top.module.split('.')[0]
            if root_pkg in STDLIB_MODULES:
                continue
            for alias in top.names:
                local = alias.asname or alias.name
                pkg_bindings[local] = (root_pkg, alias.name)

    def add_node(node):
        if node["id"] not in seen_nodes:
            seen_nodes.add(node["id"])
            nodes.append(node)

    def ensure_mw(guard_name, line):
        mid = f"mw:{guard_name}"
        add_node({"id": mid, "label": guard_name, "kind": "middleware", "sourceFile": rel_path, "line": line, "metadata": {"guardName": guard_name}})
        return mid

    def ensure_store(store_name, line):
        sid = f"store:{store_name}"
        add_node({"id": sid, "label": store_name, "kind": "state_store", "sourceFile": rel_path, "line": line, "metadata": {"storeName": store_name}})
        return sid

    for stmt in ast.walk(tree):
        if isinstance(stmt, ast.Import):
            for alias in stmt.names:
                imports.append({"fromFile": rel_path, "specifier": alias.name, "importedNames": [{"localName": alias.asname or alias.name, "exportedName": "*"}]})
        elif isinstance(stmt, ast.ImportFrom) and stmt.module:
            prefix = "." * (stmt.level or 0)
            spec = f"{prefix}{stmt.module}" if prefix else stmt.module
            names = [{"localName": a.asname or a.name, "exportedName": a.name} for a in stmt.names]
            imports.append({"fromFile": rel_path, "specifier": spec, "importedNames": names})

    def visit_body(stmts, caller_id, enclosing_lock=False):
        for stmt in stmts:
            if isinstance(stmt, ast.ClassDef):
                cid = f"class:{rel_path}:{stmt.name}"
                add_node({"id": cid, "label": stmt.name, "kind": "class", "sourceFile": rel_path, "line": stmt.lineno})
                edges.append({"source": caller_id, "target": cid, "relation": "contains", "confidence": "EXTRACTED"})
                visit_body(stmt.body, cid, enclosing_lock)
                continue

            if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
                src_seg = ast.get_source_segment(src, stmt) or ""
                has_lock = enclosing_lock or bool(LOCK_RE.search(src_seg))
                fn_id = f"fn:{rel_path}:{stmt.name}"
                add_node({"id": fn_id, "label": f"{stmt.name}()", "kind": "function", "sourceFile": rel_path, "line": stmt.lineno, "metadata": {"hasAtomicLockHint": has_lock}})
                edges.append({"source": caller_id, "target": fn_id, "relation": "contains", "confidence": "EXTRACTED"})

                # Route decorators e.g. @router.post('/import-archive', dependencies=[Depends(require_auth)])
                entry_id = None
                for dec in stmt.decorator_list:
                    if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute):
                        m = dec.func.attr.lower()
                        if m in HTTP_METHODS and dec.args and isinstance(dec.args[0], ast.Constant) and isinstance(dec.args[0].value, str):
                            route_path = dec.args[0].value
                            http_method = m.upper()
                            router_var = dotted_name(dec.func.value)
                            entry_id = f"entry:{rel_path}:{stmt.lineno}:{http_method}:{route_path}"
                            add_node({
                                "id": entry_id,
                                "label": f"{http_method} {route_path}",
                                "kind": "entry_http",
                                "sourceFile": rel_path,
                                "line": stmt.lineno,
                                "metadata": {"httpMethod": http_method, "routePath": route_path, "routerVar": router_var},
                            })
                            edges.append({"source": caller_id, "target": entry_id, "relation": "contains", "confidence": "EXTRACTED"})
                            edges.append({"source": entry_id, "target": fn_id, "relation": "calls", "confidence": "EXTRACTED", "location": f"{rel_path}:{stmt.lineno}"})
                            for kw in dec.keywords:
                                if kw.arg == "dependencies":
                                    for g in extract_guards_from_expr(kw.value):
                                        mid = ensure_mw(g, stmt.lineno)
                                        edges.append({"source": entry_id, "target": mid, "relation": "guarded_by", "confidence": "EXTRACTED", "location": f"{rel_path}:{stmt.lineno}"})

                # Parameter-level Depends(require_auth)
                if entry_id:
                    for default in stmt.args.defaults:
                        for g in extract_guards_from_expr(default):
                            mid = ensure_mw(g, stmt.lineno)
                            edges.append({"source": entry_id, "target": mid, "relation": "guarded_by", "confidence": "EXTRACTED", "location": f"{rel_path}:{stmt.lineno}"})

                visit_body(stmt.body, fn_id, has_lock)
                continue

            for sub in ast.walk(stmt):
                if isinstance(sub, ast.Call):
                    full = dotted_name(sub.func)
                    line = getattr(sub, 'lineno', stmt.lineno)
                    if full.endswith('.include_router') and sub.args:
                        child = dotted_name(sub.args[0])
                        parent = dotted_name(sub.func.value) if isinstance(sub.func, ast.Attribute) else "app"
                        prefix = ""
                        mws = []
                        for kw in sub.keywords:
                            if kw.arg == "prefix" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                                prefix = kw.value.value
                            elif kw.arg == "dependencies":
                                mws.extend(extract_guards_from_expr(kw.value))
                        for mw in mws:
                            ensure_mw(mw, line)
                        mounts.append({
                            "mountFile": rel_path,
                            "mountLine": line,
                            "mountFunctionId": caller_id,
                            "parentRouterName": parent,
                            "prefix": prefix,
                            "childTargetHint": child,
                            "middlewares": mws,
                        })
                    sink_cat = classify_sink(full)
                    if sink_cat:
                        sid = f"sink:{sink_cat}:{rel_path}:{line}"
                        add_node({"id": sid, "label": f"{sink_cat}:{full}", "kind": "sink", "sourceFile": rel_path, "line": line, "metadata": {"sinkCategory": sink_cat}})
                        edges.append({"source": caller_id, "target": sid, "relation": "reaches_sink", "confidence": "EXTRACTED", "location": f"{rel_path}:{line}"})
                        if sink_cat == 'SINK_LEDGER_WRITE':
                            store_root = store_root_of(full)
                            stid = ensure_store(store_root, line)
                            edges.append({"source": caller_id, "target": stid, "relation": "writes_state", "confidence": "EXTRACTED", "location": f"{rel_path}:{line}"})
                            writes_state.append({"callerId": caller_id, "storeName": store_root, "line": line, "hasAtomicLockHint": enclosing_lock})
                    elif full:
                        parts = full.split('.')
                        if len(parts) > 1:
                            unresolved_calls.append({"callerId": caller_id, "calleeName": parts[-1], "qualifier": parts[0], "location": f"{rel_path}:{line}"})
                        else:
                            unresolved_calls.append({"callerId": caller_id, "calleeName": parts[0], "location": f"{rel_path}:{line}"})
                    # External package usage + cross-service channel detection
                    if full:
                        parts = full.split('.')
                        root_sym = parts[0]
                        if root_sym in pkg_bindings:
                            pkg_name, bound_member = pkg_bindings[root_sym]
                            member_name = bound_member or ('.'.join(parts[1:]) if len(parts) > 1 else None)
                            ext_entry = {"callerId": caller_id, "packageName": pkg_name, "location": f"{rel_path}:{line}"}
                            if member_name:
                                ext_entry["member"] = member_name
                            external_calls.append(ext_entry)

                        def str_or_env(arg_node):
                            if isinstance(arg_node, ast.Constant) and isinstance(arg_node.value, str):
                                return arg_node.value
                            if isinstance(arg_node, ast.Call):
                                fn_name = dotted_name(arg_node.func)
                                if fn_name in ('os.environ.get', 'os.getenv') and arg_node.args and isinstance(arg_node.args[0], ast.Constant) and isinstance(arg_node.args[0].value, str):
                                    var_name = arg_node.args[0].value
                                    fb_node = arg_node.args[1] if len(arg_node.args) >= 2 else next((kw.value for kw in arg_node.keywords if kw.arg == 'default'), None)
                                    if isinstance(fb_node, ast.Constant) and isinstance(fb_node.value, str):
                                        return f"{chr(36)}{{os.getenv('{var_name}', {json.dumps(fb_node.value)})}}"
                                    return f"{chr(36)}{{{var_name}}}"
                            if isinstance(arg_node, ast.JoinedStr):
                                out_s = ""
                                for v in arg_node.values:
                                    if isinstance(v, ast.Constant) and isinstance(v.value, str):
                                        out_s += v.value
                                    elif isinstance(v, ast.FormattedValue):
                                        nested = str_or_env(v.value)
                                        out_s += nested if nested else f"{chr(36)}{{{dotted_name(v.value)}}}"
                                return out_s
                            return None

                        def emit_channel(protocol, raw_name, relation):
                            if not raw_name:
                                return
                            cid = f"channel:{protocol}:{raw_name}"
                            add_node({"id": cid, "label": f"{protocol.upper()} {raw_name}", "kind": "channel", "sourceFile": rel_path, "line": line, "metadata": {"channelProtocol": protocol, "channelName": raw_name}})
                            edges.append({"source": caller_id if relation == "publishes_to" else cid, "target": cid if relation == "publishes_to" else caller_id, "relation": relation, "confidence": "EXTRACTED", "location": f"{rel_path}:{line}"})

                        if root_sym in ('httpx', 'requests') and sub.args:
                            emit_channel('http', str_or_env(sub.args[0]), 'publishes_to')
                        elif parts[-1] in ('send', 'send_and_wait', 'subscribe'):
                            topic_arg = sub.args[0] if sub.args else next((kw.value for kw in sub.keywords if kw.arg in ('topic', 'topics')), None)
                            if topic_arg is not None:
                                emit_channel('kafka', str_or_env(topic_arg), 'consumes_from' if parts[-1] == 'subscribe' else 'publishes_to')
                        elif parts[-1] in ('basic_publish', 'basic_consume', 'publish', 'consume'):
                            q_arg = next((kw.value for kw in sub.keywords if kw.arg in ('routing_key', 'queue')), None)
                            if q_arg is None and len(sub.args) >= 2 and parts[-1] == 'basic_publish':
                                q_arg = sub.args[1]
                            elif q_arg is None and sub.args:
                                q_arg = sub.args[0]
                            if q_arg is not None:
                                emit_channel('mq', str_or_env(q_arg), 'consumes_from' if 'consume' in parts[-1] else 'publishes_to')
                elif isinstance(sub, (ast.Assign, ast.AugAssign)):
                    targets = sub.targets if isinstance(sub, ast.Assign) else [sub.target]
                    for tgt in targets:
                        name = dotted_name(tgt.value if isinstance(tgt, ast.Subscript) else tgt)
                        if name and STORE_RE.search(name):
                            line = getattr(sub, 'lineno', stmt.lineno)
                            root_store = store_root_of(name)
                            stid = ensure_store(root_store, line)
                            edges.append({"source": caller_id, "target": stid, "relation": "writes_state", "confidence": "INFERRED", "location": f"{rel_path}:{line}"})
                            writes_state.append({"callerId": caller_id, "storeName": root_store, "line": line, "hasAtomicLockHint": enclosing_lock})

    visit_body(tree.body, file_id, False)
    return {
        "relativePath": rel_path,
        "language": "python",
        "nodes": nodes,
        "edges": edges,
        "imports": imports,
        "mounts": mounts,
        "unresolvedCalls": unresolved_calls,
        "writesState": writes_state,
        "readsState": reads_state,
        "externalCalls": external_calls,
    }

out = [analyze_file(p) for p in sys.argv[1:]]
print(json.dumps(out))
`;

export function extractPythonFiles(
  workspaceRootReal: string,
  pyFiles: readonly DetectedRepoFile[],
  envMap: Record<string, string> = {},
): FileExtraction[] {
  if (pyFiles.length === 0) {
    return [];
  }

  const relPaths = pyFiles.map((f) => f.relativePath);
  const rawJson = execFileSync('python3', ['-c', PYTHON_AST_EXTRACTOR, ...relPaths], {
    cwd: workspaceRootReal,
    env: buildSafeChildEnv(),
    encoding: 'utf-8',
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
  });

  const parsed = JSON.parse(rawJson) as FileExtraction[];

  return parsed.map((ext) => {
    const idMap = new Map<string, string>();
    const nodes = ext.nodes.map((n) => {
      if (n.kind === 'channel' && n.metadata?.channelName && n.metadata.channelProtocol) {
        const resolved = resolveEnvPlaceholders(n.metadata.channelName, envMap).trim();
        const newId = `channel:${n.metadata.channelProtocol}:${resolved}`;
        idMap.set(n.id, newId);
        return {
          ...n,
          id: newId,
          label: `${n.metadata.channelProtocol.toUpperCase()} ${resolved}`,
          metadata: { ...n.metadata, channelName: resolved },
        };
      }
      return n;
    });
    const edges = ext.edges.map((e) => ({
      ...e,
      source: idMap.get(e.source) ?? e.source,
      target: idMap.get(e.target) ?? e.target,
    }));
    return { ...ext, nodes, edges };
  });
}
