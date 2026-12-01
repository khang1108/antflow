---
id: owasp-deep
label: "OWASP Deep"
description: "Vulnerability classes that `query_code_graph`'s `ENTRY -> GUARD -> SINK` traversal and `sharedStateContention` surface but a plain static scanner usually misses because each one needs multi-step reasoning across more than one file or reque…"
---

# Skill Pack: OWASP Deep

Vulnerability classes that `query_code_graph`'s `ENTRY -> GUARD -> SINK` traversal
and `sharedStateContention` surface but a plain static scanner usually misses
because each one needs multi-step reasoning across more than one file or request:

- **Multi-step Auth / JWT Confusion.** A token issued for one purpose (refresh,
  password-reset, service-to-service) gets accepted on an endpoint that expects
  a different token type or audience, because the two verification paths share
  a decoder but not a claims check.
- **Multi-Tenant BOLA (`CWE-639` / `OWASP API1`).** An endpoint authenticates the
  caller but trusts a tenant/org identifier the request itself supplies (query
  param, body field) instead of deriving it from the authenticated principal.
  Look for `requireAuth`-guarded routes that still read `req.query.orgId` or
  similar into a DB lookup.
- **Chained SSRF.** The vulnerable sink isn't the first network call — it's a
  second fetch inside a webhook/callback/retry handler that reuses a
  user-influenced URL from step one without re-validating it.
- **Archive Zip-Slip.** Any code path that extracts an uploaded archive and
  joins entry names onto a filesystem path without resolving `..`/absolute
  paths (`path.join` is not a containment check — `resolveContainedPath`-style
  resolution is).
- **Prototype Pollution.** Recursive merge/clone/`extend` helpers invoked on
  untrusted JSON (`__proto__`, `constructor.prototype` keys) that later
  influences an `if (obj.isAdmin)`-style check elsewhere.
- **Async Ledger / Saga Race.** Two independent endpoints read-then-write the
  same balance/counter/state without a lock keyed on the same identifier —
  `sharedStateContention` is the Security Graphify signal for this; confirm
  exploitability with a `Promise.all` double-call PoC, don't just trust the
  static signal.

When writing a `ThreatModelArtifact` hypothesis from this pack, cite the exact
file/line pair the graph gave you — a hypothesis without a real path/line is
not admissible.
