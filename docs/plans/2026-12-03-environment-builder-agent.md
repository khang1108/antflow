# Environment-builder agent (hackathon scope)

Status: draft for review · 2026-12-03

## Problem

A target only runs in the sandbox when a human writes a correct `pipeline.yaml` and `.env`. Lunary shows the gap:

- It is a workspace monorepo. Layer 1 now handles workspace manifests in `targetImageBuilder.ts`.
- It needs a Postgres seeded from `packages/db/init.sql`. Today nothing can provide that inside a system instance.

Every new repository means a person reads its README and guesses build steps. An agent can do that reading and prove the result by booting the target.

## Goal

From a freshly onboarded repository, an agent proposes a sandbox environment that **builds, boots and answers its healthcheck**. A human saves it with one click.

Non-goals:
- Production deploys.
- Running install scripts other than the human-approved `allowScripts` list.
- Arbitrary Docker images for sidecars.
- Changing an existing campaign while it runs.

## Flow

1. **Trigger.** The agent runs **once, automatically, right after a repository is added**. Onboarding has already cloned the repository and built the code graph. The run is queued in the background, so the Add Repository request returns at once. The repository card shows "Setting up environment…" until the run ends. A "Re-run setup" button in the Pipeline & .env dialog starts it again by hand, for example after a human edits the repository or the run failed. Nothing runs again on a later sync or campaign.
2. **Read.** `environment-builder` reads the repository: tree, manifests, README, Dockerfile, docker-compose, `.env.example`, SQL files.
3. **Propose and test.** It calls `try_environment(plan)`. The harness validates the plan, builds the dependency image, boots a fresh system instance with the plan's sidecars, and probes the healthcheck. It returns `{ stage: build | boot | health, ok, log }`, where `log` is redacted and capped at 4 KB.
4. **Iterate.** The agent reads the failure and tries again, at most **3 tries** per run.
5. **Finish.** On success, `finish_task` returns the plan, stored as the target's *proposed* environment. The repository card shows "Environment ready to review". The Pipeline & .env dialog shows the plan as a diff against the starter `pipeline.yaml` and lists any env keys that still need a human value. Nothing is applied until the engineer presses **Save Pipeline & Sync**, the existing save path.
6. **Failure.** After 3 failed tries, the card shows "Environment needs a human" with the last stage and its redacted log. The starter `pipeline.yaml` stays as it is.

A campaign started on a target whose proposal is not saved yet uses the saved pipeline, as today.

## Agent

`backend/src/workforce/agents/red/environment-builder.md`

```yaml
name: environment-builder
team: red            # prepares the target for attack, like identity-provisioner; red may run sandboxes, never write a worktree
effort: low
tools: [list_repo_tree, search_code, read_file_slice, try_environment, finish_task]
max_steps: 25
output: environmentPlanSchema
```

Its default model is the red-team model (Sonnet 5.5, effort capped at medium). One run should cost cents, not dollars.

## Environment plan (Zod, `contracts/environmentPlan.ts`)

```ts
{
  baseImage: string,                       // SAFE_DOCKER_IMAGE_RE, as today
  install: string[],                       // each through sanitizeSingleInstallCommand (npm/pip/go/cargo/mvn/composer only, --ignore-scripts forced)
  run: { command: string, port: number, healthcheck: string },   // same rules as pipeline.yaml run
  env: { name: string, value?: string, from?: 'sidecar' }[],     // value only for non-secret literals (PORT, NODE_ENV)
  services: { kind: 'postgres' | 'redis' | 'mysql', initSql?: string }[],   // initSql: a repo-relative path
  allowScripts: string[],                  // npm packages whose install scripts may run (npm rebuild), shown to the human on Save
}
```

- `env` names pass the existing vault blocklist (`LD_PRELOAD`, `NODE_OPTIONS`, `GIT_*`).
- A key the agent cannot fill is returned as "needs a human value". Examples: `STRIPE_KEY`, `OPENAI_API_KEY`.

## Sidecar services (the one new runtime capability)

- **Allowlisted images only:** `postgres:16-alpine`, `redis:7-alpine`, `mysql:8`. They are pinned in code, and the agent picks a `kind`, never an image.
- **Network:** each sidecar joins the system instance's existing `--internal` network under its kind as hostname (`postgres:5432`).
- **Lifecycle:** each sidecar holds the same `ANTFLOW_MAX_CONCURRENT_SANDBOXES` slot as the instance and is torn down with it.
- **Credentials:** the harness generates random per-instance credentials. It writes `DATABASE_URL` / `REDIS_URL` into the target env for every key the plan marks `from: 'sidecar'`. The agent never sees these values.
- **Seed SQL:** `initSql` is path-contained in the clone, the existing guardrail. It is mounted read-only into `/docker-entrypoint-initdb.d`. For Lunary this is `packages/db/init.sql`.
- **Reuse:** campaigns and the arbiter-judge's fresh instances get the same sidecars. The plan is stored with the target's pipeline config, so every boot is identical.

Pipeline YAML gains one optional block, also editable by hand:

```yaml
services:
  - kind: postgres
    initSql: packages/db/init.sql
```

## Security

- **New scope:** `try_environment` gets the new `TOOL_ACTION_SCOPES` entry `sandbox:environment:try`. It is not human-gated, because it only builds and boots a throwaway sandbox. Applying the plan is human-gated through the Save button.
- **No shell:** the agent never runs a shell. Every command goes through the existing sanitizers, and a plan failing validation comes back as a tool error.
- **Network:** build-time network exists only inside `docker build`. Runtime stays on `--internal`, as today.
- **No secrets to the agent:** logs pass through the org `SecretRedactor` before reaching the agent. Env values from the vault are never returned, only key names.
- **Audit:** every `try_environment` call is audited as `agent:environment-builder`.

## Work breakdown

1. `contracts/environmentPlan.ts`: the schema, plus a compile step to and from `pipeline.yaml` (the `services` block).
2. `engine/sandbox/sidecars.ts`: allowlisted sidecar start and stop on a system network, with generated credentials.
3. `harness/campaign/systemInstance.ts`: boot the plan's sidecars before the members, and inject their URLs.
4. `harness/tools.ts` / `agentPermissions.ts`: the `try_environment` tool (build, boot, health; redacted log) and its scope.
5. `roles/environment/environmentBuilder.ts`: the runner.
   - It is queued by `targetOnboarding.service.ts` once the clone and graph succeed, on the existing job queue so it never blocks the request.
   - It stores the proposal and run status on the target. The proposal and status fit in a JSON column, added by migration `0003`.
   - Routes:
     - `GET /security/targets/:id/environment-proposal`
     - `POST /security/targets/:id/environment-agent` (re-run, org_admin or security_engineer)
6. Frontend:
   - Repository card: setup status ("Setting up environment…", "Environment ready to review", "Environment needs a human").
   - Pipeline dialog: the proposed diff, missing keys, a "Re-run setup" button, then the existing Save.

Tests, invariants only:
- The plan schema refuses shell metacharacters, unknown package managers, unsafe images and blocked env names.
- A sidecar image never comes from the plan.
- `initSql` outside the clone is refused.
- The agent's tool output never contains a vaulted value or a generated sidecar credential.
- A plan is never written to the target until a human saves it.

## Decisions

- **Native modules** (2026-12-03): a plan may list `allowScripts: string[]`, package names only. The builder then runs `npm rebuild <names>` after the `--ignore-scripts` install, so only those packages' install scripts run. The list takes effect only when a human saves the plan. The Save dialog shows it on its own line, "Runs install scripts of: bcrypt, argon2". Each name must match the npm package-name pattern.
- **When the agent runs** (2026-12-03): once, right after a repository is added, plus a manual re-run. It never runs on a later sync or a boot failure.
- **Unverified plans that need install scripts** (2026-12-03, after review): a trial never runs unapproved `allowScripts`. So a plan that needs them (Lunary: `bcrypt`, `argon2`) cannot pass its healthcheck before a human approves. The agent may therefore submit the exact plan it tried when it fails only for want of those scripts. The proposal is then `ready` with `verified: false`. Saving approves the scripts, and **Re-run setup** verifies the plan with them. Any other plan is accepted only after it passes its healthcheck.
- **Sidecar env names** (2026-12-03, after review): `from: 'sidecar'` is limited to `DATABASE_URL`, `REDIS_URL` and `MYSQL_URL`, because `pipeline.yaml` stores sidecar kinds, not env names. A campaign boot therefore injects exactly what the trial injected. Only members that declare a sidecar get its URL; others keep their own `DATABASE_URL`.
