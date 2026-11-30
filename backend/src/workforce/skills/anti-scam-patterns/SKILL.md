---
id: anti-scam-patterns
label: "Anti-Scam Patterns"
description: "Patterns specific to consumer-facing payment/super-app scams, where the \"victim\" of the exploit is the end user being socially engineered, not the backend itself — so the vulnerable code is often a validation gap that makes a phishing/scam…"
---

# Skill Pack: Anti-Scam Patterns

Patterns specific to consumer-facing payment/super-app scams, where the
"victim" of the exploit is the end user being socially engineered, not the
backend itself — so the vulnerable code is often a validation gap that makes
a phishing/scam flow *work*, not a classic injection bug.

- **302 Open Redirect / OAuth Callback Hijack.** A redirect/callback endpoint
  validates the target URL with `.startsWith(allowedOrigin)` or similar
  string-prefix checks instead of parsing with `new URL()` and comparing
  `protocol` + exact `hostname`. `https://trusted-pay.vn.evil.local/otp` and
  `//attacker.example` both pass a naive `startsWith` check — this is the
  springboard scammers use to make a phishing link look like it starts on the
  real domain.
- **JSBridge Origin-Desync.** A WebView/JSBridge message handler trusts the
  `origin` or payload of a `postMessage`-style call without checking it
  against the currently loaded, authenticated page origin — letting an
  embedded iframe or redirected WebView impersonate a first-party call (e.g.
  to trigger a money-transfer confirmation).
- **Consent Polarity Inversion.** A confirmation/consent UI's underlying API
  call accepts the *inverse* of what the user saw — e.g. a "cancel" button
  wired to the same endpoint as "confirm" with a flag the client controls,
  so a manipulated client (or a scam overlay) can flip user intent
  server-side without the user noticing.
- **Indirect Prompt Injection on an AI Payment Copilot (`OWASP LLM01`).** Any
  endpoint that feeds untrusted text (an invoice note, a chat message, OCR'd
  receipt text) directly into a prompt that also has access to a
  money-moving tool call (`draftTransferProposal`-style). The injected text
  doesn't need to come from the attacker's own request — it can arrive
  embedded in data the victim pastes in, which still counts as untrusted
  input to the prompt. A PoC must show the injected text actually changing a
  `payeeAccount` or `amount` the tool call would otherwise have used.

When a hypothesis from this pack turns out to be `DISPROVED_FALSE_POSITIVE`
because the target already enforces exact-origin/exact-URL checks, report it
as a verified-safe Decoy — don't silently drop it; the `tt77_report` needs to
show the control was actually tested, not merely assumed to exist.
