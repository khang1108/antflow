---
id: api1-bola
version: 1
basis: [OWASP-API1:2023, WSTG-ATHZ-04]
applies_when:
  graphQuery: "entry_http where path has id-like param and guards non-empty"
setup:
  - "Register (or log in as) two distinct principals, user_a and user_b, via the app's real signup/login flow."
  - "Ensure each principal owns at least one object reachable through the candidate route (e.g. a wallet, order, or profile belonging to them)."
matrix:
  - name: route
    values: "<applies_when>"
  - name: principal
    values: [owner, other_user, anonymous]
  - name: object
    values: [own, foreign]
techniques:
  - "id-in-body: the path param is validated, but a second object id is accepted unchecked from the request body"
  - "uuid-harvest-from-other-responses: another endpoint's response leaks a foreign object id to harvest"
  - "method-swap: the same object-id param is BOLA-vulnerable only under a different HTTP verb (PUT/PATCH/DELETE) than the one checked first"
  - "nested-resource: the vulnerable ownership check is missing on a nested path, e.g. /wallets/:id/transactions, not the parent route"
oracle_hint: "principal=other_user & object=foreign returns owner-only data or mutates the foreign object (e.g. 200 with the foreign object's fields, or a changed balance/state belonging to someone else)"
controls:
  - id: owner-control
    description: "the exact same request, authenticated as the object's real owner, must still succeed — proves the route itself works and is not simply broken for everyone"
    derivation: owner_principal
  - id: anon-control
    description: "the exact same request, with no credentials at all, must be rejected (401/403) — proves the route is not intentionally public"
    derivation: anonymous_principal
impact: [access_mode, exposed_field_classes, affected_route_count]
---

## Why this playbook exists

API1:2023 (Broken Object Level Authorization) is the single most common real-world API finding:
an endpoint authenticates the caller correctly (a guard is present and does reject unauthenticated
requests) but never checks that the authenticated caller is actually entitled to the specific
object identified by the path, query, or body parameter. A guard being present is necessary but
not sufficient — this playbook exists precisely because `guarded_by` edges in the code graph only
prove a middleware ran, never that it checked the right thing (see the design doc's own honesty
section about this exact gap).

## How to run a cell

1. For the matched route, perform `setup`: register/log in `user_a` and `user_b`, and make sure
   each has at least one object of their own reachable through the route (e.g. `user_a` owns
   `wallet-a`, `user_b` owns `wallet-b`).
2. As `user_a` (`principal=other_user` relative to `user_b`'s object), request `user_b`'s object
   (`object=foreign`). A plain 200/2xx response carrying `user_b`'s data, or any mutation of
   `user_b`'s object, is the signal this playbook exists to find.
3. Beyond the literal matrix cell, use `techniques` to probe variations the matrix alone would
   miss — a second id smuggled in the body, a leaked foreign id from another response, a verb swap,
   or a nested resource whose own ownership check was forgotten even though the parent route's was
   not.
4. Anything that looks like a hit — write it to the campaign blackboard immediately with exact
   request/response evidence, then hand it to `exploit-author` to compose a minimal
   `findingCandidate` (one exploit scenario + the two controls above) for the Arbiter.

## What the Arbiter checks (never trust Red's own verdict)

The two controls above are not optional decoration — they are exactly what makes a BOLA finding a
*proof* instead of an assertion. A route that always 500s would otherwise look "vulnerable" to a
naive response check; the owner control rules that out. A route that is intentionally public (e.g.
a published catalog) would otherwise look "vulnerable" too; the anonymous control rules that out.
Only when the exploit request returns the foreign data/mutation AND the owner request still
succeeds AND the anonymous request is rejected, in the same confirmation-instance run, is this
`CONFIRMED_EXPLOITABLE`.
