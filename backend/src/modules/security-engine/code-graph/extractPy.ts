import { execFileSync } from 'node:child_process';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import type { DetectedRepoFile, FileExtraction } from './types';

const PYTHON_AST_EXTRACTOR = String.raw`
import ast, json, os, re, sys

HTTP_METHODS = {'get', 'post', 'put', 'patch', 'delete'}
LOCK_RE = re.compile(r'\b(lock|mutex|semaphore|with_lock|atomic|begin_immediate|for_update)\b', re.I)
STORE_RE = re.compile(r'(store|ledger|wallet|balance|balances|account|accounts|settlement)', re.I)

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
    if '.execute' in low or '.executemany' in low or '.raw' in low:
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
    seen_nodes = {file_id}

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
    }

out = [analyze_file(p) for p in sys.argv[1:]]
print(json.dumps(out))
`;

export function extractPythonFiles(
  workspaceRootReal: string,
  pyFiles: readonly DetectedRepoFile[],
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

  return JSON.parse(rawJson) as FileExtraction[];
}
