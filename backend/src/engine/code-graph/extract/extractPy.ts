import { execFileSync } from 'node:child_process';
import { SINK_STATE_WRITE } from '../../../contracts/types';
import { buildSafeChildEnv } from '../../guardrails/secretRedactor';
import { resolveEnvPlaceholders } from '../detect/envResolver';
import type { DetectedRepoFile, FileExtraction } from '../types';

const STATE_WRITE_SINK_CATEGORY = SINK_STATE_WRITE;

const PYTHON_AST_EXTRACTOR = String.raw`
import ast, json, os, re, sys

STATE_WRITE_SINK = sys.argv[1]
HTTP_METHODS = {'get', 'post', 'put', 'patch', 'delete'}
STDLIB_MODULES = set(getattr(sys, 'stdlib_module_names', ())) | {'__future__', 'src'}

EXACT_TECH_STORES = {
    'prisma', 'db', 'database', 'knex', 'sequelize', 'typeorm', 'drizzle',
    'mongoose', 'redis', 'cache', 'session', 'tx', 'trx', 'conn', 'connection',
    'cursor', 'collection', 'table', 'repo', 'repository', 'store', 'dao', 'storage',
}
ORM_CLIENTS = {'prisma', 'tx', 'trx', 'db', 'database', 'session', 'conn', 'connection', 'cursor'}

TECH_STORE_CAMEL_RE = re.compile(r'[A-Za-z0-9](?:Store|Repository|Repo|Dao|DAO|Cache|Collection|Table|Model|Storage|Db|Database)$')
TECH_STORE_SNAKE_RE = re.compile(r'_(?:store|repository|repo|dao|cache|collection|table|model|storage|db|database)$', re.I)
LOCK_IDENT_RE = re.compile(r'(?:^|_)(?:lock|locks|rlock|mutex|semaphore)(?:$|_)', re.I)

PLUMBING_METHODS = {
    'connect', 'disconnect', 'close', 'ping', 'on', 'once', 'off',
    'subscribe', 'unsubscribe', 'transaction', 'with_transaction',
    'begin', 'begin_nested', 'atomic', 'in_transaction', 'commit', 'rollback',
    'flush', 'refresh', 'expire', 'expunge', 'define', 'model', 'pipe', 'pipeline',
    'where', 'filter_by', 'order_by', 'group_by', 'having', 'limit', 'offset',
    'join', 'outerjoin', 'options', 'select_related', 'prefetch_related',
}

EXPLICIT_WRITE_METHODS = {
    'set', 'mset', 'hset', 'hmset', 'hincrby', 'incr', 'incrby', 'decr', 'decrby',
    'sadd', 'srem', 'zadd', 'lpush', 'rpush', 'lpop', 'rpop',
    'add', 'add_all', 'put', 'delete', 'delete_one', 'delete_many',
    'remove', 'discard', 'clear', 'push', 'pop', 'append', 'extend',
    'update', 'update_one', 'update_many', 'find_one_and_update', 'find_one_and_delete',
    'replace_one', 'save', 'insert', 'insert_one', 'insert_many', 'bulk_write',
    'bulk_create', 'bulk_update', 'create', 'get_or_create', 'update_or_create',
    'upsert', 'write', 'increment', 'decrement', 'destroy', 'truncate', 'merge',
}

EXPLICIT_READ_METHODS = {
    'get', 'mget', 'hget', 'hgetall', 'smembers', 'sismember', 'lrange', 'zrange',
    'ttl', 'exists', 'has', 'find', 'find_one', 'find_many', 'select', 'read',
    'fetch', 'fetchone', 'fetchall', 'fetchmany', 'scalar', 'scalars',
    'load', 'count', 'count_documents', 'list', 'lookup', 'search', 'aggregate',
    'filter', 'all', 'first', 'last', 'one', 'one_or_none', 'values', 'values_list',
}

READ_PREFIX_RE = re.compile(r'^(?:get|find|list|read|fetch|load|has|is|count|check|select|search|lookup)(?:[A-Z_]|$)')
SQL_EXEC_METHODS = {'execute', 'executemany', 'raw', 'query', 'run', 'executescript'}

IDENTITY_HEADERS_EXACT = {
    'authorization', 'x-user-id', 'x-tenant-id', 'x-org-id', 'x-principal-id',
    'x-role', 'x-roles', 'x-account-id', 'x-actor-id', 'x-internal-user',
    'x-admin', 'x-permissions', 'x-api-key',
}
IDENTITY_HEADER_RE = re.compile(r'^x-(?:user|tenant|org|principal|role|roles|account|actor|internal|auth|member|customer)(?:-[a-z0-9]+)*$')
IDENTITY_FIELDS = {
    'userId', 'user_id', 'tenantId', 'tenant_id', 'orgId', 'org_id',
    'principalId', 'principal_id', 'role', 'roles', 'accountId', 'account_id',
    'ownerId', 'owner_id', 'actorId', 'actor_id', 'isAdmin', 'is_admin',
}

PRIMITIVE_PY_TYPES = {
    'str', 'int', 'float', 'bool', 'bytes', 'dict', 'list', 'set', 'tuple',
    'Any', 'object', 'None', 'UUID', 'datetime', 'date',
}
FRAMEWORK_PARAM_TYPES = {
    'Request', 'Response', 'BackgroundTasks', 'WebSocket', 'HTTPConnection',
    'Session', 'AsyncSession', 'UploadFile',
}

def is_tech_store_ident(ident):
    if not ident:
        return False
    if ident.lower() in EXACT_TECH_STORES:
        return True
    return bool(TECH_STORE_CAMEL_RE.search(ident) or TECH_STORE_SNAKE_RE.search(ident))

def is_identity_header(h):
    low = h.strip().lower()
    return low in IDENTITY_HEADERS_EXACT or bool(IDENTITY_HEADER_RE.match(low))

def classify_store_method(m_name, from_chain=False):
    low = m_name.lower()
    if low in SQL_EXEC_METHODS or low in PLUMBING_METHODS:
        return 'plumbing'
    if low in EXPLICIT_WRITE_METHODS:
        return 'write'
    if low in EXPLICIT_READ_METHODS or READ_PREFIX_RE.match(m_name):
        return 'read'
    if from_chain:
        return 'plumbing'
    return 'write'

def dot_segments(s):
    out = []
    rem = s
    while True:
        head, sep, tail = rem.partition('.')
        out.append(head)
        if not sep:
            break
        rem = tail
    return out

def dotted_name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = dotted_name(node.value)
        return f"{base}.{node.attr}" if base else node.attr
    if isinstance(node, ast.Call):
        return dotted_name(node.func)
    return ""

def join_paths(prefix, sub):
    p = (prefix or "").strip()
    s = (sub or "").strip()
    if not p or p == "/":
        if not s or s == "/":
            return "/"
        return s if s.startswith("/") else f"/{s}"
    if not s or s == "/":
        return p if p.startswith("/") else f"/{p}"
    p_clean = p.rstrip("/")
    if not p_clean.startswith("/"):
        p_clean = f"/{p_clean}"
    s_clean = s.lstrip("/")
    return f"{p_clean}/{s_clean}"

def extract_route_params(route_path):
    fields = []
    seen = set()
    for m in re.finditer(r'\{([A-Za-z_][A-Za-z0-9_]*)(?::[^}]+)?\}|<(?:\w+:)?([A-Za-z_][A-Za-z0-9_]*)>', route_path):
        name = m.group(1) or m.group(2)
        if name and name not in seen:
            seen.add(name)
            fields.append({
                "name": name,
                "type": "string",
                "required": True,
                "source": "params",
                "validator": "route_param",
            })
    return fields

def merge_fields(existing, incoming):
    by_key = {}
    for f in (existing or []):
        by_key[f"{f.get('source', 'body')}:{f['name']}"] = f
    for f in (incoming or []):
        key = f"{f.get('source', 'body')}:{f['name']}"
        prev = by_key.get(key)
        if not prev or (prev.get("validator") == "route_param" and f.get("validator") != "route_param"):
            by_key[key] = f
    return list(by_key.values())

def extract_guards_from_expr(expr):
    guards = []
    if expr is None:
        return guards
    if isinstance(expr, (ast.List, ast.Tuple, ast.Set)):
        for el in expr.elts:
            guards.extend(extract_guards_from_expr(el))
    elif isinstance(expr, ast.Call):
        fn = dotted_name(expr.func)
        if (fn.endswith('Depends') or fn.endswith('Security')) and expr.args:
            g = dotted_name(expr.args[0])
            if g:
                guards.append(g)
        elif fn and not fn.endswith(('Query', 'Path', 'Body', 'Header', 'Cookie', 'Form', 'File', 'Field')):
            guards.append(fn)
    elif isinstance(expr, ast.Subscript):
        # Annotated[User, Depends(require_auth)]
        sl = expr.slice
        if isinstance(sl, ast.Tuple):
            for el in sl.elts[1:]:
                guards.extend(extract_guards_from_expr(el))
    elif isinstance(expr, (ast.Name, ast.Attribute)):
        g = dotted_name(expr)
        if g:
            guards.append(g)
    return guards

def unwrap_annotated_type_and_meta(ann):
    if ann is None:
        return ("unknown", False, [])
    if isinstance(ann, ast.Subscript):
        base = dotted_name(ann.value).rpartition('.')[2]
        sl = ann.slice
        if base == 'Annotated' and isinstance(sl, ast.Tuple) and sl.elts:
            inner_type, opt, _ = unwrap_annotated_type_and_meta(sl.elts[0])
            return (inner_type, opt, list(sl.elts[1:]))
        if base == 'Optional':
            inner_type, _, _ = unwrap_annotated_type_and_meta(sl)
            return (inner_type, True, [])
        if base in ('List', 'list', 'Sequence', 'Set', 'set'):
            return ("array", False, [])
        if base in ('Dict', 'dict', 'Mapping'):
            return ("object", False, [])
    if isinstance(ann, ast.BinOp) and isinstance(ann.op, ast.BitOr):
        left_t, left_opt, _ = unwrap_annotated_type_and_meta(ann.left)
        right_t, right_opt, _ = unwrap_annotated_type_and_meta(ann.right)
        if right_t == 'None':
            return (left_t, True, [])
        if left_t == 'None':
            return (right_t, True, [])
        return (f"{left_t}|{right_t}", left_opt or right_opt, [])
    if isinstance(ann, ast.Constant) and ann.value is None:
        return ("None", True, [])
    raw = dotted_name(ann)
    short = raw.rpartition('.')[2] if raw else "unknown"
    if short == 'str':
        return ("string", False, [])
    if short in ('int', 'float', 'Decimal'):
        return ("number", False, [])
    if short == 'bool':
        return ("boolean", False, [])
    if short in ('list', 'List', 'set', 'Set', 'tuple', 'Tuple'):
        return ("array", False, [])
    if short in ('dict', 'Dict'):
        return ("object", False, [])
    return (short or "unknown", False, [])

def extract_validator_call_info(expr):
    # Inspects Field(...), Query(...), Path(...), Body(...), Header(...)
    if not isinstance(expr, ast.Call):
        return (None, None, [])
    fn_short = dotted_name(expr.func).rpartition('.')[2]
    if fn_short not in ('Field', 'Query', 'Path', 'Body', 'Header'):
        return (None, None, [])
    has_default = False
    alias_val = None
    constraints = []
    if expr.args:
        a0 = expr.args[0]
        if not (isinstance(a0, ast.Constant) and a0.value is Ellipsis):
            has_default = True
    for kw in expr.keywords:
        if kw.arg in ('default', 'default_factory'):
            if not (isinstance(kw.value, ast.Constant) and kw.value.value is Ellipsis):
                has_default = True
        elif kw.arg == 'alias' and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
            alias_val = kw.value.value
        elif kw.arg in ('gt', 'ge', 'lt', 'le', 'min_length', 'max_length', 'pattern', 'regex', 'multiple_of'):
            val_s = ast.unparse(kw.value) if hasattr(ast, 'unparse') else ""
            constraints.append(f"{kw.arg}={val_s}" if val_s else kw.arg)
    return (fn_short, alias_val, (has_default, constraints))

def inspect_sql(sql_raw):
    sql = re.sub(r'\s+', ' ', sql_raw or '').strip()
    if not sql:
        return None
    marks_tx = bool(
        re.match(r'^(?:BEGIN\s+(?:IMMEDIATE|EXCLUSIVE|TRANSACTION)|START\s+TRANSACTION)\b', sql, re.I)
        or re.search(r'\b(?:FOR\s+UPDATE|LOCK\s+IN\s+SHARE\s+MODE)\b', sql, re.I)
    )
    m_write = (
        re.search(r'\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+[\x60"\[\]]?([A-Za-z_][A-Za-z0-9_]*)', sql, re.I)
        or re.search(r'\bREPLACE\s+INTO\s+[\x60"\[\]]?([A-Za-z_][A-Za-z0-9_]*)', sql, re.I)
        or re.search(r'\bUPDATE\s+[\x60"\[\]]?([A-Za-z_][A-Za-z0-9_]*)', sql, re.I)
        or re.search(r'\bDELETE\s+FROM\s+[\x60"\[\]]?([A-Za-z_][A-Za-z0-9_]*)', sql, re.I)
    )
    if m_write:
        return {"isRead": False, "isWrite": True, "marksTx": marks_tx, "table": m_write.group(1)}
    if re.search(r'\bSELECT\b', sql, re.I):
        m_from = re.search(r'\bFROM\s+[\x60"\[\]]?([A-Za-z_][A-Za-z0-9_]*)', sql, re.I)
        return {"isRead": True, "isWrite": False, "marksTx": marks_tx, "table": m_from.group(1) if m_from else None}
    if marks_tx:
        return {"isRead": False, "isWrite": False, "marksTx": True, "table": None}
    return None

def classify_sink(full_name):
    low = full_name.lower()
    if any(k in low for k in ('httpx.', 'requests.', 'urllib.request.urlopen', 'aiohttp.')):
        return 'SINK_HTTP_OUTBOUND'
    if any(k in low for k in ('zipfile', 'extractall', '.extract', 'tarfile', 'unpack_archive')):
        return 'SINK_FS_ARCHIVE'
    if 'redirectresponse' in low or low == 'redirect' or low.endswith('.redirect'):
        return 'SINK_REDIRECT'
    if any(low.endswith(f'.{m}') or low == m for m in SQL_EXEC_METHODS):
        return 'SINK_DB_QUERY'
    if 'jwt.decode' in low or 'jwt.verify' in low:
        return 'SINK_AUTH_VERIFY'
    if any(k in low for k in ('completions.create', 'messages.create', 'litellm.completion', 'invoke_model')):
        return 'SINK_LLM_PROMPT'
    return None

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
                sub_s = str_or_env(v.value)
                out_s += sub_s if sub_s is not None else f"{chr(36)}{{{dotted_name(v.value)}}}"
        return out_s
    return None

def extract_outbound_identity(call_node):
    headers = set()
    fields = set()

    def scan_dict(d_node, is_headers=False, depth=0):
        if depth > 3 or not isinstance(d_node, ast.Dict):
            return
        for k, v in zip(d_node.keys, d_node.values):
            if isinstance(k, ast.Constant) and isinstance(k.value, str):
                key_s = k.value
                if is_headers:
                    if is_identity_header(key_s):
                        headers.add(key_s.strip().lower())
                else:
                    if key_s in IDENTITY_FIELDS:
                        fields.add(key_s)
                    if key_s == 'headers' and isinstance(v, ast.Dict):
                        scan_dict(v, True, depth + 1)
                    elif isinstance(v, ast.Dict):
                        scan_dict(v, False, depth + 1)

    for arg in call_node.args[1:]:
        if isinstance(arg, ast.Dict):
            scan_dict(arg, False, 0)
    for kw in call_node.keywords:
        if kw.arg == 'headers' and isinstance(kw.value, ast.Dict):
            scan_dict(kw.value, True, 0)
        elif kw.arg in ('json', 'data', 'body', 'value', 'payload') and isinstance(kw.value, ast.Dict):
            scan_dict(kw.value, False, 0)
        elif kw.arg in ('json', 'data', 'body', 'value') and isinstance(kw.value, ast.Call):
            if dotted_name(kw.value.func) == 'json.dumps' and kw.value.args and isinstance(kw.value.args[0], ast.Dict):
                scan_dict(kw.value.args[0], False, 0)

    return sorted(headers), sorted(fields)

def is_container_init(val):
    if isinstance(val, (ast.Dict, ast.List, ast.Set)):
        return True
    if isinstance(val, ast.Call):
        fn = dotted_name(val.func).rpartition('.')[2]
        if fn in ('dict', 'list', 'set', 'defaultdict', 'OrderedDict', 'Counter', 'deque'):
            return True
    return False

def is_lock_init(val):
    if isinstance(val, ast.Call):
        fn = dotted_name(val.func).rpartition('.')[2]
        if fn in ('Lock', 'RLock', 'Semaphore', 'BoundedSemaphore'):
            return True
    return False

def analyze_file(rel_path):
    with open(rel_path, 'r', encoding='utf-8', errors='replace') as f:
        src = f.read()
    tree = ast.parse(src, filename=rel_path)
    file_id = f"file:{rel_path}"
    nodes = [{"id": file_id, "label": os.path.basename(rel_path), "kind": "file", "sourceFile": rel_path, "line": 1}]
    node_by_id = {file_id: nodes[0]}
    edges = []
    imports = []
    re_exports = []
    property_types = []
    schemas = []
    same_file_schemas = {}
    mounts = []
    unresolved_calls = []
    writes_state = []
    reads_state = []
    external_calls = []
    pkg_bindings = {}
    router_defs = {}          # var -> {"prefix": str, "guards": [str]}
    http_client_urls = {}     # var -> base_url
    module_state_stores = set()
    module_global_vars = set()
    candidate_containers = set()
    module_locks = set()
    class_state_fields = set()
    class_lock_fields = set()

    is_init_py = rel_path.endswith('__init__.py')

    def add_node(node):
        existing = node_by_id.get(node["id"])
        if existing is not None:
            return existing
        node_by_id[node["id"]] = node
        nodes.append(node)
        return node

    def ensure_mw(guard_name, line):
        mid = f"mw:{guard_name}"
        add_node({"id": mid, "label": guard_name, "kind": "middleware", "sourceFile": rel_path, "line": line, "metadata": {"guardName": guard_name}})
        return mid

    def ensure_store(store_name, line):
        sid = f"store:{store_name}"
        add_node({"id": sid, "label": store_name, "kind": "state_store", "sourceFile": rel_path, "line": line, "metadata": {"storeName": store_name}})
        return sid

    def emit_sink(cat, label, caller_id, line):
        sid = f"sink:{cat}:{rel_path}:{line}"
        add_node({"id": sid, "label": f"{cat}:{label}", "kind": "sink", "sourceFile": rel_path, "line": line, "metadata": {"sinkCategory": cat}})
        edges.append({"source": caller_id, "target": sid, "relation": "reaches_sink", "confidence": "EXTRACTED", "location": f"{rel_path}:{line}"})

    # Pre-pass over top-level statements: imports, routers, blueprints, Pydantic schemas, state containers
    for top in tree.body:
        if isinstance(top, ast.Import):
            for alias in top.names:
                root_a = alias.name.partition('.')[0]
                if root_a in STDLIB_MODULES:
                    continue
                local = alias.asname or root_a
                pkg_bindings[local] = (root_a, None)
        elif isinstance(top, ast.ImportFrom):
            if (top.level or 0) == 0 and top.module:
                root_pkg = top.module.partition('.')[0]
                if root_pkg not in STDLIB_MODULES:
                    for alias in top.names:
                        local = alias.asname or alias.name
                        pkg_bindings[local] = (root_pkg, alias.name)
            if is_init_py and (top.module or (top.level or 0) > 0):
                prefix = "." * (top.level or 0)
                spec = f"{prefix}{top.module}" if top.module else prefix
                exp_names = [
                    {"exportedName": "*" if a.name == "*" else (a.asname or a.name), "sourceName": a.name}
                    for a in top.names
                ]
                re_exports.append({"fromFile": rel_path, "specifier": spec, "exportedNames": exp_names})
        elif isinstance(top, (ast.Assign, ast.AnnAssign)):
            val = top.value
            tgts = top.targets if isinstance(top, ast.Assign) else [top.target]
            for tgt in tgts:
                if not isinstance(tgt, ast.Name):
                    continue
                vname = tgt.id
                if isinstance(val, ast.Call):
                    fn_full = dotted_name(val.func)
                    fn_short = fn_full.rpartition('.')[2]
                    if fn_short == 'APIRouter':
                        r_prefix = ""
                        r_guards = []
                        for kw in val.keywords:
                            if kw.arg == 'prefix' and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                                r_prefix = kw.value.value
                            elif kw.arg == 'dependencies':
                                r_guards.extend(extract_guards_from_expr(kw.value))
                        router_defs[vname] = {"prefix": r_prefix, "guards": r_guards}
                        continue
                    if fn_short == 'Blueprint':
                        b_prefix = ""
                        for kw in val.keywords:
                            if kw.arg == 'url_prefix' and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                                b_prefix = kw.value.value
                        router_defs[vname] = {"prefix": b_prefix, "guards": []}
                        continue
                    if fn_full in ('httpx.Client', 'httpx.AsyncClient'):
                        for kw in val.keywords:
                            if kw.arg == 'base_url':
                                bu = str_or_env(kw.value)
                                if bu:
                                    http_client_urls[vname] = bu
                        continue
                    if is_lock_init(val):
                        module_locks.add(vname)
                        continue
                    if fn_short in ('defaultdict', 'dict', 'set', 'Counter', 'deque'):
                        module_state_stores.add(vname)
                        continue
                if val is not None and is_container_init(val):
                    if isinstance(val, (ast.Dict, ast.List)) and len(getattr(val, 'keys', getattr(val, 'elts', []))) == 0:
                        module_state_stores.add(vname)
                    else:
                        candidate_containers.add(vname)
        elif isinstance(top, ast.ClassDef):
            bases = [dotted_name(b).rpartition('.')[2] for b in top.bases]
            decs = [dotted_name(d).rpartition('.')[2] for d in top.decorator_list]
            if any(b in ('BaseModel', 'SQLModel', 'Schema') for b in bases) or 'dataclass' in decs:
                model_fields = []
                for m in top.body:
                    if isinstance(m, ast.AnnAssign) and isinstance(m.target, ast.Name):
                        f_name = m.target.id
                        if f_name.startswith('_'):
                            continue
                        f_type, is_opt, ann_meta = unwrap_annotated_type_and_meta(m.annotation)
                        required = not is_opt
                        constraints = []
                        if m.value is not None:
                            v_kind, v_alias, v_info = extract_validator_call_info(m.value)
                            if v_kind == 'Field':
                                has_def, c_list = v_info
                                if has_def:
                                    required = False
                                constraints.extend(c_list)
                                if v_alias:
                                    f_name = v_alias
                            else:
                                required = False
                        for meta_item in ann_meta:
                            v_kind, _, v_info = extract_validator_call_info(meta_item)
                            if v_kind == 'Field':
                                has_def, c_list = v_info
                                if has_def:
                                    required = False
                                constraints.extend(c_list)
                        f_obj = {
                            "name": f_name,
                            "type": f_type,
                            "required": required,
                            "source": "body",
                            "validator": "pydantic",
                        }
                        if constraints:
                            f_obj["constraints"] = constraints
                        model_fields.append(f_obj)
                if model_fields:
                    s_def = {
                        "name": top.name,
                        "sourceFile": rel_path,
                        "line": top.lineno,
                        "kind": "pydantic",
                        "fields": model_fields,
                    }
                    schemas.append(s_def)
                    same_file_schemas[top.name] = s_def

    # Scan global statements and mutations of candidate module containers
    mutating_py_methods = EXPLICIT_WRITE_METHODS
    cand_aliases = {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Global):
            for gname in n.names:
                module_global_vars.add(gname)
                module_state_stores.add(gname)
        elif isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name):
            if isinstance(n.value, ast.Subscript) and isinstance(n.value.value, ast.Name):
                if n.value.value.id in candidate_containers:
                    cand_aliases[n.targets[0].id] = n.value.value.id
        elif isinstance(n, (ast.Assign, ast.AugAssign, ast.Delete)):
            tgts = n.targets if isinstance(n, (ast.Assign, ast.Delete)) else [n.target]
            for t in tgts:
                if isinstance(t, (ast.Subscript, ast.Attribute)):
                    cur = t.value
                    while isinstance(cur, (ast.Subscript, ast.Attribute)):
                        cur = cur.value
                    if isinstance(cur, ast.Name):
                        if cur.id in candidate_containers:
                            module_state_stores.add(cur.id)
                        elif cur.id in cand_aliases:
                            module_state_stores.add(cand_aliases[cur.id])
        elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Name):
            if n.func.value.id in candidate_containers and n.func.attr.lower() in mutating_py_methods:
                module_state_stores.add(n.func.value.id)

    for stmt in ast.walk(tree):
        if isinstance(stmt, ast.Import):
            for alias in stmt.names:
                imports.append({"fromFile": rel_path, "specifier": alias.name, "importedNames": [{"localName": alias.asname or alias.name, "exportedName": "*"}]})
        elif isinstance(stmt, ast.ImportFrom) and (stmt.module or (stmt.level or 0) > 0):
            prefix = "." * (stmt.level or 0)
            spec = f"{prefix}{stmt.module}" if stmt.module else prefix
            names = [{"localName": a.asname or a.name, "exportedName": a.name} for a in stmt.names]
            imports.append({"fromFile": rel_path, "specifier": spec, "importedNames": names})

    def new_tracker(initial_tx=False):
        eff = set()
        if initial_tx:
            eff.add('TX_SCOPE')
        return {
            "io_effects": eff,
            "saw_tx_wrapper": initial_tx,
            "seq_tx": initial_tx,
            "saw_non_tx_read": False,
            "saw_await_after_read": False,
            "saw_non_tx_write": False,
            "saw_tx_write": False,
            "has_await_race": False,
            "local_aliases": {},
            "local_http_clients": dict(http_client_urls),
            "global_decls": set(),
            "accepted_headers": set(),
            "write_hints": [],
        }

    def finalize_tracker(node_obj, trk):
        if node_obj is None:
            return
        meta = dict(node_obj.get("metadata") or {})
        if trk["saw_tx_wrapper"] or trk["seq_tx"]:
            trk["io_effects"].add("TX_SCOPE")
        if trk["saw_non_tx_write"]:
            meta["txScoped"] = False
            meta["hasAtomicLockHint"] = False
            if trk["has_await_race"]:
                meta["hasAwaitBetweenReadAndWrite"] = True
            for wh in trk["write_hints"]:
                if not wh.get("txScoped"):
                    wh["hasAtomicLockHint"] = False
                    wh["txScoped"] = False
                    if trk["has_await_race"]:
                        wh["hasAwaitBetweenReadAndWrite"] = True
        elif trk["saw_tx_write"] or trk["saw_tx_wrapper"] or trk["seq_tx"]:
            meta["txScoped"] = True
            meta["hasAtomicLockHint"] = True
        else:
            meta["hasAtomicLockHint"] = False

        if trk["io_effects"]:
            meta["ioEffects"] = sorted(trk["io_effects"])
        if trk["accepted_headers"]:
            merged_h = sorted(set(meta.get("acceptedHeaders") or []) | trk["accepted_headers"])
            meta["acceptedHeaders"] = merged_h
        node_obj["metadata"] = meta

    def record_read(caller_id, store_name, line, trk, in_tx):
        eff_tx = in_tx or trk["seq_tx"]
        sid = ensure_store(store_name, line)
        edges.append({"source": caller_id, "target": sid, "relation": "reads_state", "confidence": "EXTRACTED", "location": f"{rel_path}:{line}"})
        reads_state.append({"callerId": caller_id, "storeName": store_name, "line": line, "hasAtomicLockHint": eff_tx, "txScoped": eff_tx})
        trk["io_effects"].add("DB_READ")
        if not eff_tx:
            trk["saw_non_tx_read"] = True

    def record_write(caller_id, store_name, line, label, conf, trk, in_tx):
        eff_tx = in_tx or trk["seq_tx"]
        sid = ensure_store(store_name, line)
        edges.append({"source": caller_id, "target": sid, "relation": "writes_state", "confidence": conf, "location": f"{rel_path}:{line}"})
        await_race = (not eff_tx) and trk["saw_await_after_read"]
        if eff_tx:
            trk["saw_tx_write"] = True
            trk["io_effects"].add("TX_SCOPE")
        else:
            trk["saw_non_tx_write"] = True
            if await_race:
                trk["has_await_race"] = True
        wh = {
            "callerId": caller_id,
            "storeName": store_name,
            "line": line,
            "hasAtomicLockHint": eff_tx,
            "txScoped": eff_tx,
        }
        if await_race:
            wh["hasAwaitBetweenReadAndWrite"] = True
        writes_state.append(wh)
        trk["write_hints"].append(wh)
        trk["io_effects"].add("DB_WRITE")
        emit_sink(STATE_WRITE_SINK, label, caller_id, line)

    def resolve_py_store_call(call_node, trk):
        if not isinstance(call_node.func, ast.Attribute):
            return None
        m_name = call_node.func.attr
        recv = call_node.func.value

        # 1. ident.method()
        if isinstance(recv, ast.Name):
            ident = recv.id
            if ident in trk["local_aliases"]:
                return (trk["local_aliases"][ident], m_name, False)
            if ident in module_state_stores or is_tech_store_ident(ident):
                return (ident, m_name, False)
            return None

        # 2. self.prop.method() or db.model.method() or Model.objects.method()
        if isinstance(recv, ast.Attribute):
            outer = recv.value
            prop = recv.attr
            if isinstance(outer, ast.Name) and outer.id in ('self', 'cls'):
                if prop in class_state_fields or is_tech_store_ident(prop):
                    return (prop, m_name, False)
                return None
            if isinstance(outer, ast.Name) and prop == 'objects' and outer.id[:1].isupper():
                return (outer.id, m_name, False)
            if isinstance(outer, ast.Name) and outer.id.lower() in ORM_CLIENTS:
                return (prop, m_name, False)
            if isinstance(outer, ast.Attribute) and isinstance(outer.value, ast.Name) and outer.value.id in ('self', 'cls'):
                if outer.attr.lower() in ORM_CLIENTS:
                    return (prop, m_name, False)

        # 3. Chained Django / SQLAlchemy query e.g. Order.objects.filter(...).update(...) or db.collection('x').insert_one(...)
        if isinstance(recv, ast.Call):
            cur = recv
            saw_step = False
            while isinstance(cur, ast.Call) and isinstance(cur.func, ast.Attribute):
                sub_m = cur.func.attr.lower()
                sub_r = cur.func.value
                if sub_m in ('collection', 'table') and cur.args and isinstance(cur.args[0], ast.Constant) and isinstance(cur.args[0].value, str):
                    return (cur.args[0].value, m_name, saw_step)
                if isinstance(sub_r, ast.Attribute) and sub_r.attr == 'objects' and isinstance(sub_r.value, ast.Name):
                    return (sub_r.value.id, m_name, True)
                if sub_m in PLUMBING_METHODS or sub_m == 'filter':
                    saw_step = True
                    cur = sub_r
                    continue
                break
        return None

    def is_tx_with_expr(ctx_expr):
        if isinstance(ctx_expr, ast.Call):
            fn = dotted_name(ctx_expr.func)
            short = fn.rpartition('.')[2].lower()
            if short in ('begin', 'begin_nested', 'atomic', 'transaction', 'in_transaction', 'acquire', 'lock'):
                return True
            if is_lock_init(ctx_expr):
                return True
        name = dotted_name(ctx_expr)
        if name:
            last = name.rpartition('.')[2]
            if name in module_locks or last in class_lock_fields or LOCK_IDENT_RE.search(last):
                return True
        if isinstance(ctx_expr, ast.Subscript):
            sub_base = dotted_name(ctx_expr.value).rpartition('.')[2]
            if LOCK_IDENT_RE.search(sub_base):
                return True
        return False

    def emit_channel(protocol, raw_name, relation, caller_id, line, id_headers=None, id_fields=None):
        if not raw_name:
            return
        cid = f"channel:{protocol}:{raw_name}"
        existing = node_by_id.get(cid)
        if existing is None:
            meta = {"channelProtocol": protocol, "channelName": raw_name}
            if id_headers:
                meta["forwardedHeaders"] = id_headers
            if id_fields:
                meta["forwardedFields"] = id_fields
            add_node({"id": cid, "label": f"{protocol.upper()} {raw_name}", "kind": "channel", "sourceFile": rel_path, "line": line, "metadata": meta})
        else:
            meta = dict(existing.get("metadata") or {})
            if id_headers:
                meta["forwardedHeaders"] = sorted(set(meta.get("forwardedHeaders") or []) | set(id_headers))
            if id_fields:
                meta["forwardedFields"] = sorted(set(meta.get("forwardedFields") or []) | set(id_fields))
            existing["metadata"] = meta
        edges.append({
            "source": caller_id if relation == "publishes_to" else cid,
            "target": cid if relation == "publishes_to" else caller_id,
            "relation": relation,
            "confidence": "EXTRACTED",
            "location": f"{rel_path}:{line}",
        })

    def visit_expr(expr, caller_id, trk, in_tx):
        if expr is None:
            return
        if isinstance(expr, ast.Await):
            visit_expr(expr.value, caller_id, trk, in_tx)
            if not in_tx and not trk["seq_tx"] and trk["saw_non_tx_read"]:
                trk["saw_await_after_read"] = True
            return

        if isinstance(expr, ast.Subscript):
            # Inbound header request.headers['X-User-Id']
            base_d = dotted_name(expr.value)
            if base_d.endswith('.headers') and isinstance(expr.slice, ast.Constant) and isinstance(expr.slice.value, str):
                trk["accepted_headers"].add(expr.slice.value.strip().lower())
            visit_expr(expr.value, caller_id, trk, in_tx)
            visit_expr(expr.slice, caller_id, trk, in_tx)
            return

        if isinstance(expr, ast.Call):
            # Visit nested sub-expressions first so inner calls execute before outer calls
            visit_expr(expr.func, caller_id, trk, in_tx)
            for a in expr.args:
                visit_expr(a, caller_id, trk, in_tx)
            for kw in expr.keywords:
                visit_expr(kw.value, caller_id, trk, in_tx)

            full = dotted_name(expr.func)
            line = getattr(expr, 'lineno', 1)

            # Inbound header request.headers.get('X-User-Id')
            if full.endswith('.headers.get') and expr.args and isinstance(expr.args[0], ast.Constant) and isinstance(expr.args[0].value, str):
                trk["accepted_headers"].add(expr.args[0].value.strip().lower())

            # Router mounts: FastAPI include_router & Flask register_blueprint
            if full.endswith('.include_router') and expr.args:
                child = dotted_name(expr.args[0])
                parent = dotted_name(expr.func.value) if isinstance(expr.func, ast.Attribute) else "app"
                prefix = ""
                mws = []
                for kw in expr.keywords:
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
            elif full.endswith('.register_blueprint') and expr.args:
                child = dotted_name(expr.args[0])
                parent = dotted_name(expr.func.value) if isinstance(expr.func, ast.Attribute) else "app"
                prefix = ""
                for kw in expr.keywords:
                    if kw.arg == "url_prefix" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                        prefix = kw.value.value
                mounts.append({
                    "mountFile": rel_path,
                    "mountLine": line,
                    "mountFunctionId": caller_id,
                    "parentRouterName": parent,
                    "prefix": prefix,
                    "childTargetHint": child,
                    "middlewares": [],
                })

            # Sequential lock.acquire()
            if full.endswith('.acquire'):
                recv_n = dotted_name(expr.func.value) if isinstance(expr.func, ast.Attribute) else ""
                if recv_n in module_locks or recv_n.rpartition('.')[2] in class_lock_fields or LOCK_IDENT_RE.search(recv_n):
                    trk["seq_tx"] = True
                    trk["io_effects"].add("TX_SCOPE")

            # SQL inspection on .execute / .executemany / .raw / .query
            m_last = full.rpartition('.')[2].lower() if full else ""
            if m_last in SQL_EXEC_METHODS and expr.args:
                sql_s = str_or_env(expr.args[0])
                if sql_s:
                    sql_info = inspect_sql(sql_s)
                    if sql_info:
                        if sql_info["marksTx"]:
                            trk["seq_tx"] = True
                            trk["io_effects"].add("TX_SCOPE")
                        if sql_info["isWrite"]:
                            tbl = sql_info["table"] or "db"
                            record_write(caller_id, tbl, line, full, "EXTRACTED", trk, in_tx)
                        elif sql_info["isRead"]:
                            if sql_info["table"]:
                                record_read(caller_id, sql_info["table"], line, trk, in_tx)
                            else:
                                trk["io_effects"].add("DB_READ")
                                if not in_tx and not trk["seq_tx"]:
                                    trk["saw_non_tx_read"] = True

            # Store / ORM / Tracked Collection call classification
            st_target = resolve_py_store_call(expr, trk)
            if st_target:
                st_name, st_method, from_chain = st_target
                op_kind = classify_store_method(st_method, from_chain)
                if op_kind == 'write':
                    record_write(caller_id, st_name, line, full, "EXTRACTED", trk, in_tx)
                elif op_kind == 'read':
                    record_read(caller_id, st_name, line, trk, in_tx)

            # IO Effects (SUBPROCESS, FS_IO, LLM_CALL, HTTP_CLIENT) & Sinks
            low_full = full.lower()
            if low_full.startswith('subprocess.') or low_full in ('os.system', 'os.popen', 'asyncio.create_subprocess_exec', 'asyncio.create_subprocess_shell'):
                trk["io_effects"].add("SUBPROCESS")
            if full == 'open' or low_full.startswith('shutil.') or low_full in ('os.remove', 'os.unlink', 'os.rmdir') or m_last in ('read_text', 'write_text', 'read_bytes', 'write_bytes'):
                trk["io_effects"].add("FS_IO")

            sink_cat = classify_sink(full)
            if sink_cat:
                if sink_cat == 'SINK_HTTP_OUTBOUND':
                    trk["io_effects"].add("HTTP_CLIENT")
                elif sink_cat == 'SINK_FS_ARCHIVE':
                    trk["io_effects"].add("FS_IO")
                elif sink_cat == 'SINK_LLM_PROMPT':
                    trk["io_effects"].add("LLM_CALL")
                emit_sink(sink_cat, full, caller_id, line)

            # Unresolved calls + external packages + channels
            if full:
                parts = dot_segments(full)
                if len(parts) > 1:
                    unresolved_calls.append({
                        "callerId": caller_id,
                        "calleeName": parts[-1],
                        "qualifier": ".".join(parts[:-1]),
                        "location": f"{rel_path}:{line}",
                    })
                else:
                    unresolved_calls.append({
                        "callerId": caller_id,
                        "calleeName": parts[0],
                        "location": f"{rel_path}:{line}",
                    })

                root_sym = parts[0]
                if root_sym in pkg_bindings:
                    pkg_name, bound_member = pkg_bindings[root_sym]
                    member_name = bound_member or ('.'.join(parts[1:]) if len(parts) > 1 else None)
                    ext_entry = {"callerId": caller_id, "packageName": pkg_name, "location": f"{rel_path}:{line}"}
                    if member_name:
                        ext_entry["member"] = member_name
                    external_calls.append(ext_entry)

                client_base = trk["local_http_clients"].get(root_sym)
                if (root_sym in ('httpx', 'requests') or client_base is not None) and parts[-1].lower() in ('get', 'post', 'put', 'patch', 'delete', 'request') and expr.args:
                    trk["io_effects"].add("HTTP_CLIENT")
                    raw_u = str_or_env(expr.args[0])
                    if raw_u:
                        joined_u = (
                            f"{client_base.rstrip('/')}/{raw_u.lstrip('/')}"
                            if client_base and not raw_u.startswith(('http://', 'https://'))
                            else raw_u
                        )
                        id_h, id_f = extract_outbound_identity(expr)
                        emit_channel('http', joined_u, 'publishes_to', caller_id, line, id_h, id_f)
                        if client_base is not None and not sink_cat:
                            emit_sink('SINK_HTTP_OUTBOUND', full, caller_id, line)
                elif parts[-1] in ('send', 'send_and_wait', 'subscribe'):
                    topic_arg = expr.args[0] if expr.args else next((kw.value for kw in expr.keywords if kw.arg in ('topic', 'topics')), None)
                    if topic_arg is not None:
                        is_sub = parts[-1] == 'subscribe'
                        trk["io_effects"].add('QUEUE_SUB' if is_sub else 'QUEUE_PUB')
                        id_h, id_f = ([], []) if is_sub else extract_outbound_identity(expr)
                        emit_channel('kafka', str_or_env(topic_arg), 'consumes_from' if is_sub else 'publishes_to', caller_id, line, id_h, id_f)
                elif parts[-1] in ('basic_publish', 'basic_consume', 'publish', 'consume'):
                    q_arg = next((kw.value for kw in expr.keywords if kw.arg in ('routing_key', 'queue')), None)
                    if q_arg is None and len(expr.args) >= 2 and parts[-1] == 'basic_publish':
                        q_arg = expr.args[1]
                    elif q_arg is None and expr.args:
                        q_arg = expr.args[0]
                    if q_arg is not None:
                        is_sub = 'consume' in parts[-1]
                        trk["io_effects"].add('QUEUE_SUB' if is_sub else 'QUEUE_PUB')
                        id_h, id_f = ([], []) if is_sub else extract_outbound_identity(expr)
                        emit_channel('mq', str_or_env(q_arg), 'consumes_from' if is_sub else 'publishes_to', caller_id, line, id_h, id_f)
            return

        for child in ast.iter_child_nodes(expr):
            visit_expr(child, caller_id, trk, in_tx)

    def check_assign_mutation(tgt, line, caller_id, trk, in_tx):
        if isinstance(tgt, ast.Name):
            if tgt.id in trk["global_decls"] or tgt.id in module_global_vars:
                record_write(caller_id, tgt.id, line, tgt.id, "INFERRED", trk, in_tx)
            return
        if isinstance(tgt, (ast.Attribute, ast.Subscript)):
            chain = []
            cur = tgt
            while isinstance(cur, (ast.Attribute, ast.Subscript)):
                if isinstance(cur, ast.Attribute):
                    chain.insert(0, cur.attr)
                cur = cur.value
            if isinstance(cur, ast.Name):
                root_id = cur.id
                if root_id in ('self', 'cls') and chain:
                    prop = chain[0]
                    if prop in class_state_fields or is_tech_store_ident(prop):
                        record_write(caller_id, prop, line, f"self.{prop}", "INFERRED", trk, in_tx)
                    return
                if root_id in trk["local_aliases"]:
                    st = trk["local_aliases"][root_id]
                    record_write(caller_id, st, line, f"{st}.{'.'.join(chain) or 'item'}", "INFERRED", trk, in_tx)
                    return
                if root_id in module_state_stores or is_tech_store_ident(root_id):
                    record_write(caller_id, root_id, line, root_id, "INFERRED", trk, in_tx)

    def bind_read_alias_from_rhs(lhs_name, rhs_val, line, caller_id, trk, in_tx):
        inner = rhs_val.value if isinstance(rhs_val, ast.Await) else rhs_val
        if isinstance(inner, ast.Call):
            st_target = resolve_py_store_call(inner, trk)
            if st_target and classify_store_method(st_target[1], st_target[2]) == 'read':
                trk["local_aliases"][lhs_name] = st_target[0]
            elif isinstance(inner.func, (ast.Name, ast.Attribute)):
                ctor = dotted_name(inner.func).rpartition('.')[2]
                if ctor[:1].isupper() and ctor not in PRIMITIVE_PY_TYPES and ctor not in FRAMEWORK_PARAM_TYPES:
                    property_types.append({"ownerId": caller_id, "propertyName": lhs_name, "typeName": ctor})
        elif isinstance(inner, ast.Subscript):
            if isinstance(inner.value, ast.Name) and inner.value.id in module_state_stores:
                trk["local_aliases"][lhs_name] = inner.value.id
                record_read(caller_id, inner.value.id, line, trk, in_tx)
            elif isinstance(inner.value, ast.Attribute) and isinstance(inner.value.value, ast.Name) and inner.value.value.id in ('self', 'cls'):
                if inner.value.attr in class_state_fields:
                    trk["local_aliases"][lhs_name] = inner.value.attr
                    record_read(caller_id, inner.value.attr, line, trk, in_tx)

    def visit_stmts(stmts, caller_id, trk, in_tx, enclosing_class=None):
        for stmt in stmts:
            if isinstance(stmt, ast.ClassDef):
                cid = f"class:{rel_path}:{stmt.name}"
                add_node({
                    "id": cid,
                    "label": stmt.name,
                    "kind": "class",
                    "sourceFile": rel_path,
                    "line": stmt.lineno,
                    "metadata": {"signatureSummary": f"class {stmt.name}"},
                })
                edges.append({"source": caller_id, "target": cid, "relation": "contains", "confidence": "EXTRACTED"})
                for m in stmt.body:
                    if isinstance(m, ast.AnnAssign) and isinstance(m.target, ast.Name):
                        p_name = m.target.id
                        t_name, _, _ = unwrap_annotated_type_and_meta(m.annotation)
                        if t_name and t_name not in ('string', 'number', 'boolean', 'array', 'object', 'unknown', 'None'):
                            property_types.append({"ownerId": cid, "propertyName": p_name, "typeName": t_name})
                        if m.value is not None and is_container_init(m.value):
                            class_state_fields.add(p_name)
                        if m.value is not None and is_lock_init(m.value):
                            class_lock_fields.add(p_name)
                    elif isinstance(m, ast.Assign):
                        for t in m.targets:
                            if isinstance(t, ast.Name):
                                if is_container_init(m.value):
                                    class_state_fields.add(t.id)
                                elif is_lock_init(m.value):
                                    class_lock_fields.add(t.id)
                visit_stmts(stmt.body, cid, trk, in_tx, stmt.name)
                continue

            if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
                is_method = enclosing_class is not None and caller_id == f"class:{rel_path}:{enclosing_class}"
                fn_id = f"fn:{rel_path}:{enclosing_class}.{stmt.name}" if is_method else f"fn:{rel_path}:{stmt.name}"
                fn_label = f".{stmt.name}()" if is_method else f"{stmt.name}()"
                async_kw = "async " if isinstance(stmt, ast.AsyncFunctionDef) else ""
                arg_names = [a.arg for a in stmt.args.args]
                sig_summary = f"{async_kw}{'method' if is_method else 'def'} {enclosing_class + '.' if is_method else ''}{stmt.name}({', '.join(arg_names)})"

                has_tx_dec = any(
                    dotted_name(d).endswith(('atomic', 'transactional'))
                    for d in stmt.decorator_list
                )
                fn_tx = in_tx or has_tx_dec
                fn_node = add_node({
                    "id": fn_id,
                    "label": fn_label,
                    "kind": "function",
                    "sourceFile": rel_path,
                    "line": stmt.lineno,
                    "metadata": {"hasAtomicLockHint": fn_tx, "signatureSummary": sig_summary},
                })
                edges.append({"source": caller_id, "target": fn_id, "relation": "contains", "confidence": "EXTRACTED"})

                fn_trk = new_tracker(fn_tx)

                # Parameter DI & FastAPI/Flask route extraction
                pos_args = list(stmt.args.args)
                pos_defaults = [None] * (len(pos_args) - len(stmt.args.defaults)) + list(stmt.args.defaults)
                kw_args = list(stmt.args.kwonlyargs)
                kw_defaults = list(stmt.args.kw_defaults)
                all_params = list(zip(pos_args, pos_defaults)) + list(zip(kw_args, kw_defaults))

                param_type_map = {}
                for p_arg, p_def in all_params:
                    if p_arg.arg in ('self', 'cls'):
                        continue
                    t_name, _, _ = unwrap_annotated_type_and_meta(p_arg.annotation)
                    if t_name and t_name not in ('string', 'number', 'boolean', 'array', 'object', 'unknown', 'None') and t_name not in FRAMEWORK_PARAM_TYPES and t_name not in same_file_schemas:
                        param_type_map[p_arg.arg] = t_name
                        property_types.append({"ownerId": fn_id, "propertyName": p_arg.arg, "typeName": t_name})

                if is_method and stmt.name == '__init__':
                    cid = f"class:{rel_path}:{enclosing_class}"
                    for b_stmt in stmt.body:
                        if isinstance(b_stmt, ast.Assign) and len(b_stmt.targets) == 1:
                            t0 = b_stmt.targets[0]
                            if isinstance(t0, ast.Attribute) and isinstance(t0.value, ast.Name) and t0.value.id == 'self':
                                attr_n = t0.attr
                                if isinstance(b_stmt.value, ast.Name) and b_stmt.value.id in param_type_map:
                                    property_types.append({"ownerId": cid, "propertyName": attr_n, "typeName": param_type_map[b_stmt.value.id]})
                                elif isinstance(b_stmt.value, ast.Call):
                                    ctor_n = dotted_name(b_stmt.value.func).rpartition('.')[2]
                                    if is_lock_init(b_stmt.value):
                                        class_lock_fields.add(attr_n)
                                    elif is_container_init(b_stmt.value):
                                        class_state_fields.add(attr_n)
                                    elif ctor_n[:1].isupper() and ctor_n not in PRIMITIVE_PY_TYPES:
                                        property_types.append({"ownerId": cid, "propertyName": attr_n, "typeName": ctor_n})
                                elif is_container_init(b_stmt.value):
                                    class_state_fields.add(attr_n)

                # Route decorators (FastAPI & Flask) + decorator guards
                route_specs = []
                extra_dec_guards = []
                for dec in stmt.decorator_list:
                    if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute):
                        m = dec.func.attr.lower()
                        router_var = dotted_name(dec.func.value)
                        if m in HTTP_METHODS and dec.args and isinstance(dec.args[0], ast.Constant) and isinstance(dec.args[0].value, str):
                            r_guards = []
                            for kw in dec.keywords:
                                if kw.arg == "dependencies":
                                    r_guards.extend(extract_guards_from_expr(kw.value))
                            route_specs.append((m.upper(), dec.args[0].value, router_var, r_guards))
                            continue
                        if m == 'route' and dec.args and isinstance(dec.args[0], ast.Constant) and isinstance(dec.args[0].value, str):
                            methods_list = ['GET']
                            for kw in dec.keywords:
                                if kw.arg == 'methods' and isinstance(kw.value, (ast.List, ast.Tuple)):
                                    extracted_m = [
                                        el.value.upper()
                                        for el in kw.value.elts
                                        if isinstance(el, ast.Constant) and isinstance(el.value, str)
                                    ]
                                    if extracted_m:
                                        methods_list = extracted_m
                            for hm in methods_list:
                                route_specs.append((hm, dec.args[0].value, router_var, []))
                            continue
                    # Non-route decorator on a route function e.g. @login_required or @require_role('admin')
                    d_name = dotted_name(dec)
                    if d_name and not d_name.endswith(('atomic', 'transactional', 'staticmethod', 'classmethod', 'property')):
                        if isinstance(dec, ast.Call) and dec.args and isinstance(dec.args[0], ast.Constant) and isinstance(dec.args[0].value, str):
                            extra_dec_guards.append(f"{d_name}({dec.args[0].value})")
                        else:
                            extra_dec_guards.append(d_name)

                visit_stmts(stmt.body, fn_id, fn_trk, fn_tx, enclosing_class)
                finalize_tracker(fn_node, fn_trk)

                if route_specs:
                    param_guards = []
                    input_schema_name = None
                    param_fields = []
                    for p_arg, p_def in all_params:
                        p_name = p_arg.arg
                        if p_name in ('self', 'cls', 'request', 'response', 'background_tasks'):
                            continue
                        t_name, is_opt, ann_meta = unwrap_annotated_type_and_meta(p_arg.annotation)
                        if t_name in FRAMEWORK_PARAM_TYPES:
                            continue

                        def is_dep_call(e):
                            return isinstance(e, ast.Call) and dotted_name(e.func).rpartition('.')[2] in ('Depends', 'Security')

                        dep_guards = []
                        has_dep_marker = False
                        if p_def is not None:
                            if is_dep_call(p_def):
                                has_dep_marker = True
                            dep_guards.extend(extract_guards_from_expr(p_def))
                        for m_it in ann_meta:
                            if is_dep_call(m_it):
                                has_dep_marker = True
                            dep_guards.extend(extract_guards_from_expr(m_it))
                        if dep_guards or has_dep_marker:
                            param_guards.extend(dep_guards)
                            continue

                        v_kind, v_alias, v_info = (None, None, (False, []))
                        if p_def is not None:
                            k_tmp, a_tmp, i_tmp = extract_validator_call_info(p_def)
                            if k_tmp:
                                v_kind, v_alias, v_info = k_tmp, a_tmp, i_tmp
                        for m_it in ann_meta:
                            k_tmp, a_tmp, i_tmp = extract_validator_call_info(m_it)
                            if k_tmp:
                                v_kind, v_alias, v_info = k_tmp, a_tmp, i_tmp

                        if v_kind == 'Header':
                            hdr_name = (v_alias or p_name.replace('_', '-')).strip().lower()
                            fn_trk["accepted_headers"].add(hdr_name)
                            continue

                        # Check if parameter type is a Pydantic BaseModel / DTO class (supports plain or Annotated[Model, Body()])
                        if (
                            v_kind not in ('Query', 'Path')
                            and t_name
                            and '|' not in t_name
                            and t_name not in PRIMITIVE_PY_TYPES
                            and t_name not in ('string', 'number', 'boolean', 'array', 'object', 'unknown', 'None')
                        ):
                            if input_schema_name is None or t_name in same_file_schemas:
                                input_schema_name = t_name
                            if t_name in same_file_schemas:
                                param_fields = merge_fields(param_fields, same_file_schemas[t_name]["fields"])
                            continue

                        has_def = (p_def is not None and v_kind is None) or (v_kind is not None and v_info[0])
                        req_flag = (not is_opt) and (not has_def)
                        src_kind = 'body' if v_kind == 'Body' else ('params' if v_kind == 'Path' else 'query')
                        f_entry = {
                            "name": v_alias or p_name,
                            "type": t_name,
                            "required": req_flag,
                            "source": src_kind,
                            "validator": "fastapi_param",
                        }
                        if v_kind and v_info[1]:
                            f_entry["constraints"] = v_info[1]
                        param_fields.append(f_entry)

                    if fn_trk["accepted_headers"]:
                        fn_node["metadata"]["acceptedHeaders"] = sorted(fn_trk["accepted_headers"])

                    for http_method, raw_route_path, router_var, dec_guards in route_specs:
                        r_def = router_defs.get(router_var)
                        full_route = join_paths(r_def["prefix"], raw_route_path) if (r_def and r_def["prefix"]) else raw_route_path
                        entry_id = f"entry:{rel_path}:{stmt.lineno}:{http_method}:{full_route}"

                        path_param_names = {f["name"] for f in extract_route_params(full_route)}
                        adjusted_param_fields = []
                        for pf in param_fields:
                            if pf["name"] in path_param_names and pf.get("source") == "query":
                                pf_copy = dict(pf)
                                pf_copy["source"] = "params"
                                pf_copy["required"] = True
                                adjusted_param_fields.append(pf_copy)
                            else:
                                adjusted_param_fields.append(pf)

                        merged_route_fields = merge_fields(extract_route_params(full_route), adjusted_param_fields)
                        entry_meta = {
                            "httpMethod": http_method,
                            "routePath": full_route,
                            "routerVar": router_var,
                        }
                        if input_schema_name:
                            entry_meta["inputSchemaName"] = input_schema_name
                        if merged_route_fields:
                            entry_meta["inputSchemaFields"] = merged_route_fields
                        if fn_trk["accepted_headers"]:
                            entry_meta["acceptedHeaders"] = sorted(fn_trk["accepted_headers"])

                        add_node({
                            "id": entry_id,
                            "label": f"{http_method} {full_route}",
                            "kind": "entry_http",
                            "sourceFile": rel_path,
                            "line": stmt.lineno,
                            "metadata": entry_meta,
                        })
                        edges.append({"source": caller_id, "target": entry_id, "relation": "contains", "confidence": "EXTRACTED"})
                        edges.append({"source": entry_id, "target": fn_id, "relation": "calls", "confidence": "EXTRACTED", "location": f"{rel_path}:{stmt.lineno}"})

                        all_guards = []
                        if r_def and r_def["guards"]:
                            all_guards.extend(r_def["guards"])
                        all_guards.extend(extra_dec_guards)
                        all_guards.extend(dec_guards)
                        all_guards.extend(param_guards)
                        seen_g = set()
                        for g in all_guards:
                            if g and g not in seen_g:
                                seen_g.add(g)
                                mid = ensure_mw(g, stmt.lineno)
                                edges.append({"source": entry_id, "target": mid, "relation": "guarded_by", "confidence": "EXTRACTED", "location": f"{rel_path}:{stmt.lineno}"})
                continue

            if isinstance(stmt, ast.Global):
                for gname in stmt.names:
                    trk["global_decls"].add(gname)
                continue

            if isinstance(stmt, (ast.With, ast.AsyncWith)):
                enters_tx = False
                for item in stmt.items:
                    if is_tx_with_expr(item.context_expr):
                        enters_tx = True
                    # Track async with httpx.AsyncClient(base_url=...) as client:
                    if isinstance(item.context_expr, ast.Call) and isinstance(item.optional_vars, ast.Name):
                        fn_c = dotted_name(item.context_expr.func)
                        if fn_c in ('httpx.Client', 'httpx.AsyncClient'):
                            bu = ""
                            for kw in item.context_expr.keywords:
                                if kw.arg == 'base_url':
                                    bu = str_or_env(kw.value) or ""
                            trk["local_http_clients"][item.optional_vars.id] = bu
                    visit_expr(item.context_expr, caller_id, trk, in_tx)
                if enters_tx:
                    trk["saw_tx_wrapper"] = True
                    trk["io_effects"].add("TX_SCOPE")
                visit_stmts(stmt.body, caller_id, trk, in_tx or enters_tx, enclosing_class)
                continue

            if isinstance(stmt, ast.If):
                visit_expr(stmt.test, caller_id, trk, in_tx)
                visit_stmts(stmt.body, caller_id, trk, in_tx, enclosing_class)
                visit_stmts(stmt.orelse, caller_id, trk, in_tx, enclosing_class)
                continue

            if isinstance(stmt, (ast.For, ast.AsyncFor)):
                visit_expr(stmt.iter, caller_id, trk, in_tx)
                visit_stmts(stmt.body, caller_id, trk, in_tx, enclosing_class)
                visit_stmts(stmt.orelse, caller_id, trk, in_tx, enclosing_class)
                continue

            if isinstance(stmt, ast.While):
                visit_expr(stmt.test, caller_id, trk, in_tx)
                visit_stmts(stmt.body, caller_id, trk, in_tx, enclosing_class)
                visit_stmts(stmt.orelse, caller_id, trk, in_tx, enclosing_class)
                continue

            if isinstance(stmt, ast.Try):
                visit_stmts(stmt.body, caller_id, trk, in_tx, enclosing_class)
                for h in stmt.handlers:
                    visit_stmts(h.body, caller_id, trk, in_tx, enclosing_class)
                visit_stmts(stmt.orelse, caller_id, trk, in_tx, enclosing_class)
                visit_stmts(stmt.finalbody, caller_id, trk, in_tx, enclosing_class)
                continue

            if isinstance(stmt, ast.Assign):
                if len(stmt.targets) == 1 and isinstance(stmt.targets[0], ast.Name) and caller_id != file_id:
                    bind_read_alias_from_rhs(stmt.targets[0].id, stmt.value, stmt.lineno, caller_id, trk, in_tx)
                visit_expr(stmt.value, caller_id, trk, in_tx)
                for t in stmt.targets:
                    visit_expr(t, caller_id, trk, in_tx)
                    if caller_id != file_id:
                        check_assign_mutation(t, stmt.lineno, caller_id, trk, in_tx)
                continue

            if isinstance(stmt, ast.AnnAssign):
                if isinstance(stmt.target, ast.Name) and stmt.value is not None and caller_id != file_id:
                    bind_read_alias_from_rhs(stmt.target.id, stmt.value, stmt.lineno, caller_id, trk, in_tx)
                if stmt.value is not None:
                    visit_expr(stmt.value, caller_id, trk, in_tx)
                if caller_id != file_id and stmt.value is not None:
                    check_assign_mutation(stmt.target, stmt.lineno, caller_id, trk, in_tx)
                continue

            if isinstance(stmt, ast.AugAssign):
                visit_expr(stmt.value, caller_id, trk, in_tx)
                visit_expr(stmt.target, caller_id, trk, in_tx)
                check_assign_mutation(stmt.target, stmt.lineno, caller_id, trk, in_tx)
                continue

            if isinstance(stmt, ast.Delete):
                for t in stmt.targets:
                    visit_expr(t, caller_id, trk, in_tx)
                    check_assign_mutation(t, stmt.lineno, caller_id, trk, in_tx)
                continue

            for child in ast.iter_child_nodes(stmt):
                visit_expr(child, caller_id, trk, in_tx)

    module_trk = new_tracker(False)
    visit_stmts(tree.body, file_id, module_trk, False, None)

    result = {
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
    if re_exports:
        result["reExports"] = re_exports
    if property_types:
        result["propertyTypes"] = property_types
    if schemas:
        result["schemas"] = schemas
    return result

out = [analyze_file(p) for p in sys.argv[2:]]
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
  const rawJson = execFileSync(
    'python3',
    ['-c', PYTHON_AST_EXTRACTOR, STATE_WRITE_SINK_CATEGORY, ...relPaths],
    {
      cwd: workspaceRootReal,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );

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
