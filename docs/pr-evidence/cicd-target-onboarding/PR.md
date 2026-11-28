# PR Evidence — CI/CD Target Onboarding (`pipeline.yaml` + Vaulted `.env`), Two-Phase Sandbox Image Builder & Legacy Cleanup (`feat/onboarding-walkthrough-spec` -> `develop`)

**Base:** `develop` (`1ee9813`) · **Feature Branch:** `feat/onboarding-walkthrough-spec` · **Specs:** [`docs/momo_shieldops_spec.md`](../../momo_shieldops_spec.md) (`v6.4`) & [`docs/references/enterprise_onboarding_walkthrough_spec.md`](../../references/enterprise_onboarding_walkthrough_spec.md)

---

## 1. Summary of Changes

### Backend — CI/CD Config, `AES-256-GCM` Env Vault, Two-Phase Docker Builder & Legacy Cleanup
- **Schema & Migration (`0002`):** Added [0002_target_cicd_config.sql](../../../backend/src/db/migrations/0002_target_cicd_config.sql) and updated [schema.ts](../../../backend/src/db/schema.ts) (`pipeline_yaml`, `encrypted_env_text`, `env_keys_json` on `security_targets`), covered by [legacyUpgrade.test.ts](../../../backend/src/db/legacyUpgrade.test.ts).
- **CI/CD `pipeline.yaml` Compiler, Auto-Stack & Polyglot Support:** Added [pipelineConfig.ts](../../../backend/src/targets/pipelineConfig.ts) + [pipelineConfig.test.ts](../../../backend/src/targets/pipelineConfig.test.ts) (`parsePipelineYaml`, `stringifyPipelineYaml`, `compilePipelineYamlToManifest`, `manifestToPipelineYaml`, `inspectWorkspaceStarterYaml`, `detectWorkspaceEcosystems`, `validateGatewayUpstreamUrl` via `assertRepoRefIsNotInternal`), supporting `language: auto | polyglot | node_ts | python | go | java | rust | php`, multi-step `build.install` lists, and optional custom `build.image`.
- **Secret-Blind `AES-256-GCM` `.env` Vault:** Added [targetEnvVault.ts](../../../backend/src/targets/targetEnvVault.ts) blocking dangerous dynamic-loader/git keys (`LD_PRELOAD`, `NODE_OPTIONS`, `PYTHONPATH`, `NODE_PATH`, `PATH`, `HOME`, `IFS`, `GIT_*`), encrypting values with `VaultCrypto`, feeding org-scoped `SecretRedactor` in [container.ts](../../../backend/src/container.ts), and materializing `0600` temp `.env` files under `<worktreesRoot>/.sandbox-env/` with deterministic `finally` cleanup.
- **Two-Phase Polyglot Lockfile Sandbox Image Builder:** Added [targetImageBuilder.ts](../../../backend/src/engine/runtime/targetImageBuilder.ts) (`antflow-target-<slug>:<sha12>`, `--ignore-scripts --no-audit --no-fund`, installing across detected ecosystems into `/opt/antflow-deps` with `NODE_PATH`, `PYTHONPATH`, `GOPATH`, and `CARGO_HOME` so `/workspace` bind mounts never shadow dependencies) and wired `bindSandboxToTargetBuilder` across [dockerSandbox.ts](../../../backend/src/engine/runtime/dockerSandbox.ts), [03-exploit.step.ts](../../../backend/src/incidents/pipeline/03-exploit.step.ts), [05-engagement.step.ts](../../../backend/src/incidents/pipeline/05-engagement.step.ts), and [server.ts](../../../backend/src/server.ts).
- **Legacy Cleanup & Pristine Git Worktrees:** Removed legacy `catalog`, `manifest_init`, `availableManifests`, `GET /targets/catalog`, `POST /targets`, and `loadTargetManifest` from [targetRegistry.ts](../../../backend/src/targets/targetRegistry.ts), [targetOnboarding.service.ts](../../../backend/src/targets/targetOnboarding.service.ts), and [targets-intel.routes.ts](../../../backend/src/api/v1/security/targets-intel.routes.ts); moved ownership marker to `.git/antflow-managed.json` so cloned customer Git repos remain 100% clean (`git status --porcelain` = empty). Added `GET /targets/:id/config`, `PUT /targets/:id/config`, `POST /targets/:id/prepare-sandbox`, automatic `GatewayControl.setUpstreams` sync, and vaulted `envOverrides` (`${process.env.VAR}`) resolution in [fleetGraph.service.ts](../../../backend/src/engine/code-graph/fleetGraph.service.ts) + [envResolver.ts](../../../backend/src/engine/code-graph/envResolver.ts).

### Frontend — 3-Step CI/CD Onboarding & Config Editor
- Updated [securityApi.ts](../../../frontend/src/shared/api/securityApi.ts), [repositories.utils.ts](../../../frontend/src/features/repositories/repositories.utils.ts), [OnboardRepositoryModal.tsx](../../../frontend/src/features/repositories/OnboardRepositoryModal.tsx), [RepositoriesPage.tsx](../../../frontend/src/features/repositories/RepositoriesPage.tsx), [NewSecurityAuditModal.tsx](../../../frontend/src/features/watchdog/NewSecurityAuditModal.tsx), and [App.tsx](../../../frontend/src/app/App.tsx):
  - Replaced legacy 3-tab catalog/manifest modal with a unified 3-step polyglot CI/CD flow (**1. Git HTTPS Repo & Branch** · **2. Build & Run `pipeline.yaml`** with `Auto-Detect Stack · Polyglot CI/CD` (`language: auto`, multi-step `build.install`, optional `build.image`, zero hardcoded framework preset buttons) · **3. `AES-256-GCM` Vaulted `.env`** with secret-blind `KEY=••••••••` masking in edit mode).
  - Added `Pipeline & .env` action button plus multi-ecosystem stack badges, `Shield Gateway`, and `env` variable count pills on `RepositoriesPage`, and removed the legacy `Register Product Target` tab from `NewSecurityAuditModal`.

---

## 2. Workflow & Architecture Diagrams (`/diagram-design`)

Both offline Editorial Light diagrams passed `self_check.py --offline`, `verify_geometry.py` (`0` findings), `export_svg.py --system-fonts`, and full-page Chromium rendering via Playwright MCP:

| Template | Source & Exported SVG |
| :--- | :--- |
| **High-Level (`Parametric 5×3`)** — End-to-End CI/CD Onboarding & Git-Native Sandbox Workflow | [`src/v64-cicd-onboarding-highlevel.html`](../../diagrams/src/v64-cicd-onboarding-highlevel.html) · [`v64-cicd-onboarding-highlevel.svg`](../../diagrams/v64-cicd-onboarding-highlevel.svg) |
| **Architecture (`Secure Paved Road`)** — 3-Zone Trust Boundaries, `AES-256-GCM` Vault & Two-Phase Docker Runner | [`src/v64-cicd-sandbox-architecture.html`](../../diagrams/src/v64-cicd-sandbox-architecture.html) · [`v64-cicd-sandbox-architecture.svg`](../../diagrams/v64-cicd-sandbox-architecture.svg) |

![High-Level Workflow — CI/CD Target Onboarding & Git-Native Sandbox](../../diagrams/v64-cicd-onboarding-highlevel.svg)

![Architecture — Secure Paved Road for CI/CD Config, Vaulted .env & Two-Phase Sandbox](../../diagrams/v64-cicd-sandbox-architecture.svg)

---

## 3. Verification Summary

- **Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **71/71 test files, 480/480 tests passed** (`0` failed, `tsc --noEmit` & `tsc` build exit `0`).
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build` + scoped ESLint `--max-warnings=0`):** **21/21 test files, 102/102 tests passed** (`0` type errors, `0` ESLint errors/warnings, `vite build` exit `0`).
- **Diagrams (`self_check.py --offline`, `verify_geometry.py`, `export_svg.py --system-fonts`):** `0` findings across both `v64-cicd-onboarding-highlevel` and `v64-cicd-sandbox-architecture`.
- **Playwright MCP Live E2E (`1440×900` / `1440×1080`, isolated stack `:4419` / `:4439` / `:4173` + `:4489`):**
  - Rendered both `/diagram-design` HTML pages in Chromium.
  - Signed up fresh org (`MoMo Fintech Security`), onboarded live public GitHub repo (`https://github.com/khang1108/minibank-mobile.git`) with `pipeline.yaml`, `gateway.upstreamUrl`, and 3 `.env` variables, verified `0`-token Graphify + `Shield Gateway` + `3 env` badges, and reopened `Configure CI/CD Pipeline` confirming secret-blind `KEY=••••••••` masking (`0` console errors, `0` failed API calls).

---

## 4. Playwright MCP Screenshots

| Surface | Capture |
| :--- | :--- |
| High-Level Diagram (`/diagram-design` Parametric `5×3`) | ![High-Level Diagram](./01-diagram-cicd-onboarding-highlevel.png) |
| Architecture Diagram (`/diagram-design` Secure Paved Road) | ![Architecture Diagram](./02-diagram-cicd-sandbox-architecture.png) |
| 3-Step CI/CD Onboarding Modal (`pipeline.yaml` + `.env`) | ![3-Step CI/CD Onboarding Modal](./03-cicd-onboard-modal-3-steps.png) |
| Live Git Clone, Vault & `0`-Token Graphify Summary | ![Onboarding Complete Summary](./04-onboard-complete-summary.png) |
| Populated Repositories Hub (`Git CI/CD`, `3 env`, `Shield Gateway`, `Pipeline & .env`) | ![Repositories Hub CI/CD Pills](./05-repositories-hub-cicd-pills.png) |
| Edit Config Modal — Secret-Blind Masked Keys (`KEY=••••••••`) | ![Secret-Blind Masked Env](./06-edit-config-secret-blind-env.png) |
