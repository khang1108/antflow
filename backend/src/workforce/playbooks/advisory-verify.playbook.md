---
id: advisory-verify
version: 1
basis: [OSV, CVE, OpenVEX]
campaign_kinds: [advisory]
applies_when:
  graphQuery: "entry_http where on advisory path"
setup:
  - "Steps 1-2 of the advisory chain already ran: the package is installed and the vulnerable symbol is reachable from these routes."
  - "Step 3 already ran: use the advisory-analyst's trigger assessment and the fix-commit evidence in the campaign brief."
matrix:
  - name: route
    values: "<applies_when>"
  - name: payload
    values: [as_described, encoding_variant]
techniques:
  - "as-described: the exact input shape the advisory or its fix names, delivered through the app's own route"
  - "encoding-variant: the same trigger in a second encoding (JSON vs form, nested vs flat, URL-encoded) the route also accepts"
  - "precondition-setup: an earlier request creates the state the vulnerable call needs, then the trigger request"
oracle_hint: "the vulnerable behavior is observable through the app: a polluted property appears in a later response, an injected value changes a query result, a request reaches a host or file it should not"
controls:
  - id: benign-control
    description: "the same requests with every caller-controlled value replaced by an inert constant must NOT trigger the impact — proves the payload, not the route, causes it"
    derivation: benign_replay
impact: [vex_status, affected_route_count, exposed_field_classes]
---

## Why this playbook exists

Design §6: never "here is an OSV, find the bug". Steps 1 (installed?) and 2 (called?) ran before
this campaign started, deterministically, and their evidence is the incident's exposure report.
This playbook is steps 3 and 4: can input from the app's own entrypoint satisfy the trigger
condition, and does it produce an observable impact?

## How to run a cell

1. The campaign brief carries the advisory-analyst's trigger assessment (which argument of which
   symbol must hold what shape, and the likely carrier), derived from the upstream fix diff when
   one exists. Use it; do not re-derive it from the advisory text.
2. For each matched route, read the handler and find how request input flows into the vulnerable
   call (query_code_graph, read_file_slice).
3. Send the trigger through the route in ONE sandbox_http_probe call (the exploration instance keeps state between calls),
   with any setup request first.
4. If the trigger cannot be delivered (the route sanitizes the value, the argument is constant),
   record that on the blackboard as "reachable but not triggerable", with the code location. That
   is a valid result for this playbook.

## What the Arbiter checks (never trust Red's own verdict)

The Arbiter re-runs the exploit on a fresh instance and derives the benign-replay control itself:
same route, same principal, payload values replaced. The impact must appear with the payload and
disappear without it.
