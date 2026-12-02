---
id: api3-bopla
version: 1
basis: [OWASP-API3:2023, WSTG-INPV-20, CWE-915, CWE-213]
applies_when:
  graphQuery: "entry_http where method is mutating and reaches state write"
setup:
  - "Acquire one ordinary principal through the app's real flows and create (or locate) an object it owns that the route updates."
  - "Read the object back once to learn its properties: client-settable vs server-owned (owner id, role, balance, status, price, verified flags)."
matrix:
  - name: route
    values: "<applies_when>"
  - name: property
    values: [server_owned_write, sensitive_read]
techniques:
  - "mass-assignment: send a server-owned property in the body (role, isAdmin, ownerId, balance, status, price, emailVerified) next to the fields the client may set"
  - "nested-assignment: the server-owned property hides inside a nested object or array the framework merges wholesale"
  - "type-confusion: send the property as a different type (string vs number, array vs scalar) to slip past a partial allow-list"
  - "excessive-exposure: the response of a write (or its read-back) returns properties the caller must not see (password hash, other users' PII, internal flags, tokens)"
  - "alternate-route: the allow-list exists on one update route but not on a sibling (PUT vs PATCH, bulk vs single)"
oracle_hint: "property=server_owned_write: after the request, reading the object back shows the server-owned property changed to the attacker's value. property=sensitive_read: the response carries a sensitive property class the caller is not entitled to (credentials, tokens, another person's PII)."
controls:
  - id: benign-control
    description: "the same request without the injected property (only client-settable fields) must succeed and leave the server-owned property unchanged — proves the route works and that the change came from the injected property"
    derivation: benign_replay
  - id: anon-control
    description: "the same request with no credentials must be rejected — proves the write is not an intentionally public endpoint"
    derivation: anonymous_principal
campaign_kinds: [audit, runtime]
impact: [exposed_field_classes, privileged_effect, affected_route_count, entry_exposure]
---

## Why this playbook exists

API3:2023 (Broken Object Property Level Authorization) merges two old classes: mass assignment
(the caller writes a property it must not control) and excessive data exposure (the API returns a
property the caller must not see). Both pass every route-level check, because the route is the
right one and the caller owns the object. The flaw is one level deeper, in which properties are
bound and serialized.

## How to run a cell

1. Learn the object's shape from a legitimate read. List properties the server must own.
2. `server_owned_write`: send the legitimate update plus one server-owned property. Read the
   object back in the same probe call and check whether the property took the injected value.
3. `sensitive_read`: inspect the write response and the read-back for property classes the caller
   is not entitled to (credentials, tokens, another person's PII, internal flags).
4. Use the techniques when the literal cell holds: nesting, type confusion, a sibling route.
5. Post hits to the blackboard and `submit_candidate` with an impact check that reads the
   property, never just a status code.

## What the judge checks

The judge replays the PoC, then the benign request without the injected property: the
server-owned property must stay unchanged on the benign run and change only on the PoC. For an
exposure, it checks the returned property class against the caller's entitlement. A route that
ignores the injected property, or a property that is public by design, is rejected.
