---
id: hypothesis-verify
version: 1
basis: [WSTG, CWE]
campaign_kinds: [runtime]
applies_when:
  graphQuery: "entry_http where on hypothesis path"
setup:
  - "The triggering incident carries a code-level hypothesis (Triage from runtime traffic): a CWE, an attack vector and the files involved."
matrix:
  - name: route
    values: "<applies_when>"
  - name: payload
    values: [as_observed, minimal_variant]
techniques:
  - "as-observed: replay the shape of the suspicious traffic the hypothesis came from, through the same route"
  - "minimal-variant: the smallest input that still satisfies the attack vector, to separate the real trigger from noise"
  - "precondition-setup: an earlier request creates the state the vulnerable code needs"
oracle_hint: "the attack vector in the hypothesis produces an observable effect: data from another tenant, a changed state, an injected value in a response"
controls:
  - id: benign-control
    description: "the same requests with every caller-controlled value replaced by an inert constant must NOT trigger the impact — proves the payload, not the route, causes it"
    derivation: benign_replay
impact: [affected_route_count, exposed_field_classes]
---

## Why this playbook exists

Flow C turns anomalous runtime traffic into a code-level hypothesis. This playbook decides whether
that hypothesis is a real, reproducible vulnerability in a fresh copy of the service, or noise.

## How to run a cell

1. Read the hypothesis in your task (CWE, attack vector, files) and the handler code it names.
2. Send the attack through the matched route in ONE sandbox_http_probe call.
3. If it does not reproduce, record what you tried and why it held on the blackboard.

## What the Arbiter checks

Same as advisory-verify: the impact must appear with the payload and disappear under the
Arbiter-derived benign replay.
