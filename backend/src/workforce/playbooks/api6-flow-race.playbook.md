---
id: api6-flow-race
version: 1
basis: [OWASP-API6:2023, CWE-362, WSTG-BUSL-09]
applies_when:
  graphQuery: "entry_http where method is mutating and reaches state write and guards non-empty"
setup:
  - "Act as the principal that owns the stateful object (e.g. a wallet with a known starting balance)."
  - "Pick an amount so that ONE request is allowed but TWO together exceed the limit (e.g. withdraw 60 from a balance of 100)."
matrix:
  - name: route
    values: "<applies_when>"
  - name: overlap
    values: [same_route_x2, same_route_x5, cross_route_pair]
techniques:
  - "double-spend: the same debit fired as parallel copies, each reads the pre-write balance, so the limit check passes twice"
  - "cross-route: a debit on one route raced against a credit or refund on another route that writes the same store"
  - "lost-update: two writes race and the loser clobbers the winner, so the final state matches neither request"
  - "limit-bypass: a per-object cap (one refund, one coupon, one claim) enforced by read-then-write rather than atomically"
oracle_hint: "two or more parallel copies all succeed (2xx with a resulting state in the body) where, sent one at a time, the later copies are refused (e.g. insufficient_funds, already_refunded)"
controls:
  - id: sequential-control
    description: "the same copies sent one at a time (no overlap) must NOT trigger the impact — proves the bug is the race, not a missing limit check that fails even without concurrency"
    derivation: sequential_replay
impact: [money_movement, invariant_broken, affected_route_count]
---

## Why this playbook exists

API6:2023 (unrestricted access to sensitive business flows) and CWE-362 race conditions are the
canonical fintech bug class: a balance, refund or quota check is written as read → (await) → write,
so parallel requests all pass the check against the same stale value. Every request is
individually authorized and individually valid. Only the overlap is wrong, which is why no
per-request scanner sees it.

The code graph matches routes that mutate (POST/PUT/PATCH/DELETE), reach a `writes_state` edge
through their call chain, and sit behind a guard. A guard plus a state write is exactly the shape of
"authorized user, real money, shared store".

## How to run a cell

1. Read the inventory on the blackboard: which principal owns which stateful object, and its
   starting value (the manifest's `ownedObjects` lists seeded balances).
2. Choose an amount that one request may spend but two may not.
3. Send the request with `concurrency` ≥ 2 in ONE sandbox_http_probe call (each call boots a fresh
   app, so the starting state is always the seeded one).
4. Signal: more copies return 2xx than the limit allows, or the resulting balance in the response
   body is inconsistent with the number of successful copies.
5. For `cross_route_pair`, put the two different requests in the same `parallelGroup` so they
   overlap.

## What the Arbiter checks (never trust Red's own verdict)

The Arbiter re-runs the exploit on a fresh instance and then derives the sequential-replay control
itself: the same copies, same order, sent one at a time. A real race triggers the impact only with
overlap. If the impact still triggers sequentially, the bug is a missing limit check (a different
finding, and this candidate is rejected). A response-only oracle must read a body field such as
`$.balance`; a status-only check is rejected.
