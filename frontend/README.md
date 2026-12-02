# AntFlow — Web App

React web client for **MoMo ShieldOps**, the 24/7 security incident response console built on AntFlow. It talks to the Fastify backend in `../backend` over REST; every authorization decision is made there.

## Tech Stack

| Layer | Technology |
| --- | --- |
| UI | React 19 + TypeScript (`strict`) |
| Build / dev server | Vite 8 |
| Styling & icons | Tailwind CSS v4 + Lucide |
| State & validation | Zustand + Zod |
| 3D / graphs | Three.js (virtual office), `@xyflow/react` |
| Quality | `tsc`, ESLint, Vitest |

## Project Structure

```text
frontend/
├── index.html            # loads /src/main.tsx
├── vite.config.ts        # aliases + /api proxy to the backend
├── tsconfig.json
└── src/
    ├── main.tsx          # entry point
    ├── app/              # App (routing), AppShell (sidebar), navigation
    ├── features/         # one folder per screen: overview, incidents, watchdog,
    │                     # policies, approvals, campaigns, repositories,
    │                     # office, settings, admin, auth
    ├── shared/
    │   ├── api/          # httpClient + typed clients per backend area
    │   ├── auth/         # authClient: sign-in, OAuth, Bearer token storage
    │   ├── config/       # API base URL, endpoint paths
    │   ├── ui/ lib/ shortcuts/ assets/
    ├── store/            # stable store entrypoints; app/ owns state and persistence
    ├── domain/           # framework-free entities + state machines
    ├── contracts/        # schema entrypoints; schemas/incident/ groups domain contracts
    ├── styles/           # CSS entrypoints; global/ and floating-islands/ own rules
    ├── structure/        # source, stylesheet and test file-size regression guard
    ├── types/            # ambient module declarations
    └── assets/           # images, avatars, 3D models
```

Import aliases: `@/*` → `src/*`, `@domain/*` → `src/domain/*`, `@contracts/*` → `src/contracts/*`. ESLint and Vitest configs live in `../configs/`.

### Module boundaries

- Authored source, stylesheet and test files must stay at **200 physical lines or fewer**. Smaller files are welcome; do not pad to 100 lines or compress code to fit.
- Keep each screen's public entrypoint stable. Put its extracted components, hooks, helpers and types in responsibility-named subfolders beside it. Existing small modules do not need extra wrappers.
- `shared/api/{security,campaigns,incidents,fleet,telemetry}/` separates DTOs, schemas, query helpers, streaming and client implementations. Original `*Api.ts` paths remain compatible.
- Office modules are grouped by responsibility: view components, scene resources/builders, incident projections, roster planning, simulation and navigation. Mutable scene resources remain owned by their original lifecycle.
- CSS entrypoints import ordered, feature-named stylesheets. Preserve cascade order, layer names, selectors, declarations and existing media queries when moving rules.
- Split large test suites into discoverable `*.test.ts` files; keep reusable fixtures in ordinary modules so suites are never executed twice.
- `src/structure/fileSize.test.ts` enforces the limit during `npm test` and `npm run check`. Dependencies, build outputs, lockfiles and binary assets are outside this rule.

## Getting Started

```bash
cd frontend
cp .env.example .env   # VITE_BACKEND_ORIGIN must point at the running backend
npm install
npm run dev            # http://127.0.0.1:4173, /api is proxied to the backend
```

## Checks & Build

```bash
npm run typecheck
npm run lint
npm test
npm run check          # all three
npm run build          # static bundle in dist/
npm run preview        # serve dist/ locally
```
