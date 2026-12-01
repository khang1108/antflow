# Issue #37 — Concise Settings and desktop-only UI scope

## Scope

Branch: `feat/37-simplify-settings`, created after fast-forwarding `develop` to `origin/develop` at `34ff385`.

| Before | After | Preserved |
| --- | --- | --- |
| Settings shows a `Secret-Blind Execution Boundary` card explaining provider keys and GitHub tokens. | Remove this explanation and the unused `Lock` / `InsightCard` imports. | Backend encryption/redaction, API calls, account editing, roles, model loading/listing, and local-data controls. |
| UI platform expectations are implicit. | `AGENTS.md` Section 1 explicitly requires desktop web only; mobile/tablet-specific layouts and browser checks are not required unless explicitly requested. | Existing responsive behavior; no global layout rewrite or removal of responsive classes. |

Only `frontend/src/features/settings/SettingsPage.tsx` production code changed. No dependencies, backend contracts, IAM, secret handling, authentication behavior, or approval boundaries changed.

## Regression and CLI verification

- Added a rendered regression in `SettingsPage.test.ts`, confirmed failing against the original explanation before implementation; it verifies removed copy and retained profile/model sections.
- The existing issue #36 account-actions regression remains intact.
- Passed after the final application-source change:
  - `cd frontend && npm run typecheck`.
  - `cd frontend && npm test` — **29 files / 134 tests**.
  - `cd frontend && npm run build` — **2,430 modules**.
  - `cd frontend && npx eslint --config ../configs/eslint.config.mjs src/features/settings/SettingsPage.tsx src/features/settings/SettingsPage.test.ts --max-warnings=0`.
  - `node --check docs/pr-evidence/settings-issue37/capture.mjs`.
  - `git diff --check`.
- Existing Vite config-loader/chunk-size and Node localStorage warnings remain.

## Playwright MCP verification

Production preview at `http://127.0.0.1:4487/`, using installed **Playwright MCP 0.0.86**, MCP SDK stdio, `browser_run_code_unsafe`, and isolated headless Chromium. Authentication and every `/api/**` response are intercepted synthetic fixtures; no real credentials or account data are used.

Desktop-only review: **1440×900** and **1920×1080**. No mobile/tablet testing, as requested.

- Profile-menu **Settings** still navigates by pointer.
- Removed heading and provider-key/token explanation are absent from the rendered page in all three scenarios.
- Enabled synthetic provider and two model labels remain visible.
- Empty AI model state remains visible with no leftover explainer.
- Admin can edit Organization Name and Display Name. Drafting either enables **Save profile**; restoring the original value disables it. No form submission was performed.
- Non-admin Organization Name is disabled with the existing permission hint; Display Name remains editable and its draft/reset save-state works. This demonstrates frontend presentation only, not live backend RBAC enforcement.
- **Clear local data** remains visible; it was not executed.
- All three screenshots measure **0px horizontal document overflow**.
- **0 page/console errors**, **36 intercepted GET requests**, **0 API mutations**.
- **7 software-WebGL warnings** across the three Office-entry page loads: unsupported `KHR_parallel_shader_compile` and `ReadPixels` GPU stalls. See `console-warnings.txt`; no warning-free run is claimed.

| View | Artifact |
| --- | --- |
| Admin with enabled model catalog, 1440×900 | `01-settings-models-desktop.png` |
| Admin with empty model catalog, 1440×900 | `02-settings-empty-desktop.png` |
| Non-admin permission hint and empty catalog, 1920×1080 | `03-settings-member-desktop.png` |

Artifacts: successful `mcp-after.json`, extracted `browser-results.json`, `console-warnings.txt`, raw timestamped console logs, the three screenshots, and reusable `capture.mjs`. Screenshots were opened for visual review; they contain synthetic identities/model labels only.

The first driver attempt timed out at the non-admin organization-input lookup because its accessible label includes the permission hint. `mcp-selector-failure.json` preserves that failure. The corrected driver uses a prefix match; the final successful MCP transcript covers all three scenarios. No application code was changed for this selector correction. Final screenshots supersede partial captures from the failed attempt.

## Reproduce

1. Build and serve: `cd frontend && npm run build && npm run preview -- --port 4487 --strictPort`.
2. From the repo root, set `MCP_SDK_ESM_ROOT` to installed MCP SDK `dist/esm`, `PLAYWRIGHT_MCP_CLI` to installed `@playwright/mcp/cli.js`, and `PLAYWRIGHT_CHROMIUM` to the installed Chromium executable.
3. Run `node docs/pr-evidence/settings-issue37/capture.mjs`. Optional `REVIEW_URL` overrides the preview URL. No package installation is performed.
4. Inspect `mcp-after.json`, `browser-results.json`, console warnings, and screenshots. The script fails on unexpected API calls/mutations, browser errors, removed copy, or desktop document overflow.

## Safety and limitations

Synthetic fixture-based frontend review, not a real backend/provider/GitHub E2E. Profile saving, local-data clearing, logout and live secret storage were not executed or verified. Existing backend secret-blind protections are unchanged; only explanatory UI copy was removed. No new responsive work, manual issue closure, merge or deployment. User authorized branch commit/push and PR creation into `develop`; unrelated untracked skills are excluded.

## UI review

1. Open the account menu and choose **Settings** on desktop.
2. Confirm Account & Workspace and Available AI Models remain, without the green security explainer.
3. Check model-enabled and empty states; profile drafts should toggle Save profile without submitting.
4. With a non-admin fixture, organization renaming stays disabled while Display Name remains editable.
