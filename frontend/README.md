# AntFlow — Desktop & Frontend Application

> **Enterprise Command Center for Digital Workers** — inspired by the coordination of a hardworking ant colony, built with **Electron**, **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **Zustand**, and **Zod**.

This directory (`frontend/`) houses the desktop shell, React renderer, and shared domain/contract packages for **AntFlow** — an IDE-free command center designed to manage **Enterprise Digital Workers** as accountable organizational entities rather than ephemeral chat threads.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop Shell | Electron (`^37.10.3`) + `electron-vite` |
| UI Framework | React 19 + TypeScript (`strict: true`) |
| Styling & Icons | Tailwind CSS v4 + Lucide Icons |
| State & Validation | Zustand + Zod |
| Quality & Testing | TypeScript (`tsc`), ESLint, Vitest |

---

## Project Structure

```text
frontend/
├── app/
├── features/
│   ├── overview/
│   ├── workforce/
│   ├── worker-profile/
│   ├── sessions/
│   ├── assignments/
│   ├── approvals/
│   ├── deliverables/
│   └── settings/
├── shared/
│   ├── bridge/
│   ├── lib/
│   └── ui/
├── store/
├── styles/
├── types/
├── electron/
│   ├── main/
│   ├── preload/
│   └── dist/
└── packages/
    ├── domain/
    └── contracts/
```

### Modules Overview

| Module | Responsibility |
| --- | --- |
| `app/` | Application shell (`AppShell`), route orchestration (`App`), and sidebar navigation. |
| `features/` | Feature-sliced views covering the 8 core workflows (`overview`, `workforce`, `worker-profile`, `sessions`, `assignments`, `approvals`, `deliverables`, `settings`). |
| `shared/` | Cross-feature UI primitives (`ui/`), formatting/class helpers (`lib/`), and the safe `desktopBridge` client (`bridge/`). |
| `store/` | Zustand client state (`useWorkforceStore`) and deterministic demo seed (`seed.ts`). |
| `electron/` | Hardened Electron main & preload processes, `electron-vite` config, and desktop build output (`electron/dist/`). |
| `packages/` | Shared TypeScript core: domain entities and state machines (`domain/`), plus Zod schemas and IPC contracts (`contracts/`). |
| `styles/` & `types/` | Tailwind CSS v4 entry with dark command-center tokens, and global `Window.desktopBridge` types. |

> Project-wide ESLint and Vitest configurations live in `../configs/`.

---

## Getting Started

All commands below should be run from the `frontend/` directory:

```bash
cd frontend
npm install
```

### Development

```bash
# Browser preview with Hot Module Replacement (http://127.0.0.1:4173)
npm run dev

# Electron desktop app with HMR (Linux-first)
npm run desktop
```

> **Note on Electron binary installation:** Modern `npm` versions may block `electron`'s `postinstall` script by default. If `npm run desktop` reports a missing Electron binary, approve and run the install script inside `frontend/`:
> ```bash
> node node_modules/electron/install.js
> ```

### Quality Checks & Builds

```bash
npm run typecheck    # Strict TypeScript check for both electron/ and UI/packages
npm run lint         # ESLint using ../configs/eslint.config.mjs
npm test             # Vitest unit tests (domain state machines & Zod contracts)
npm run check        # Run typecheck + lint + test
npm run build        # Build Electron bundles into electron/dist/
npm run build:web    # Build standalone web preview into dist/
```

---

## Architecture & Security Boundaries

* **Hardened Renderer:** Electron runs with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and navigation blocking. The renderer has zero direct access to Node.js APIs, the filesystem, or secrets.
* **Contract-First IPC:** All cross-process communication passes through a narrow `desktopBridge` preload API and is validated at runtime with Zod schemas in `packages/contracts/`.
* **Domain Invariants:** Lifecycle transitions for `DigitalWorker`, `Assignment`, `WorkSession`, and `ApprovalRequest` are enforced by explicit state machines in `packages/domain/`.

---

## Current Status (Milestone 0)

This application is currently at **Milestone 0** (TypeScript + React + Electron migration):

* **Implemented:** Modular UI, hardened Electron shell, strict domain entities/state machines, Zod contracts, and deterministic local demo persistence (`localStorage`).
* **Not yet connected:** SQLite control-plane persistence (Milestone 1), Codex runtime adapter (Milestone 2), isolated Git worktree execution (Milestone 3), backend-enforced approvals (Milestone 4), and GitHub integration (Milestone 5). All disconnected integrations are explicitly surfaced in **Settings** and **Deliverables**.
