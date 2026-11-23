### 1. GET /workers — 8 roles provisioned at sign-up (Red Team Operator was suspended from the UI just before)
```
  Arbiter | active | wrk_62543863…
  Blue Team Engineer | active | wrk_cc4bcd53…
  Containment Officer | active | wrk_fcaab690…
  Recon & Threat Modeler | active | wrk_dbe74f3f…
  Red Team Operator | suspended | wrk_9a3dc996…
  Security Gatekeeper | active | wrk_178cde53…
  Threat Intel Analyst | active | wrk_cb92c286…
  Triage & Hunt Analyst | active | wrk_449c8c4a…
  total: 8
```

### 2. POST /workers (ad-hoc worker creation) is gone
```
  POST /workers -> HTTP 404
  DELETE /workers/:id -> HTTP 404
```

### 3. Core role title is locked (PATCH roleTitle rejected)
```
  {"error":{"code":"CONFLICT","message":"Core worker role title 'Red Team Operator' cannot be changed","correlationId":"corr_1068db2b-c2f0-4165-91fa-b70f440cd8ec"}}
    -> HTTP 409
```

### 4. Self-heal: retire Threat Intel Analyst, then GET /workers re-seeds it; suspended Red Team stays suspended, no duplicate
```
  POST /workers/<threat-intel>/lifecycle {retired} -> HTTP 200
  GET /workers afterwards:
  Arbiter | active | wrk_62543863…
  Blue Team Engineer | active | wrk_cc4bcd53…
  Containment Officer | active | wrk_fcaab690…
  Recon & Threat Modeler | active | wrk_dbe74f3f…
  Red Team Operator | suspended | wrk_9a3dc996…
  Security Gatekeeper | active | wrk_178cde53…
  Threat Intel Analyst | active | wrk_0191d378…
  Threat Intel Analyst | retired | wrk_cb92c286…
  Triage & Hunt Analyst | active | wrk_449c8c4a…
  Red Team Operator rows: 1
```

### 5. Audit trail (audit_events, this demo org)
```
  01:32:55 | auth.sign_up | human_principal | success | -
  01:32:55 | worker.created | digital_worker | success | wrk_dbe74f3f
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_dbe74f3f
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_dbe74f3f
  01:32:55 | worker.created | digital_worker | success | wrk_9a3dc996
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_9a3dc996
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_9a3dc996
  01:32:55 | worker.created | digital_worker | success | wrk_cc4bcd53
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_cc4bcd53
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_cc4bcd53
  01:32:55 | worker.created | digital_worker | success | wrk_178cde53
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_178cde53
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_178cde53
  01:32:55 | worker.created | digital_worker | success | wrk_cb92c286
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_cb92c286
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_cb92c286
  01:32:55 | worker.created | digital_worker | success | wrk_fcaab690
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_fcaab690
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_fcaab690
  01:32:55 | worker.created | digital_worker | success | wrk_449c8c4a
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_449c8c4a
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_449c8c4a
  01:32:55 | worker.created | digital_worker | success | wrk_62543863
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_62543863
  01:32:55 | worker.lifecycle_changed | digital_worker | success | wrk_62543863
  01:34:11 | worker.grants_issued | digital_worker | success | wrk_9a3dc996
  01:34:24 | worker.lifecycle_changed | digital_worker | success | wrk_9a3dc996
  01:34:56 | auth.sign_in | auth_session | success | -
  01:34:59 | auth.sign_in | auth_session | success | -
  01:34:59 | worker.lifecycle_changed | digital_worker | success | wrk_cb92c286
  01:34:59 | worker.created | digital_worker | success | wrk_0191d378
  01:34:59 | worker.lifecycle_changed | digital_worker | success | wrk_0191d378
  01:34:59 | worker.lifecycle_changed | digital_worker | success | wrk_0191d378
```
