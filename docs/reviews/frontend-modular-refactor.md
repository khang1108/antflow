# Frontend modular refactor

## Contract and scope

- Branch: `feat/frontend-modular-refactor`; baseline: `develop` at `79accf6`.
- User-authorized structural refactor only: preserve behavior, DOM, styling, API contracts, security guards, timers and scene ownership.
- Maximum **200 physical lines** per authored source, CSS and test file; files below 100 lines remain valid.
- Excluded: dependency/build output, binary assets and generated lockfiles. No backend changes.
- Preserve pre-existing unrelated untracked skills and `backend/fixtures/`.
- User authorized publication: implementation committed/pushed as `aa86478`; [PR #71](https://github.com/khang1108/digital-workers-studio/pull/71) targets `develop` with immutable report links. No merge or deployment is authorized. The user's later instruction to avoid further tests was respected; preflight `bf9e11d74` had already passed.
- Publication preflight fetched `origin/develop` at `6dd1b21`, which includes overlapping Overview/DateTimePicker and documentation changes after the verified baseline. The feature has not been rebased or merged onto that newer base; original parity evidence remains tied to `79accf6`. A read-only merge probe identifies conflicts in `features/overview/PriorityActionQueue.tsx` and `features/overview/overviewTelemetry.test.ts`; integration is deferred rather than silently changing the verified implementation.

## Organization

- Existing feature/page, API and store entrypoints remain compatible.
- `contracts/schemas/incident/`: primitives, impact checks, scenarios, advisories, remediation, verification, details, policies, notifications, rollouts, containment and traffic.
- `shared/api/{security,campaigns,incidents,fleet,telemetry}/`: DTOs, schemas, query helpers, streaming and clients.
- `store/app/`: state types, workspace persistence and the existing Zustand implementation.
- `app/shell/`: navigation surfaces, context bar and dock/polling hooks.
- Feature subfolders separate page controllers, focused view components, data loading, presentation helpers and fixtures.
- Office splits scene builders/resources, render lifecycle, navigation, projections, roster planning and simulation by responsibility.
- CSS entrypoints retain ordered imports; rules live in named global/design-system/feature stylesheets.
- Large test suites become separately discoverable test files, with ordinary fixture/helper modules.
- `src/structure/fileSize.test.ts` prevents future growth past the agreed limit during `npm test` / `npm run check`.

## Evidence collected

- Initial inventory: **79 authored files above 200 lines**, totaling 38,974 lines; the 4,173-line package lock is excluded.
- Integrated inventory: **741 authored code/CSS/test files**, maximum **200 lines**, zero violations.
- All **217** original non-test TypeScript modules retain the same exported names, checked using TypeScript module symbols against the immutable baseline worktree.
- All **675** original normalized assertion expressions remain present, including extracted fixture helpers; the refactor contains **780** assertion expressions.
- All **198** original `useEffect` / `useLayoutEffect` / `useMemo` / `useCallback` / `useImperativeHandle` dependency-argument patterns remain present with the same multiplicities. This does not independently prove per-component effect ordering.
- **96** parent-owned original initializers/function bodies in contracts, API clients and store modules remain syntactically identical after normalized printing.
- Ordered CSS declarations match the baseline after recursively expanding local stylesheet imports and preserving rule/at-rule/layer ancestry. No selector/declaration/cascade-order changes were introduced.

| CSS entrypoint | SHA-256 of normalized ordered records |
| --- | --- |
| `styles/index.css` | `9a8c428a5fa02764ae9c0d0715a816cfa99d46726c0d870f2c24c00248536524` |
| `styles/floating-islands.css` | `71837fbb6717c7d8b0278f8368cdda4d052339736783305b03c7fa9fb875f83a` |
| `features/campaigns/styles/campaigns.css` | `1bcfae66aef11d98cfb28ca9b50755fa371a325f87f2e3ea544cdd3e588a3625` |
| `features/landing/landing.css` | `af2b83647a2f7b23c2574f2a693ad6efa2e441cdadeb853a28d02494aebf837b` |

The production CSS bundle is also **byte-for-byte identical** to the baseline: `index-OwD1YOvp.css`, SHA-256 `94273e823b0bdfd4254b7fb5eb0f19f35bbf9dd35ad3a24474c589915253a446` (verified with `sha256sum` and `cmp`). These checks do not prove complete runtime equivalence.

## Verification checkpoint

- Parent schema/API/store/state tests: **18 files / 54 tests passed** during integration.
- Worker-local checks passed in all six isolated worktrees; final aggregate verification is authoritative, not a sum of worker counts.
- Temporary worker SSR comparisons reportedly matched baseline markup across 35 Campaigns/Overview, 16 Signals/Repositories/Fleet and 29 Pages/Shell scenarios. These are supporting checks, not real backend evidence.
- Original `npm run check` fails at `DateTimePicker.tsx:114`: `react-hooks/purity` flags `Date.now` inside an event callback. The refactor keeps the click-time calculation unchanged and moves menu presentation to its own component; no lint rule was disabled for this issue.
- Two workers timed out after 30 minutes. Partial changes were snapshotted and inspected; both worktrees passed parent typecheck before each retained worker was resumed once and completed.
- Final aggregate run `b5efa62f6` and fresh publication preflight `bf9e11d74` both passed: `npm run check` (typecheck, full ESLint, **74 test files / 188 tests**) and `npm run build` (**2,807 modules**). Existing Vite configuration/chunk-size and Node localStorage warnings remain.
- An immutable-baseline test attempt lacked required public Vite environment variables and did not count as verification. Corrected run `bdb141bb7`, using sample values only through the command environment, passed **32 files / 139 tests** and production build (**2,440 modules**), without copying or modifying the user's `.env`.
- Two independent read-only reviews were initially blocked because isolated delegate discovery could not resolve the configured `codex-pool` provider. Both were retried once with the same pinned model/provider and ambient extension discovery; this weakens process isolation and is not a model fallback. Neither found HIGH/MEDIUM regressions in the bounded areas inspected. These were not exhaustive reviews of every extracted module.
- Reviewer 1 inspected Office lifecycle/ref updates/animation and tracking/War Room/Campaign replay. Reviewer 2 inspected AppShell dock lifecycle, Fleet loading/navigation/cancellation, Watchdog sync/polling, onboarding reset/config/payloads, Admin guards/provider operations, Incident SSE/debounce, Login and click-time DateTimePicker presets. Contracts/API/store, all geometry helpers and every child markup/test were not independently exhaustively reviewed.
- After a session reload the second review was absent from the native task registry. Its committed `result.json` was recovered from `.pi/delegate/…/dfa60256d79f5f5a7e8f8d15d72fdbe10/`; task id, launch nonce, seed hash and answer hash were checked against durable metadata. Answer SHA-256: `bb4e601e987469c8834692ac19d4d06986cb852878d15064e8433085418b5694`. This was artifact recovery, not successful native `bg_result` retrieval.
- Refactor desktop run `bbe9638f2` passed 13 routes plus onboarding-modal capture. An initial parity attempt captured Fleet/Campaigns during loading and hit one baseline dev-server HTTP 403; these attempts were not accepted as final parity evidence. The driver was corrected to wait for route titles and completed loading, fix the clock, isolate Vite caches and permit the linked frontend dependencies only in its loopback test server. Application source/configuration was unchanged.
- Final desktop runs `b10182d1f` / `b7e7420fa` passed: **14/14 screenshot pairs identical byte-for-byte**, identical text/computed styles/normalized DOM, **0 page/console/HTTP errors, 0 API mutations and 0px document overflow** for both baseline and refactor. API path sets matched. Each run emitted five software-WebGL warnings. The only raw HTML difference was `class`/`role` attribute ordering on the Overview tooltip; attribute-sorted DOM is identical.
- Office, Overview and onboarding screenshots were manually inspected; other screenshot pairs were compared by SHA-256. Machine-readable results: `frontend-modular-refactor-browser.json`. Temporary native captures remain in `/tmp/antflow-refactor-browser/settled-{baseline,refactor}/`.

## Browser boundary

Desktop comparison used isolated Chromium at **1440×900**, Vite dev servers, synthetic auth/API interception, read-only navigation and no real credentials. Production builds were checked separately. Baseline and refactor used the same fixtures. The fixtures cover core routes/empty states, sample Overview telemetry and onboarding presentation—not every interaction, populated campaign/incident, Admin, Login or Landing lifecycle. No live backend, exploit, approval, provider, GitHub or deployment verification is claimed.
