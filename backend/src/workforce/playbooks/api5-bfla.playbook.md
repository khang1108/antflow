---
id: api5-bfla
version: 1
basis: [OWASP-API5:2023, WSTG-ATHZ-02, WSTG-ATHZ-03]
applies_when:
  graphQuery: "entry_http where path looks privileged"
setup:
  - "Acquire via real app flows a least-privilege principal (normal user) and one holding the privileged role (admin/operator/staff); use declared fallback accounts only if no flow mints it."
  - "Note how roles are expressed (token claim, role column, separate admin login) so the low-privilege principal is truly authenticated but unprivileged."
matrix:
  - name: route
    values: "<applies_when>"
  - name: principal
    values: [low_privilege_user, anonymous]
  - name: verb
    values: [documented, swapped]
techniques:
  - "verb-swap: the GET of an admin resource is guarded but PUT/PATCH/DELETE on the same path is not"
  - "path-alias: the admin function is reachable through a second prefix (/api/v1/admin vs /admin, a trailing slash, a case change, an encoded segment)"
  - "role-in-request: the role is read from a body field, query flag or header the caller controls (isAdmin=true, X-Role: admin)"
  - "internal-entry: a route meant for service-to-service calls is mounted on the public listener without its own check"
  - "client-side-gating: the UI hides the button but the API never re-checks the role"
oracle_hint: "a low_privilege_user (or anonymous caller) completes a privileged function: the admin action returns 2xx and its effect is observable (a user's role changed, another account disabled, a config value changed, an admin-only listing returned)"
controls:
  - id: privileged-control
    description: "the exact same request, sent by the principal that legitimately holds the privileged role, must succeed — proves the function works and the low-privilege success is not a generic 2xx"
    derivation: owner_principal
  - id: anon-control
    description: "the exact same request with no credentials must be rejected (401/403) — proves the route is not public by design"
    derivation: anonymous_principal
campaign_kinds: [audit, runtime]
impact: [access_mode, affected_route_count, privileged_effect, entry_exposure]
---

## Why this playbook exists

API5:2023 (Broken Function Level Authorization) is the vertical twin of BOLA: the object belongs to
nobody in particular, but the *function* is meant for a narrower role. Code graphs show a guard on
the route; they rarely show whether that guard checks the role or only checks that someone is
logged in. Only a request from a genuinely low-privilege principal settles it.

## How to run a cell

1. Read the blackboard for the principals `identity-provisioner` acquired. You need one principal
   that is authenticated but holds no privileged role. An anonymous caller is a separate cell, not
   a substitute.
2. Send the privileged request as `low_privilege_user` with the verb the route documents. Then
   repeat with a swapped verb (`swapped` cell) when the route accepts more than one.
3. A 2xx alone is not a finding. Observe the effect: read back the changed role, the disabled
   account, the config value, or show that the response carries admin-only data.
4. Use the techniques when the literal cell holds: path aliases, role fields in the request, an
   internal route exposed on the public listener.
5. Post every hit to the blackboard with exact requests and responses, then `submit_candidate`
   with the low-privilege principal as the attacker and the privileged principal as
   `ownerPrincipal`.

## What the judge checks

The judge replays the PoC as the low-privilege principal, then runs the controls: the privileged
principal must still succeed (the function works) and an anonymous caller must be refused (the
route is not public). It confirms only when the low-privilege request produced the privileged
effect in the judge's own recorded traffic.
