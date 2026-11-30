# Issue #36 — Visible profile menu and account-owned logout

## Scope

Branch: `feat/36-fix-user-profile-menu`, created from latest `origin/develop` at `9e6150d` after a fast-forward pull.

| Before | After | Why |
| --- | --- | --- |
| Clicking the rail avatar opens a menu starting around y=880 in a 900px viewport; actions are offscreen. | Desktop menu is bottom-aligned beside the avatar. | Shared responsive `bottom-auto` / `left-auto` utilities overrode the placement-specific anchors. |
| Base placement utilities also apply to the narrow mobile fixed-position menu. | Placement-specific anchors apply only at `sm` and above; narrow mobile keeps its fixed inset. | Avoid conflicting anchors across responsive layouts. |
| Settings has a duplicate Sign out button, while the existing account menu's Log out is unreachable. | Remove the Settings-page Sign out button; retain the existing account menu Log out action and signOut handler. | Keep logout with account identity, without changing authentication behavior. |
| Settings appears both in the profile menu and as standalone desktop/mobile navigation shortcuts. | Keep Settings only inside the profile menu; remove both standalone shortcuts and their obsolete rail spacer. | Follow the requester's clarification and avoid duplicate account navigation. |

Only `UserMenu.tsx`, `SettingsPage.tsx` and `AppShell.tsx` production code changed. No new profile page, API, auth state logic, dependencies, notification-menu changes or unrelated Settings-copy changes.

## Regression and CLI verification

- Rendered `SettingsPage.test.ts` failed against the original Settings Sign out button before the fix.
- Rendered `AppShell.test.ts` failed against the duplicate desktop Settings shortcut before its removal. The browser driver also checks there are no standalone Settings buttons on desktop, tablet or mobile, while the Settings menu item still navigates.
- Playwright MCP baseline reproduced the offscreen menu: `mcp-before.json`, `00-before-profile.png`.
- After final application-source changes, these passed:
  - `cd frontend && npm run typecheck`
  - `cd frontend && npm test` — **29 files / 133 tests**.
  - `cd frontend && npm run build` — **2,430 modules**.
  - Targeted ESLint on `AppShell.tsx`, `AppShell.test.ts`, `UserMenu.tsx`, `SettingsPage.tsx`, `SettingsPage.test.ts` with `--max-warnings=0`.
  - `git diff --check`.
- Existing Vite config-loader/chunk-size and Node localStorage warnings remain.

## Final Playwright MCP verification

Production build on `127.0.0.1:4486`; desktop **1440×900**, tablet **700×900**, mobile **390×844**. All API responses and account data are intercepted synthetic fixtures.

- Profile menu opens by pointer and Enter, with identity, Settings and Log out visible. Desktop menu fits at x=80, y≈701, width≈236, height≈172, instead of falling below the viewport.
- Escape and outside click close the menu; pointer can reach its actions with the dock auto-expanded or pinned.
- No standalone Settings buttons remain on desktop/tablet/mobile. Settings in the profile menu still navigates; mobile navigation closes after selection.
- Settings has no Sign out button; profile editing and Clear local data controls remain. Neither profile saving nor data clearing was executed.
- Menu bounds fit the viewport at both 700px (`sm` absolute positioning) and 390px (fixed mobile positioning).
- Log out sends exactly one intercepted `POST /auth/sign-out`, clears the synthetic browser token, removes the menu and exits the workspace to the landing page.
- Zero page/console errors. Five software-WebGL extension/performance warnings appear while entering through 3D Office; these are preserved in `console-warnings.txt`, not represented as a warning-free run.

Artifacts: original regression screenshot `00-before-profile.png`, final screenshots `01-profile-desktop.png`, `02-settings-desktop.png`, `03-profile-pinned.png`, `04-profile-mobile.png`, `05-profile-tablet.png`; `mcp-before.json`, `mcp-after.json`, `browser-results.json`, and the reusable `capture.mjs` driver. Final screenshots supersede intermediate captures.

## Reproduce the MCP run

1. Build and preview: `cd frontend && npm run build && npm run preview -- --port 4486 --strictPort`.
2. From the repo root, set `MCP_SDK_ESM_ROOT` to the installed MCP SDK `dist/esm`, `PLAYWRIGHT_MCP_CLI` to installed `@playwright/mcp/cli.js`, and `PLAYWRIGHT_CHROMIUM` to the installed Chromium executable.
3. Run `node docs/pr-evidence/profile-issue36/capture.mjs`. This invokes Playwright MCP 0.0.86 over SDK stdio using `browser_run_code_unsafe`, an isolated browser, synthetic account identity and intercepted API responses. No packages are installed.
4. For the pre-fix application build only, `REVIEW_PHASE=before` reproduces the offscreen regression. It is expected not to reproduce on the fixed build.

A supplementary capture initially failed because the temporary preview hit its 900s lifetime (`ERR_CONNECTION_REFUSED`). Another setup iteration waited for an unrelated dock auto-collapse condition after menu navigation and timed out. The final driver pins the dock for the Settings screenshot rather than claiming to fix or verify sidebar auto-collapse. Preview is started/stopped together with the MCP invocation during recovery. These failed setup iterations are not successful evidence; only a successful final transcript establishes browser checks.

## Safety and approval

All browser authentication/API data is synthetic. Logout testing must not be treated as proof of live server session revocation. No real account logout, profile update or data clearing was performed. The user subsequently authorized commit, push and a PR into `develop` with this evidence. No manual issue closure, PR merge or deployment is authorized or performed. Unrelated untracked skills are excluded.
