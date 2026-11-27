# PR Evidence — 5-Act EN/VI Keynote Scrollytelling Landing, Fullscreen 3D Studio & Cinema Stage (`feat/landing-scrollytelling` → `develop`)

**Base:** `develop` (`4d8c241`, stacked on open `PR #16` `feat/repo-lifecycle-onboarding` @ `f821482`) · **Feature Branch:** `feat/landing-scrollytelling` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3`)

---

## 1. Summary of Changes

- **5-Act Bilingual (`EN | VI`) Keynote Scrollytelling Core (`frontend/src/features/landing/scrollytelling/`):**
  - Added pure deterministic scroll math (`scrollMath.ts` + `scrollMath.test.ts`) and SSR/Node-26-safe locale persistence (`landingI18n.ts`: `readInitialLandingLocale`, `persistLandingLocale`).
  - Added `LandingHeaderBar.tsx` with a 5-act interactive stepper (`01..05`), `EN | VI` pill toggle, and GPU-composited `scaleX` page scroll progress bar driven by `usePageScrollProgressAndAct` with self-stopping `rAF` exponential lerp damping (`useScrollScrollytelling.ts`).
  - Added `StickyStoryChapter.tsx` (`lg:min-h-[250svh]`, optional `containerClassName` for widescreen cinema chapters, bottom `.keynote-pill-glider` 3-tab switcher, and hidden-waypoint guard on mobile `< lg`).
- **Hero & Maximized `16:10` Act 1 Cinema Stage (`HeroSection.tsx`, `SignalGraphStage.tsx`):**
  - Added `rAF`-damped dual-direction scroll exit parallax to `HeroSection.tsx` around `HologramAntMascot3D` and the `16,800`-dot `PrismaticWaveBackground`.
  - Expanded Act 1 (`#act-signals`, `containerClassName="max-w-[108rem] xl:px-10"`) to an asymmetric `[280px..320px] + minmax(0,1fr)` Cinema Stage with `w-[min(100%,calc(71svh*1.6))]` `.landing-glass` bezel (`1204.25 × 751.91 px` at `1920×1080`), showcasing the `1,000 -> 1` Deterministic Triage Pipeline, `0 Tokens` Fleet Knowledge Graph (`console-fleet-graph.png`), and `100% Proven` `--network=none` 3D Campus (`console-3d-campus.png`) across stacked `.keynote-stack` / `.keynote-stack-item` layers.
- **Unobstructed Fullscreen 3D Office Stage (`LandingOfficeStage.tsx`, `pixelPipeline.ts`, `OfficeViewport3D.tsx`):**
  - Blended Act 2 (`#office-stage`) seamlessly into the starfield wave via `.keynote-3d-feather`, enabled wheel `scrollPassthrough` + `horizontalBiasRatio` (`0.15`), switched 3D camera `focusTween` to frame-rate-independent `1 - Math.exp(-delta * 5.2)`, and unified controls into a single bottom Dynamic Island bar with a 4-phase `.keynote-pill-glider`, `.keynote-h-stack-item` phase copy crossfades, and the 8-Chibi dock.
- **Defense Stage, Team Spotlight & Motion Primitives (`ShieldTrustStage.tsx`, `HolographicTeamGrid.tsx`, `index.css`):**
  - Upgraded `ShieldTrustStage.tsx` with `rAF`-driven `easeOutExpo` integer counters (`useAnimatedInt`, `100% -> 0%`), stacked `.keynote-stack-item` status lines, `idx * 35ms` staggered `G1–G7` lock pills, and a constant-height `.keynote-stack` footer slot for the `Draft PR #148` bar.
  - Upgraded `HolographicTeamGrid.tsx` to horizontally glide across all 8 specialists using `.keynote-h-stack-item` with `tabIndex` safety and smooth scroll-focus jump into `#office-stage`.
  - Consolidated layered crossfade utilities (`.keynote-stack`, `.keynote-stack-item`, `.keynote-h-stack-item`, `.keynote-pill-glider`) and `prefers-reduced-motion: reduce` fallbacks in `frontend/src/styles/index.css` while preserving zero CSS `gradient(` strings inside JSX/rendered markup.
- **Docs & Tests Sync:**
  - Synced `docs/momo_shieldops_spec.md` (`v6.3`) and `AGENTS.md` (Section 8), and added `scrollMath.test.ts` + `LandingScrollytelling.test.ts` (`EN`/`VI` parity & zero-gradient assertions).

---

## 2. Verification Summary

- **Frontend Checks (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: `0` errors.
  - `vitest run`: **21/21 test files, 100/100 tests passed** (including `scrollMath.test.ts` `9/9` and `LandingScrollytelling.test.ts` `4/4`).
  - `vite build`: succeeded (`2,436` modules transformed).
- **Targeted ESLint (`npx eslint --config ../configs/eslint.config.mjs src/features/landing src/features/office/scene/pixelPipeline.ts --max-warnings=0`):** `0` errors, `0` warnings.
- **Zero-Gradient & Clean-Markup Gate:** `LandingScrollytelling.test.ts` (`assertCleanMarkup`) passed for both `en` and `vi` across all stages (`0` em-dashes, `0` `gradient(` occurrences).
- **Playwright Chromium Visual & Geometry Check (`1920×1080` & `390×844`):**
  - `pageErrors`: `[]` (`0` uncaught errors).
  - Act 1 Step 2 & Step 3 image geometry at `1920×1080`: `1204.25 × 751.91 px`.
  - Mobile `390×844`: `scrollWidth: 390`, `innerWidth: 390`, `overflowPx: 0`.

---

## 3. Screenshots

| View | Capture |
| :--- | :--- |
| Hero (`1920×1080`): `EN \| VI`, 5-Act Stepper, 3D Ant Mascot & 16.8k Wave | ![Hero Keynote](./01-hero-keynote-en-vi-3d-ant.png) |
| Act 1 Step 1 (`1920×1080`): `1,000 → 1` Cinema Triage Pipeline & Sliding Pill Glider | ![Act 1 Step 1](./02-act1-cinema-step1-triage-pipeline.png) |
| Act 1 Step 2 (`1920×1080`): `0 Tokens` Cinema `1204×752px` Fleet Knowledge Graph | ![Act 1 Step 2](./03-act1-cinema-step2-fleet-graph.png) |
| Act 1 Step 3 (`1920×1080`): `100% Proven` `--network=none` 3D Campus Showcase | ![Act 1 Step 3](./04-act1-cinema-step3-offline-sandbox.png) |
| Act 2 (`1920×1080`): Unobstructed Fullscreen 3D Office, Feather Mask & Dynamic Island | ![Act 2 3D Office](./05-act2-fullscreen-3d-office-dynamic-island.png) |
| Act 3 (`1920×1080`): Live Shield `0%` Attack Leak, `7/7 Verified` `G1–G7` & `Draft PR #148` | ![Act 3 Live Shield](./06-act3-live-shield-7-gates-draft-pr.png) |
| Act 4 (`1920×1080`): Vietnamese (`VI`) Mode & Holographic 8-Specialist Spotlight | ![Act 4 Team Spotlight VI](./07-act4-team-spotlight-vi-locale.png) |
| Mobile Responsive (`390×844`): `0px` Horizontal Overflow | ![Mobile Responsive 390px](./08-mobile-responsive-390px.png) |
