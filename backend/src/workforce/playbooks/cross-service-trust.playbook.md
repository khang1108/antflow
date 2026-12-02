---
id: cross-service-trust
version: 1
basis: [OWASP-API1:2023, OWASP-API5:2023, WSTG-ATHZ-02]
campaign_kinds: [audit, advisory]
applies_when:
  graphQuery: "cross_service_path where any"
setup:
  - "Hold at least two principals of the producer (the public-facing member), acquired on that member (recipe `service`)."
  - "Read the path's producer entry and consumer sink in both repositories (read_file_slice with `service`) before sending anything."
matrix:
  - name: path
    values: "<applies_when>"
  - name: entry
    values: [via_producer, direct_to_consumer]
  - name: principal
    values: [owner, other_user, anonymous]
techniques:
  - "identity-forwarding: the producer forwards a caller id in a header or body field the consumer trusts without re-checking it"
  - "producer-check-bypass: the producer authorizes one field, but forwards another the caller controls (object id, amount, tenant)"
  - "direct-to-consumer (assume breach): call the consumer's internal route as if from the producer, with a forged forwarded identity"
  - "confused-deputy: the producer calls the consumer with its own service credential on behalf of any caller"
  - "observe-the-peer: send to the producer, then read the consumer's observations (or a GET on the consumer) to see the effect land"
oracle_hint: "the consumer shows an effect the producer's authorization should have prevented: another principal's object changed or returned, an amount or tenant the caller does not own accepted, or an internal route acting on a forged forwarded identity"
control_mode: adaptive
controls:
  - id: owner-control
    description: "the same requests as the principal entitled to the object must still succeed with the same effect: the impact is someone else's object"
    derivation: owner_principal
  - id: anon-control
    description: "the same requests with no credentials must not trigger the impact: the path is not intentionally public"
    derivation: anonymous_principal
  - id: benign-control
    description: "the same requests with every caller-controlled value replaced by an inert constant must NOT trigger the impact: the forged value causes it"
    derivation: benign_replay
impact: [access_mode, affected_route_count, exposed_field_classes]
---

## Why this playbook exists

In a system of services, authorization is often checked once, at the edge, and every service
behind it trusts what the edge forwards: a user id header, a tenant field, an amount it already
"validated". The fleet graph finds these paths statically (an attack path from a producer entry
to a consumer sink, or a trust gap: forwarded identity the consumer accepts unguarded). Static
evidence is not a finding; this playbook turns each path into requests that show the effect.

## How to run a cell

1. `entry=via_producer`: send to the producer member (`service` = producer). Vary only what the
   caller controls; read the probe's `observations` for the consumer's reaction, then read the
   consumer's state (a GET with `service` = consumer) to confirm the effect.
2. `entry=direct_to_consumer`: assume an attacker already inside the network. Send straight to
   the consumer (`service` = consumer) the request the producer would send, with the forwarded
   identity set to someone else. Every member may be attacked directly; the finding records that
   its entry was internal.
3. `principal`: act as the object's owner, as another principal, or anonymously.
4. Record each cell with record_cell_result. A cell is only evidenced by traffic to the member
   its entry names.

## What is a candidate

The consumer did something the producer's authorization should have prevented, and the
controls hold: the owner can do it legitimately, an anonymous caller cannot, and inert values do
not trigger it. Submit with `service` = the member the exploit enters through.
