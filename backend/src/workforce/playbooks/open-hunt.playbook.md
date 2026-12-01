---
id: open-hunt
version: 1
basis: [CWE, OWASP-ASVS, WSTG]
campaign_kinds: [audit]
applies_when:
  graphQuery: "entry_http where any"
setup:
  - "threat-modeler reads the code graph and registers hypotheses of any weakness class; each one is a cell below."
  - "Act as the principals the campaign registered (identity-provisioner), or anonymously for public routes."
matrix: []
techniques:
  - "follow-the-input: trace the cell's input from the route to the sink named in the rationale before sending anything"
  - "minimal-trigger: the smallest request that reaches the sink with the dangerous value, then one that shows the effect"
  - "precondition-setup: an earlier request in the same probe creates the state the vulnerable code needs"
  - "observable-effect: make the impact readable in a response body or header, or by a GET that reads the changed state"
oracle_hint: "the hypothesis's effect is observable: data the caller must not get, a state change the caller must not cause, an injected value echoed or executed, a file or URL the app must not touch"
control_mode: adaptive
controls:
  - id: benign-control
    description: "the same requests with every caller-controlled value replaced by an inert constant must NOT trigger the impact: the payload causes it, not the route"
    derivation: benign_replay
  - id: owner-control
    description: "the same requests as the principal entitled to the object or action must still succeed with the same effect: the impact is someone else's object"
    derivation: owner_principal
  - id: anon-control
    description: "the same requests with no credentials must not trigger the impact: the route is not intentionally public"
    derivation: anonymous_principal
  - id: sequential-control
    description: "the same copies sent one at a time must not trigger the impact: the overlap causes it"
    derivation: sequential_replay
impact: [affected_route_count, exposed_field_classes, access_mode]
---

## Why this playbook exists

The fixed playbooks (BOLA, races) are a coverage floor, not the hunt. Real services break in ways
no fixed list anticipates: path traversal in an export route, SSRF in a webhook tester, an
injected sort key, a mass-assigned role, a signature that is checked over the wrong bytes. This
playbook covers whatever the threat model of THIS target says, cell by cell.

## How to run a cell

1. Each cell is one hypothesis: a route, a CWE, a rationale (source → sink), the files involved.
   Read those files first and confirm the path the rationale claims.
2. Send the trigger through the route in ONE sandbox_http_probe call (each call boots a fresh app
   unless the campaign has an exploration instance), setup requests first, the read-back last.
3. A hit: write it to the blackboard (kind `probe_result`) and submit a candidate whose impact
   check reads a body field or header that only the exploit can produce.
4. No hit: record the cell `probed_negative` with what you sent and the code that stopped it, or
   `blocked` if authentication stopped every request, or `not_applicable` if the code does not do
   what the rationale says (name the line).

## What the Arbiter checks

Controls are adaptive: the harness runs every listed control that changes what your exploit sends,
and refuses the candidate unless at least one of them can show causation (payload, identity or
concurrency). An exploit with no payload, no second principal and no parallel copies cannot be
told apart from normal use and is not accepted.
