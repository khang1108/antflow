# Native Security Graphify (`code-graph/`)

Deterministic, AST-only knowledge-graph engine over a Registered Product
Target's source tree. Produces a Zod-validated `CodeGraphArtifact`
(`godNodes`, `attackPaths`, `sharedStateContention`, `surprisingConnections`,
`diffBlastRadiusFiles`) that downstream security `DigitalWorker`s
(Recon, Red-Team, Advisory) query instead of re-reading raw files. See
`docs/[SPEC] - General.md` section 6.3 (schema in `backend/src/contracts/types.ts`) for the canonical schema.

## Pipeline

```
detect()  →  extract (TS/JS | Python)  →  mergeAndEnrichExtractions()  →  analyze helpers  →  codeGraphArtifactSchema.parse()
```

| Module | Entry point(s) | Input → Output |
|---|---|---|
| `detect/detect.ts` | `detectRepositoryFiles(options)` | workspace root → classified `DetectedRepoFile[]`, path-contained and sensitive-file-filtered, optionally `diff_scoped` to `git diff` output |
| `detect/envResolver.ts` | `loadSandboxEnv`, `resolveEnvPlaceholders` | contained `.env.sandbox` → redacted env map used to resolve `process.env.X` / `os.getenv` in extractors |
| `extract/extractTs.ts` | `extractTypeScriptFile(absolutePath, relativePath)` | one TS/JS file → `FileExtraction` (uses `ts.createSourceFile`, no LLM) |
| `extract/extractPy.ts` | `extractPythonFiles(workspaceRootReal, pyFiles)` | all Python files, one `python3 -c` subprocess, `ast` stdlib → `FileExtraction[]` |
| `analyze/securityEnricher.ts` | `mergeAndEnrichExtractions(extractions)` | per-file extractions → one global `{ nodes, edges }`: resolves cross-file calls, propagates router `guarded_by` middleware chains through mounts, prunes degree-0 helper nodes |
| `analyze/analyze.ts` | `computeSharedStateContention`, `computeAttackPaths`, `computeGodNodes`, `computeSurprisingConnections`, `computeDiffBlastRadius` | merged graph → the five analysis sections of the artifact |
| `analyze/dependencyReachability.ts` | `findDependencyReachability(graph, filter)` | graph + package filter → entrypoint-to-dependency reachable paths |
| `views/graphProjection.ts` | security-lens projections | graph → bounded UI projections (`<= 150` nodes / `<= 300` edges) and redacted code peek |
| `views/astContext.ts` | `extractAstCompoundContext` | graph + file → symbol skeleton / sibling handler context for agents |
| `fleetGraph.ts` | `buildFleetKnowledgeGraph`, `canonicalizeChannelMatchKey` | per-target graphs → cross-repo `FleetKnowledgeGraph` (APIGraph L1) |
| `build.ts` | `buildSecurityCodeGraph(options)` | orchestrates detect → extract → enrich → analyze → `codeGraphArtifactSchema.parse()` |
| `query.ts` | `querySecurityCodeGraph(graph, input, { fleet })` | all `query_code_graph` modes (`overview`, `attack_paths`, `middleware_chain`, `trace_call_chain`, `inspect_route_contract`, `find_shared_io`, `fleet_*`, …) |
| `report.ts` | `renderCodeGraphReport(graph)` | graph → markdown summary |
| `index.ts` | — | public barrel; import from `engine/code-graph` (or `engine/code-graph/types`) outside this module |
| `types.ts` | — | `DetectedRepoFile`, `RawCodeGraphNode`, `RawCodeGraphEdge`, `FileExtraction`, `SecurityCodeGraph`, query types |

## Node/edge model

- **Nodes**: `file`, `class`, `function` (methods labeled `.name()`), `entry_http`,
  `middleware`, `state_store`, `sink`.
- **Edges**: `contains`, `calls`, `imports`, `mounts`, `guarded_by`,
  `reads_state`, `writes_state`, `reaches_sink`.
- **Confidence**: `EXTRACTED` (explicit in source: an import, a direct call) or
  `INFERRED` (resolved by the merge step — e.g. the only matching candidate
  across files). There is no `AMBIGUOUS` tier and no `confidence_score` float;
  the security analyses only need a binary "stated vs. deduced" signal, not a
  continuous confidence.

## Why this module exists instead of a general-purpose tool

This engine was built after studying [Graphify](https://github.com/Graphify-Labs/graphify)
(vendored read-only for reference under `third_party/graphify/`, not a
runtime dependency) — the `EXTRACTED`/`INFERRED` confidence vocabulary and the
`god_nodes`/`surprising_connections` naming are a direct, deliberate
inheritance from it. Graphify is a general-purpose, multi-format (code +
docs + PDFs + images + video) knowledge-graph tool with an LLM semantic pass,
Leiden/Louvain community detection, and a CLI/MCP/watch-mode product surface.
This module intentionally does **not** inherit those:

- **No LLM in the extraction path.** The graph must be a trustworthy ground
  truth that the Dual Execution Oracle and human approver can rely on;
  Graphify itself keeps code extraction LLM-free for the same reason (its LLM
  pass is reserved for docs/PDF/image content this module never sees).
- **No community detection (Leiden/Louvain).** The `codeGraphArtifactSchema`
  contract has no "communities" field — the goal is proving one concrete
  attack path per finding, not mapping overall codebase architecture.
- **TS/JS + Python only.** The Registered Product Targets this runs against
  (`finledger-pay`, `docflow-vault-py`, ...) only use these two languages;
  there is no feature ID allocated for additional language extractors.
- **No URL fetching, CLI, MCP server, or watch mode.** This runs as an
  in-process library called from a `WorkSession`, inside a sandboxed
  container that never reaches the network for this purpose; AntFlow already
  owns the long-running process/route/SSE surface this would otherwise
  duplicate.

## Known follow-ups (tracked, not yet done)

- ID construction is ad hoc per extractor (string concatenation in
  `extractTs.ts`/`extractPy.ts`) rather than going through one shared
  normalization helper. This is the same bug class the `this.`/`self.`
  qualifier-resolution fix addressed (store root mis-parsed as `this`); a
  single `makeId()` helper (as Graphify's `ids.py` centralizes it) would
  prevent the next divergence instead of fixing it after the fact.
- `FileExtraction` output is not validated before `mergeAndEnrichExtractions`
  consumes it — only the final `CodeGraphArtifact` is Zod-validated. A
  malformed per-file extraction currently fails late (or silently merges).
- `diffBlastRadiusFiles` is file-level only. A `graph_diff`-style comparison
  of two full artifacts (old vs. new commit) would show which attack paths /
  shared-state contentions were introduced or resolved, not just which files
  changed.

## Testing

```bash
cd backend && npx vitest run src/engine/code-graph/codeGraph.test.ts
```

One test file covers both languages end-to-end against synthetic fixtures
(temp dirs created per test), plus targeted regression tests for the
qualifier-resolution and god-node-filter fixes above.
