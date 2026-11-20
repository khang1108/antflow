# Auth Module (`backend/src/modules/auth/`)

> Status snapshot for AntFlow Authentication & Identity Integration.

## 1. Current Status

### Implemented & Verified
- **Local Password Auth:**
  - `POST /api/v1/auth/sign-up` — Atomic creation of `Organization`, `HumanPrincipal` (`org_admin`, `approver`), `AuthSession`, and `AuditEvent`.
  - `POST /api/v1/auth/sign-in` — Password verification via `scryptSync` + `timingSafeEqual`, login audit logging (`success` / `denied`).
  - `GET /api/v1/auth/me`, `POST /api/v1/auth/sign-out`, `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/:sessionId` — Protected by `authenticate` guard (`Authorization: Bearer <token>`).
- **OAuth / OIDC Foundation (`providers/`):**
  - `GET /api/v1/auth/providers` — Reports which providers (`google`, `fpt_sso`, `github`) have valid credentials configured in `backend/.env`.
  - `GET /api/v1/auth/oauth/:provider/start` & `/callback` & `POST /api/v1/auth/oauth/exchange` — Full Authorization Code + PKCE (`S256`) + `state` + `nonce` flow.
  - **Google & FPT SSO** (`providers/oidc.provider.ts`): Generic OIDC Discovery + JWKS signature verification via `node:crypto` + `allowedDomains` & shared enterprise org mapping for FPT SSO.
  - **GitHub** (`providers/github.provider.ts`): OAuth 2.0 + RFC 9207 `iss` check + `/user/emails` primary verified email lookup.
- **Database Migrations:**
  - `0002_auth.sql`: `organizations.slug`, `human_principals` auth columns + unique email index, `auth_sessions` (`token_hash` SHA-256).
  - `0003_oauth_identities.sql`: `principal_identities` (`UNIQUE(provider, provider_subject_id)`), `oauth_states`, `oauth_tickets`.
- **Frontend & Electron Desktop:**
  - Web preview (`frontend/shared/bridge/authClient.ts`) and Electron Main (`frontend/electron/main/auth/backendAuthClient.ts`) both use the same backend API and `frontend/.env` config.
  - Electron uses RFC 8252 `127.0.0.1:0` loopback server + `shell.openExternal` + `safeStorage` token persistence.

### Pending / Not Yet Configured Locally
- **Credentials in `backend/.env`:** `OAUTH_GOOGLE_CLIENT_ID/SECRET`, `OAUTH_GITHUB_CLIENT_ID/SECRET`, and `OAUTH_FPT_*` are currently unset locally (buttons honestly report unconfigured status until credentials are added).
- **Explicit Account Linking UI:** Linking an OAuth provider to an existing `local_session` password account from Settings (currently blocked from silent auto-linking with `409 Conflict` to prevent pre-account takeover).

---

## 2. Security Invariants Enforced

1. **Opaque Session Tokens:** Raw Bearer tokens are never stored in SQLite; only SHA-256 `token_hash` is persisted.
2. **No Silent Email Auto-Linking:** Prevents pre-account takeover (`409 Conflict` when email belongs to an existing `local_session` account).
3. **CSRF & Replay Protection:** `oauth_states` (15m TTL) and `oauth_tickets` (60s TTL) are single-use (`consumed_at`); Web flow also binds `HttpOnly; SameSite=Lax` cookie `antflow_oauth_bind`.
4. **Open Redirect Prevention:** Desktop loopback callbacks are strictly validated as `http://127.0.0.1:<port>/...` (rejecting `localhost` and external hosts).
5. **Auditability:** All sign-up, sign-in, sign-out, session revocation, and OAuth registration/login events append immutable records to `audit_events`.

---

## 3. Verification

```bash
cd backend && npm run typecheck && npm test && npm run build
```

- `src/modules/auth/auth.test.ts` (4 tests) — Local auth, persistence, expiry, revocation, cross-tenant isolation, RBAC.
- `src/modules/auth/oauth.test.ts` (5 tests) — Google OIDC (RS256 JWKS), GitHub loopback + private email, FPT SSO domain/org policy, pre-account takeover & open-redirect rejection.
