---
id: prototype-pollution
label: "Prototype Pollution"
description: "How to prove (not just suspect) a prototype-pollution CVE in a Node/TypeScript service, and how to write an impact check that stays honest across Red/Blue rounds."
---

# Skill Pack: Prototype Pollution

How to prove (not just suspect) a prototype-pollution CVE in a Node/TypeScript service,
and how to write an impact check that stays honest across Red/Blue rounds.

**Where it bites.** Recursive merge / clone / `defaultsDeep` / `set`-by-path helpers called
on attacker-controlled JSON. A body such as `{"__proto__": {"polluted": true}}` or
`{"constructor": {"prototype": {"polluted": true}}}` writes onto `Object.prototype`, so every
plain object in the process inherits the key. The vulnerable call is usually inside a
"preferences", "settings" or "profile update" route behind `requireAuth` — reachable by any
logged-in user.

**Writing the exploit.**
- Send the pollution payload with `submit_variants` as ordinary HTTP requests (`POST`/`PATCH`
  with a JSON body). Use the exact route and guards `query_code_graph` returned for the
  `dependency_reachability` path; satisfy those guards first (e.g. obtain a token through the
  app's own login route in an earlier request).
- **Send the payload as a raw string body.** The model SDK rejects tool-call JSON that contains a
  `__proto__` or `constructor.prototype` key, so a structured `body` object carrying them never
  reaches the app. Pass `body` as a JSON *string* instead, e.g.
  `"body": "{\"__proto__\":{\"isAdmin\":true}}"` with a `content-type: application/json` header.
- Pollution is process-wide and persistent until restart, so the impact shows up on a
  *different* request than the one that delivered the payload.

**Writing the impact check (round 0 only, then frozen).**
- It is a read-only list of `GET` probes with a `jsonPath` assertion — it observes state, it
  never changes it. Never probe a route you had to pollute to reach.
- Pick an observable that is `false` on the clean app and `true` only after pollution: a route
  that echoes a field read off a fresh object (e.g. `GET /me/limits` returning
  `{"isAdmin": true}` when `Object.prototype.isAdmin` is set). Read the handler with
  `read_file_slice` to find a field the app derives from a plain object literal.
- Do not assert on the response to the payload itself (`200 OK` proves nothing). Assert on
  the downstream effect.
- Keep the check minimal: one or two probes. It is hashed and frozen at first confirmation;
  every later variant and the Blue patch are scored by exactly this check.

**Variants (rounds 1–3).** Same sink, different delivery: `constructor.prototype` instead of
`__proto__`, nested depth, array indices, JSON key order, alternate route reaching the same
helper, URL-encoded or duplicated keys. A patch that only blacklists the literal string
`__proto__` fails on these — that is the point.

**Never.** Probe or request anything outside `127.0.0.1`; edit the impact check after it is
frozen; claim exploitation without the clean-false / exploited-true flip.
