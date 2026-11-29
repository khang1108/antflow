# PR Evidence — Login Page Monochrome Zinc & Floating Capsule Islands Synchronization (`feat/login-style-sync` → `develop`)

**Base:** `develop` (`4be1240`) · **Feature Branch:** `feat/login-style-sync` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.4`)

---

## 1. Summary of Changes

- **Unified Monochrome Zinc & Floating Capsule Islands Auth (`frontend/src/features/auth/LoginPage.tsx`, `frontend/src/app/App.tsx`):**
  - Replaced legacy orange/navy tokens (`#f97316`, `#fb923c`, `#fdba74`, `#8898b3`, `#0a1020`), `TechMeshBackground.tsx`, and `TypingText.tsx` with `.af-spatial-canvas`, charcoal radial vignette, subtle CSS perspective floor grid, and film grain matching the Night Shift Landing Page (`#09090b`).
  - Added a top Floating Pill Bar matching `LandingNav` with `AntFlow` mark, context badge (`Security Console` / `Admin Portal` via `isAdminContext={isAdminRoute}` from `App.tsx`), and optional `Back to home` capsule `Button` (without the shift counter).
  - Kept the left column strictly as the centered 3D Ant Mascot (`320px`/`380px`/`440px` with radial glow and mask), and rebuilt the right column using `IslandCard` (`.af-island`), capsule `Sign In` / `Sign Up` glider, `.af-capsule-input` fields, primary `Button`, `InlineAlert` for errors and honest OAuth `Not connected` notices, and 2-column capsule OAuth (`Google`, `GitHub`).
  - Removed the `FPT SSO` button from the frontend and deleted unused `frontend/src/assets/fpt-logo.svg` (keeping `oauthProviderIdSchema` untouched in `auth.schema.ts` for backend `/auth/providers` compatibility, and leaving `ScrambleText.tsx` untouched).
- **3D Mascot Studio Lighting & Safety (`frontend/src/features/auth/AntMascot3D.tsx`):**
  - Preserved the crisp white key/rim lighting (`0xffffff` key + rim, `0x94a3b8` cool fill, `ACESFilmicToneMapping` `0.9`, `environmentIntensity = 0.28`), added `prefers-reduced-motion: reduce` static render support, and wrapped `new THREE.WebGLRenderer` in `try / catch` with a Monochrome Zinc logo fallback.
- **Unit Tests (`frontend/src/features/auth/LoginPage.test.ts`):**
  - Added SSR tests verifying Floating Capsule Islands / Monochrome Zinc classes, absence of legacy orange/navy tokens, mascot-only left column, absence of `workers on shift` and `FPT SSO`, and `/admin` `isAdminContext` copy.

---

## 2. Verification Summary

- **Frontend Checks (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: **0 errors**
  - `eslint --max-warnings=0` on `App.tsx`, `LoginPage.tsx`, `AntMascot3D.tsx`, `LoginPage.test.ts`: **0 errors, 0 warnings**
  - `vitest run`: **23/23 test files, 111/111 tests passed** (including `LoginPage.test.ts`)
  - `vite build`: **succeeded**
- **Playwright MCP Real Browser E2E (`1440×900` & `390×844`, isolated `:4429` backend / `:4449` gateway / `:4479` Vite):**
  - Verified `/login` Sign Up (`1440×900`), `/login` Sign In + honest `Google` OAuth `Not connected` `InlineAlert` (`1440×900`), `/admin` `Admin Portal` context (`1440×900`), and `390×844` mobile layout (`innerWidth: 390, scrollWidth: 390, overflowPx: 0`, **0 console errors**).

---

## 3. Screenshots

| View | Capture |
| :--- | :--- |
| Login — Sign Up & 3D Ant Mascot (`1440×900`) | ![Login Sign Up 1440px](./01-login-signup-1440.png) |
| Login — Sign In & Honest OAuth `Not connected` InlineAlert (`1440×900`) | ![Login Sign In OAuth Notice 1440px](./02-login-signin-oauth-notice-1440.png) |
| Admin Portal — `/admin` Sign In Context (`1440×900`) | ![Admin Portal Login 1440px](./03-admin-portal-login-1440.png) |
| Mobile Responsive (`390×844`, `0px` Horizontal Overflow) | ![Login Mobile 390px](./04-login-mobile-390.png) |
