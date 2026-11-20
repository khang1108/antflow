# AntFlow

**Enterprise Command Center for Digital Workers** — inspired by the coordination of a hardworking ant colony.

AntFlow is an open-source, IDE-free desktop command center for managing **Digital Workers** as accountable organizational entities—with versioned Job Descriptions, human ownership, scoped capability grants, traceable work sessions, human-in-the-loop approvals, and evidence-backed deliverables.

![Image AntFlow](assets/background.jpg)

---

## Key Principles

Most AI coding tools treat agents as disposable chat tabs. AntFlow treats each Digital Worker as a persistent organizational role:

```text
Worker → Job Description → Assignment → Session → Runtime Events → Approval → Artifact / Diff → Human Review → PR / Deliverable → KPI Evidence
```

* **Worker-First Identity:** Worker identity (`workerId`) is decoupled from runtime sessions, models, and providers.
* **Explicit Accountability:** Every worker has an accountable human owner, a versioned Job Description, and clear authority boundaries.
* **Deny-by-Default Governance:** Privileged actions require backend-enforced, scoped human approval—never prompt-only rules.
* **IDE-Free Command Center:** Focused on orchestration, review, approvals, and deliverables without bundling a full code editor or VS Code fork.

---

## Core Views

* **Overview:** Active workers, running sessions, and pending human-in-control decisions.
* **Digital Workers:** Organizational roster with lifecycle filtering, search, and worker onboarding.
* **Worker Profile:** Versioned Job Description, delegated authority, capabilities, and KPI contract.
* **Sessions:** Multi-session workspace with live conversation history and Session Inspector.
* **Assignments:** Business goals, acceptance criteria, priorities, and linked workers.
* **Approvals:** Action-scoped approval inbox displaying risk level, tool, and resource scope.
* **Deliverables / PRs:** Engineering pull requests, checks, and deliverable status.
* **Settings:** Host diagnostics, runtime connection status, and workspace policy overview.

---

## Tech Stack

* **Desktop & Build:** Electron, `electron-vite`, Vite
* **Frontend:** React 19, TypeScript (`strict: true`), Tailwind CSS v4, Lucide Icons
* **State & Validation:** Zustand, Zod
* **Quality & Testing:** ESLint, Vitest, `tsc --noEmit`

---

## Repository Layout

```text
.
├── configs/       # Shared ESLint and Vitest configurations
├── docs/          # Architecture decision records and design documentation
├── frontend/      # Electron shell, React/TS UI, and shared domain/contract packages
├── AGENTS.md      # Engineering guidelines and security invariants
├── LICENSE        # GNU AGPL v3.0 (AGPL-3.0-only)
├── NOTICE         # Copyright, dual-licensing & trademark notice
└── README.md
```

See [`frontend/README.md`](./frontend/README.md) for the internal module breakdown and [`docs/architecture.md`](./docs/architecture.md) for the domain model and ADRs.

---

## Getting Started

### Prerequisites

* **Node.js 20+**
* **npm 10+**

### Installation & Development

All application dependencies and scripts live inside `frontend/`:

```bash
cd frontend
npm install

# Start browser preview (http://127.0.0.1:4173)
npm run dev

# Start Electron desktop app (Linux-first)
npm run desktop
```

> **Note:** Modern `npm` versions may block `electron`'s `postinstall` script by default. If `npm run desktop` reports a missing Electron binary, run:
> ```bash
> node node_modules/electron/install.js
> ```

### Verification & Builds

```bash
cd frontend
npm run check      # Typecheck + ESLint + Vitest
npm run build      # Build Electron bundles (frontend/electron/dist/)
npm run build:web  # Build static web preview (frontend/dist/)
```

---

## Security & Architecture

* Electron renderer runs with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
* Cross-process communication uses a narrow `desktopBridge` preload API validated with Zod schemas.
* See [`AGENTS.md`](./AGENTS.md) for the full threat model and approval matrix.

---

## License

Copyright (c) 2026 Nguyen Phuc Khang.

AntFlow uses a **dual-licensing** model:

* **Open Source (`AGPL-3.0-only`):** Licensed under the [GNU Affero General Public License v3.0](./LICENSE). Anyone who modifies AntFlow or runs a modified version over a network/SaaS must release the complete corresponding source code under `AGPL-3.0-only`.
* **Commercial License:** Available from the copyright holder for organizations that want to use, modify, embed, white-label, or operate AntFlow in proprietary or commercial products without AGPL-3.0 copyleft obligations. See [NOTICE](./NOTICE) for details.
* **Trademarks & Contributions:** The "AntFlow" name and brand assets remain the exclusive property of the copyright holder. External pull requests will require a Contributor License Agreement (CLA) to preserve dual-licensing rights.
