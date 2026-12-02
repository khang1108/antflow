---
id: api2-broken-auth
version: 1
basis: [OWASP-API2:2023, WSTG-ATHN-03, WSTG-ATHN-04, WSTG-ATHN-09, WSTG-SESS-10]
applies_when:
  graphQuery: "entry_http where path looks like auth flow"
setup:
  - "Acquire one principal via the real signup/login flow; keep the request that minted its credential (token, cookie, reset code) as the legitimate baseline."
  - "Read the auth code for what the flow relies on (JWT key source, OTP length, reset-token format, refresh rotation); never print a secret value."
matrix:
  - name: route
    values: "<applies_when>"
  - name: weakness
    values: [credential_forgery, verification_bypass, unlimited_attempts]
techniques:
  - "jwt-alg-none / alg confusion: a token signed with `none`, or an HS256 token signed with the public key, is accepted"
  - "unverified-claims: the server decodes the token but never verifies its signature or expiry"
  - "otp-reset-bruteforce: a short OTP or reset code with no attempt limit or lockout"
  - "reset-token-reuse: a password-reset or magic-link token works more than once, or for another account"
  - "refresh-without-rotation: a revoked or already-used refresh token still mints access tokens"
  - "user-enumeration-to-takeover: the flow leaks which accounts exist and accepts a weak default"
oracle_hint: "the attacker obtains an authenticated session for a principal it does not control: a forged or replayed credential returns that principal's data, or an unlimited burst of guesses ends in a successful login or reset. For `unlimited_attempts`, the PoC must show the burst succeeded or at least that N attempts were all evaluated without lockout or rate limit."
controls:
  - id: valid-credential-control
    description: "the legitimate flow with the real credential must succeed — proves the route works and the forged path is not just an open endpoint"
    derivation: benign_replay
  - id: invalid-credential-control
    description: "a deliberately wrong credential (bad signature, wrong OTP, used reset token) must be rejected at least once — proves a check exists and the PoC defeats it rather than the route accepting anything"
    derivation: custom
campaign_kinds: [audit, runtime]
impact: [access_mode, success_rate, affected_principals, entry_exposure]
---

## Why this playbook exists

API2:2023 (Broken Authentication) covers every way an attacker becomes someone else without that
person's credential: forged tokens, unverified claims, guessable codes with no limit, reusable
reset links. Graph analysis can point at the auth code, but only a live request proves the check
is missing.

## How to run a cell

1. From the blackboard, take the principal `identity-provisioner` acquired and the request that
   minted its credential.
2. `credential_forgery`: build a credential the server should reject (alg none, unsigned claims,
   another user's id in a token you signed with a guessable key) and use it on an authenticated
   route. Success means data or actions of a principal you do not control.
3. `verification_bypass`: replay a reset or magic-link token twice, use it for another account, or
   use a revoked refresh token.
4. `unlimited_attempts`: send a burst of wrong OTP or password guesses in ONE probe call (bounded
   by the rules of engagement rate limit) and record whether any lockout or throttling appears.
5. Never print, log or post a secret you read from the code or env. Use `{{principal:x}}`
   placeholders; the harness substitutes real credentials.
6. Post hits to the blackboard and `submit_candidate` with an impact check that reads the victim
   principal's data or session, never only a status code.

## What the judge checks

The judge replays the PoC, then the valid credential (must work) and a deliberately invalid
credential (must be rejected at least once). It confirms only when the PoC authenticated as a
principal the attacker does not control, in its own recorded traffic.
