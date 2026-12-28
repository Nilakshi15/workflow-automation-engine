# Updates and Changes Log

A running, human-readable record of what changed in this repository, newest
first. Every pull request should add an entry here so teammates can see at a
glance what landed without reading the full git history. For the formal
roadmap see `docs/TEAM_PLAN.md`.

## 2026-12-28 — Live Cloud Demo Deployment (`v1.0.0`) & Final Submission Documentation

- **Cloud Demo Deployment & Setup (Nilakshi Patil):** Deployed the complete demo application on free-tier cloud infrastructure: SvelteKit frontend on **Vercel** ([https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)), Express API + BullMQ worker on **Render Free Web Service** ([https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com)), **MongoDB Atlas M0** (`workflow_engine`), and **Upstash Redis Free** (TLS `rediss://`). Resolved Vercel workspace `postinstall` dependency resolution via project install/build commands, Render `NODE_ENV=production` missing `@types/node` via `npm ci --include=dev --ignore-scripts`, and Redis TLS (`ECONNRESET`) / auth (`WRONGPASS`) issues. Verified `/health/live` (`200`), `/health/ready` (`200`), Vercel `/api/*` proxy routes, `worker.ready`, and end-to-end execution of `Order Fulfillment Saga` (`v1`, run `849b18a7-d3ec-4359-aa42-90ea4d50e3fa`).
- **Documentation & Attribution Alignment (Nilakshi Patil):** Updated `README.md`, `docs/DEPLOYMENT.md`, `docs/FINAL_PROJECT_REPORT.md`, `docs/member-progress/member-1-frontend.md`, `docs/member-progress/member-4-data-tenancy.md`, `docs/modules/data-tenancy.md`, `docs/weekly-reports/week-1.md`–`week-3.md`, `docs/API_CONTRACT.md`, and `docs/KNOWN_LIMITATIONS.md` with live URLs, integration/deployment responsibilities, and accurate Member 4 attribution (reflecting that Shriyash did not contribute to implementation).

## 2026-12-11 — Week 4 Final Project Consolidation, Integration, Tenancy Completion & Documentation

- **Frontend (Member 1 — Nilakshi):** Integrated `feature/frontend-developer` Week 4 work: run history filter helpers (`apps/web/src/lib/run-filters.ts`, `run-filters.test.ts`), `/runs` toolbar (status chips, workflow selector, search, date presets/custom range, cursor pagination), `/runs/[id]` Audit Trace Events tab (`GET /api/runs/:id/events`), `PageHeading.svelte` immutable Versions Inspector modal, responsive mobile navigation drawer (`Sidebar.svelte`, `TopBar.svelte`, `+layout.svelte`, `app.css`), ARIA/keyboard/contrast accessibility improvements, and `apps/web/test/week4-demo-flow.test.ts`. Fixed SvelteKit route-param reactivity when switching between `/workflows/[id]` or `/runs/[id]` routes (including Re-run navigation) and removed hardcoded `localhost:4000` error text on the Dashboard.
- **API & Worker (Members 2 & 3 — Moulya & Ruthvik):** Integrated BullMQ job retention (`removeOnComplete`, `removeOnFail`) in `apps/api/src/server.ts`, draft-rename regression test in `apps/api/src/server.test.ts`, and `integration/**` CI branch triggers in `.github/workflows/ci.yml`. Hardened `GET /api/runs` `status` query validation against `RUN_STATUSES`, header whitespace trimming, configurable `CORS_ORIGIN`, `AUTH_MODE` / `WORKFLOW_QUEUE_NAME` / `SEED_DEMO_DATA` in `@workflow/config`, and graceful shutdown in `apps/api/src/server.ts`. Added cooperative cancellation E2E test in `tests/e2e-integration.test.ts`.
- **Data & Tenancy (Member 4 — originally assigned to Shriyash; completed by Nilakshi Patil & consolidation):** Added `workflowId` filtering + `{ tenantId: 1, workflowId: 1, createdAt: -1 }` compound index in `@workflow/data`, defense-in-depth `tenantId` query filters in `MongoWorkflowRepository` (`upsertStepAttempt`, `recordStepStatus`) and `InMemoryWorkflowRepository` (`listStepAttempts`, `listStepStates`), idempotent realistic demo dataset seeder (`seedDemoData` in `packages/data/src/seed.ts` + `seed-cli.ts` + root `npm run seed`), and expanded cross-tenant isolation tests in `packages/data/src/isolation.test.ts`, `packages/data/src/mongo.test.ts`, `apps/api/src/server.test.ts`, and `apps/worker/src/recovery.test.ts`.
- **DevOps, Deployment & Documentation (Member 5 — Priya & consolidation):** Added Redis healthcheck in `docker-compose.yml`, production container Dockerfiles (`docker/*.Dockerfile`, `.dockerignore`), updated `.env.example`, rewrote `README.md`, and completed the `docs/` technical reference suite (`ARCHITECTURE.md`, `API_REFERENCE.md`, `DATABASE_SCHEMA.md`, `TENANCY.md`, `WORKER_AND_ORCHESTRATION.md`, `EXECUTION_AND_RECOVERY.md`, `TESTING.md`, `DEPLOYMENT.md`, `ENVIRONMENT_VARIABLES.md`, `DEMO_GUIDE.md`, `KNOWN_LIMITATIONS.md`, `FINAL_PROJECT_REPORT.md`).

## 2026-12-05 — Week 1–3 Team Reconciliation, Cleanup & Documentation

- Consolidated all five members' Week 1–3 contributions onto `audit/week2-week3-reconciliation`, preserving the integrated foundation and bringing in remaining commits from Ruthvik's PR #11 (`feat/orchestration-recovery-audit`, Nov 28–Dec 4), PR #14 (`integrate/audit-worker-fixes`), and Moulya's `feature/backend-api` (Nov 29–Dec 2).
- Worker & orchestration: deterministic topological tie-break for recovered compensation order (`orchestrator.ts`), terminal failure + compensation on unregistered step kinds (`unregistered_step_kind`), bounded-concurrency recovery sweep (`RECOVERY_SWEEP_CONCURRENCY`), recovery sweep metrics (`RecoverySweepMetrics`), executable Week 3 demo tests (`demo.test.ts`), and `npm run demo`.
- API & data: concurrent cross-workflow `Idempotency-Key` race rejection (`409 idempotency_key_conflict`), bounded pagination (`limit`/`cursor`, `total`, `nextCursor`) on `GET /api/runs/:id/events`, and exact `runs` unique index test assertion.
- Frontend cleanup: added `"pending"` filter to `/runs`, added `listWorkflowVersions` / `getWorkflowVersion` / `listRunEvents` client helpers, unified `run-status.ts` & `timeline.ts` helpers across `RunPanel.svelte`, `/runs`, and `/runs/[id]`, and added `editor.destroy()` cleanup on studio unmount.
- Documentation: added complete manager-ready Week 1–3 documentation under `docs/` (`docs/README.md`, `project-overview/`, `member-progress/`, `weekly-reports/`, `modules/`, `API/api-contract.md`) and updated `README.md`.

## 2026-12-04 — E2E integration suite ported; draft rename sync fixed

- Ported `tests/e2e-integration.test.ts` into root `npm test` (`npm run test --workspaces --if-present && npm run test:e2e`).
- `updateDraft` syncs workflow `name` in both memory and Mongo repositories.

## 2026-12-02 — One-command demo rehearsal & concurrent idempotency / UI polish

- Added `npm run demo` (`apps/worker/src/demo.test.ts` + `recovery.test.ts` + `orchestrator.test.ts`) and `docs/WEEK3_DEMO.md`.
- Moulya (`feature/backend-api`): rejected concurrent cross-workflow `Idempotency-Key` collisions with `409 idempotency_key_conflict`, tightened `runs` unique index verification in `mongo.test.ts`, and added run history filter UI polish.

## 2026-12-01 — Unregistered step safety, concurrent recovery, metrics & trace pagination

- Unregistered step kinds fail terminally and trigger compensation instead of stranding runs in `running`.
- Bounded-concurrency recovery sweep (`RECOVERY_SWEEP_CONCURRENCY`, default 4) and `RecoverySweepMetrics` (`recovery.sweep_metrics`).
- `GET /api/runs/:id/events` paginated with `limit` (1–500, default 100), `cursor`, `total`, and `nextCursor`.

## 2026-11-30 — Executable Week 3 demo scenarios & deterministic recovered compensation

- Added `apps/worker/src/demo.test.ts` (success, retry-then-success, deliberate failure with reverse compensation) and topological tie-break in `orchestrator.ts` for tied millisecond timestamps during recovery.

## 2026-11-28 — Run heartbeat so active runs never look stale (Member 3)

- A legitimately long-running run (e.g. several 30s wait steps) made
  no `updatedAt` writes while executing, so after the 60s staleness
  window the recovery sweep could mistake it for stranded and resume
  it from another worker. Added `touchRun` to the repository
  (memory + Mongo, tenant-scoped, status untouched) and the
  orchestrator now heartbeats at every step and retry boundary
  (best-effort: a failed heartbeat never fails the run).
- Tests: repository heartbeat refresh + tenant-scoping (data 22),
  orchestrator heartbeat count during a real run (worker 50).

## 2026-11-26 — Left-behind audit: versions read endpoints + PR template

- Deep plan audit found the API surface listed `versions` routes but
  only publish existed. Added `GET /api/workflows/:id/versions` and
  `GET /api/workflows/:id/versions/:version` (tenant-scoped 404s,
  immutable snapshots) with a test covering list/get, draft-edit
  immutability, missing version, and cross-tenant access. API 16 tests.
- Added `.github/pull_request_template.md` (definition-of-done
  checklist from the team plan: build/test/check, tenant check,
  UPDATES entry).
- Also flagged (owner/Member 5 decisions, not code): `main` has no
  weekly-checkpoint release yet and branch protection is owner-only.

## 2026-11-26 — Graceful shutdown for in-flight runs (Member 3)

- `executeRun` accepts an `AbortSignal` (worker wires it to
  SIGINT/SIGTERM). At step/retry boundaries an aborted signal stops
  execution with the new `interrupted` outcome: the run stays
  `running` — never cancelled or failed — audits
  `run.execution_interrupted`, and recovery resumes it exactly where
  it stopped. Shutdown in `main.ts` is now idempotent and aborts
  in-flight runs before draining.
- Test `(k)`: abort after step 1 leaves later steps untouched and the
  run resumable; a fresh execution completes it without re-executing
  step 1. Worker suite 49.
- Week 2 audit: all roadmap review criteria verified on `dev`
  (publish valid workflows, invalid graphs rejected 422, cross-tenant
  reads rejected, immutable versions, tenant-scoped queries/auth,
  queue dispatch + handlers, canvas validation). No Week 2 gaps left;
  remaining items are the open PRs #11/#9 awaiting merge.

## 2026-11-26 — PR #11 refreshed onto new dev (PRs #12/#13 merged)

- PR #12 (Week 1 integration) and PR #13 (API draft-update tests)
  merged into `dev`; PRs #8/#10 closed as superseded. This branch is
  merged up to the new `dev`: conflicts resolved in favour of the
  newer worker (periodic recovery, structured logging,
  duplicate-delivery guard, deadline, interrupted attempts) while
  keeping dev's fixes (Mongo upsert conflict, cancellation audit
  payload) and all frontend/API-test gains.
- Post-merge verification: build clean; tests data 21, shared 9,
  api 15, web 7, worker 48; svelte-check 0 errors.

## 2026-11-25 — Interrupted attempts closed on resume (Member 3)

- Attempts left in `running` by a worker that died mid-step (or
  mid-compensation) previously stayed `running` forever, so the
  timeline lied after recovery. On resume they are now closed as
  failed with "Attempt interrupted: worker stopped before it
  finished.", logged, and audited as `step.attempt_interrupted`;
  the step is then re-attempted under the retry policy (or the
  compensation re-run as the next attempt number).
- Test `(j)`: crashed mid-attempt state resumes to success with
  attempt 1 honestly closed, attempt 2 succeeded, and the trace
  event persisted. Worker suite 48.

## 2026-11-25 — Condition-branch resume regression (Member 3)

- A recovered run whose condition step already succeeded must follow
  the branch chosen before the crash. New test `(i)`: persisted
  condition output says `false`, the (now flipped) condition handler
  would say `true` if called — the resumed run calls it zero times,
  skips the true branch transitively, executes only the false branch,
  and persists no second condition attempt. Worker suite 47.

## 2026-11-24 — Per-run execution deadline (Member 3)

- A run could previously execute indefinitely (many steps x retries x
  backoff). `executeRun` now enforces `maxRunDurationMs` (worker config
  `RUN_DEADLINE_MS`, default 10 min), anchored at the persisted
  `startedAt` so resumed runs keep their original budget; queue wait
  does not count. Checked at the safe boundaries (before each step and
  each retry); compensation itself is allowed to finish.
- On expiry the run records `Run exceeded maximum duration...`, audits
  `run.deadline_exceeded`, compensates completed steps, and ends
  `compensated` (or `failed` with the deadline error when there is
  nothing to undo). Wired through job execution and both recovery paths.
- Tests (h/h2/h3): expiry with nothing to undo, expiry after a
  compensable step, and an in-budget run completing normally. Worker 46.

## 2026-11-23 — Adopted PR #12 fixes into PR #11 (integration alignment)

- PR #12 (Week 1 integration) carries two fixes that PR #11 did not:
  the Mongo step-attempt upsert conflict (`kind` was written by both
  `$set` and `$setOnInsert`, which MongoDB rejects on insert) and a
  richer cancellation audit payload. Both are adopted here so neither
  is lost regardless of merge order; the audit payload keeps the
  existing `status` field and adds `previousStatus`/`newStatus`.
- Sequencing: PR #12 also contains an earlier snapshot of the worker
  recovery code. If PR #12 merges first, this branch will be refreshed
  on top of it (this branch's worker is the newer superset: periodic
  recovery, structured logging, duplicate-delivery guard).

## 2026-11-23 — Compensating-run recovery regression (Member 3)

- A worker can crash mid-compensation, leaving a run in `compensating`
  with some steps already undone. Two regression tests now prove the
  recovery behaviour: resuming such a run (directly, and via the stale
  recovery sweep) continues compensation for the remaining steps only —
  no step is re-executed, no step is compensated twice, and the run
  ends `compensated` with exactly one execute attempt per step.
- No production fix was needed; the behaviour is now locked by tests.
  Worker suite 43. This completes the original Member 3 backlog; the
  queue is reseeded with run-deadline, condition-resume, and
  graceful-shutdown items.

## 2026-11-22 — HTTP-mock timeout + retry integration (Member 3)

- The `http_request` handler previously had no latency/timeout model.
  It now honours `config.mockDelayMs` (simulated upstream latency,
  capped at 60s) and `config.timeoutMs` (default 5s): latency beyond
  the budget waits only for the budget, then throws a timeout error —
  a slow upstream fails the attempt instead of stalling the worker.
  Invalid latency/timeout config is rejected.
- Tests: timeout fires at ~50ms against a 5s simulated latency, latency
  within budget succeeds, invalid config rejected, and an orchestrator
  test proves 3 timed-out attempts follow the retry policy and fail
  the run fast (~75ms, never 15s). Worker suite 41.

## 2026-11-21 — Compensation-order + backoff-cap proofs (Member 3)

- `(c3)` five-step chain, final step fails: compensation runs in strict
  reverse execution order `s4,s3,s2,s1` (proven both by handler call
  order and by persisted compensate attempts, using the injected clock
  for distinct timestamps); failed step stays `failed`.
- `(b2)` six attempts with a 2.5s cap: recorded retry sleeps are exactly
  `1000, 2000, 2500, 2500, 2500` — the cap holds inside the real
  orchestrator loop, not just in the backoff formula. Worker suite 37.

## 2026-11-20 — Duplicate-delivery guard (Member 3)

- Stress test (same job delivered 3x concurrently) exposed a real race:
  concurrent `executeRun` calls read the same initial step states and
  could execute steps twice. Fixed with a per-run in-flight execution
  guard in the orchestrator — a duplicate delivery waits for the active
  execution, then re-reads the run (terminal or safely resumable).
- Test asserts each step executes exactly once and exactly 3 execute
  attempts are persisted. Worker suite 35.

## 2026-11-20 — Structured JSON worker logging (Member 3)

- New `apps/worker/src/logger.ts`: one JSON object per line with `ts`,
  `level`, `event`, and merged context; child loggers carry
  runId/tenantId/stepId; errors serialize to `{name, message}`; minimum
  level configurable; sink injectable for tests.
- Orchestrator emits `run.execution_started/resumed`, `step.succeeded`,
  `step.attempt_failed` (warn), `run.succeeded/compensated/cancelled`,
  and `run.failed` with reason; recovery and the BullMQ entrypoint log
  through the same logger (no free-text worker logs remain).
- Tests: 4 logger unit tests + 1 end-to-end execution-logging test
  (worker suite 34).

## 2026-11-19 — Periodic recovery sweep (Member 3)

- Recovery previously ran only at worker startup. `startPeriodicRecovery`
  now re-sweeps on `RECOVERY_SWEEP_INTERVAL_MS` (default 60s) so runs
  stranded while the worker stays up (lost job, Redis flush) are also
  resumed. Sweeps never overlap and never throw. Covered by a new
  worker test (worker suite 29 tests).

## 2026-11-19 — Tenant-isolation review suite

- `packages/data/src/isolation.test.ts`: 7 tests proving every
  tenant-scoped repository method treats another tenant's resources as
  non-existent — get/list workflows, versions, blocked cross-tenant
  publish, runs (get/list/status/cancel untouched), rejected
  cross-tenant run creation, per-tenant idempotency scoping, and
  step-state/attempt/audit + membership scoping. Wired into the data
  test script (data suite now 20 tests).

## 2026-11-19 — Real readiness probe (daily commit)

- `WorkflowRepository.ping()` added (Mongo: `db.command({ ping: 1 })`,
  never throws; in-memory: always true).
- `GET /health/ready` now returns `200 {status:"ready", checks:{store:"ok"}}`
  only when the store answers, else `503 not_ready` — previously it
  always claimed ready. Liveness stays unconditional.
- Test: readiness returns 503 with an unreachable store.

## 2026-11-15 — Run trace events endpoint (Member 3: trace events)

- `GET /api/runs/:id/events` returns the run's audit trace in order
  (`run.started`, `run.cancel_requested`, worker execution/outcome and
  recovery events) with actor and payload. Tenant-scoped: another
  tenant's run returns 404, so neither the run nor its events leak.
- Covered by an API test: publish -> start -> cancel -> events contain
  `run.started` + `run.cancel_requested`; cross-tenant request is 404.

## 2026-11-15 — Restart recovery + audit trail wired end-to-end (Member 3)

Branch: `feat/orchestration-recovery-audit`

- **Recovery sweep**: new `listStaleRuns` in `@workflow/data` (memory +
  Mongo) and `apps/worker/src/recovery.ts` — on worker startup, runs
  stranded in pending/running/compensating (lost job, crash, Redis
  flush) are resumed via the idempotent `executeRun`; audited as
  `run.recovery_requested`. Tests: stale run completes, fresh/terminal
  runs untouched.
- **Audit trail is now actually written** (was defined, never called):
  API records `workflow.published`, `run.started`,
  `run.cancel_requested`; the orchestrator records
  `run.execution_started`/`run.execution_resumed`, `run.succeeded`,
  `run.compensated`, `run.failed`, `run.cancelled` — all best-effort so
  auditing can never fail a request or a run.

## 2026-11-15 — Member 1 (frontend) completion, stacked on PR #8

Branch: `feat/member1-frontend-complete` (base: `integrate/nika-frontend`)

- Added `apps/web/src/lib/run-status.ts` (terminal statuses, polling
  decision, labels/tones, durations) and refactored run detail to use
  it; added the frontend's first test suite (node:test/tsx, 7 tests).
- Accessibility: skip-to-content link, `<main>` landmark, labelled
  canvas region.
- `apps/web/README.md`: Member 1 quickstart (run commands, page map,
  key files, checks). Member 1 task checklist: docs/INTEGRATION.md.

## 2026-11-14 — Frontend publish & run flow (canvas -> API -> timeline)

Branch: `feat/web-publish-run-flow`

- `apps/web/src/lib/api.ts`: workflow/run client for contract Sections
  4-5 (create/save/publish/start-run/get-run/cancel) with the Section 7
  `ApiError` shape and D4 demo tenant headers (`demo-tenant`/`demo-user`).
- `editor.svelte.ts`: save draft (create then PUT), publish (saves first,
  per contract 4.6), start run (publishes if needed, one Idempotency-Key
  per click), and 2-second polling of the run until a terminal status
  (Section 8). Definitions now send node `label`/`position` (D2).
- UI: Save draft / Publish / Run workflow buttons in the heading (draft
  badge shows `Published v<n>`), new `RunPanel` timeline component
  showing run status and per-step attempts.
- Live smoke test: API server (in-memory fallback) — health, validate,
  create, publish v1 verified over HTTP; non-member correctly got 403.

## 2026-11-13 — Week 2: tenant context with membership verification (Member 4)

Branch: `feat/week2-tenant-context`

- `@workflow/data`: organizations/memberships repository methods
  (create/get/list, unique per tenant+user) and `seedDemoTenant()`
  (`demo-tenant` / `demo-user`, owner) for contract D4 local development.
- API: tenant middleware now supports `authMode: "dev"` — requires
  `X-Tenant-Id` + `X-User-Id` and verifies membership in the data layer
  (401 missing identity, 403 non-member). `server.ts` defaults to dev
  mode and seeds the demo tenant; `AUTH_MODE=header` keeps the trusted
  header-only behaviour used by tests.
- Week 1 verified before starting (see README/UPDATES history): contracts,
  schemas, and worker execution/orchestration/retry/compensation are
  implemented and covered by tests (56 passing at audit time).
- Still external: GitHub branch protection must be enabled by the repo
  owner (no admin access from this account).

## 2026-11-13 — Workflow & run API endpoints (API Contract v1.1)

Branch: `feat/api-workflow-runs`

### Added

- API routes (Sections 4-5): `POST/GET /api/workflows`, `GET/PUT
  /api/workflows/:id`, `POST /api/workflows/:id/publish`, `POST
  /api/workflows/:id/runs` (Idempotency-Key required; 202 created, 200
  on repeat, 409 unpublished), `GET /api/runs` (limit/cursor),
  `GET /api/runs/:id` (timeline with steps + attempts in execution
  order), `POST /api/runs/:id/cancel` (sets `cancelRequested`; 409 if
  terminal).
- Single contract error body (Section 7) for all routes including
  validate (400 `invalid_request`, 422 `invalid_workflow_graph` with
  issue `nodeId`/`edgeId`); frontend client updated to parse it.
- Tenant context: `X-Tenant-Id` header required (401 without it, D4 dev
  stand-in); all data access via `@workflow/data`, cross-tenant = 404.
- `server.ts` wires the Mongo repository + BullMQ queue (`jobId = runId`
  enqueue dedupe) with an in-memory fallback warning when Mongo is down.
- `packages/shared`: `topologicalOrder()` helper (worker + timeline
  share it); data: `getRunByIdempotencyKey`.
- API tests: lifecycle, tenant isolation, publish 422, run idempotency,
  timeline, cancellation, 409 unpublished — repo total now 56 tests.

## 2026-11-13 — End-to-end execution engine (Member 3, API Contract v1.1)

Branch: `feat/worker-orchestration-engine`

### Added

- `apps/worker/src/orchestrator.ts` — run-level DAG execution: topological
  traversal, condition branching with transitive `skipped`, retries (3
  attempts, backoff) with every attempt persisted, cooperative
  cancellation via `cancelRequested`, reverse-order compensation
  (`compensated` vs `failed`), and idempotent resume (succeeded/skipped
  steps never re-executed). All status writes go through the state
  machines in `state.ts`.
- Tests for the orchestrator: happy path, condition branching, transient
  retry recovery, compensation success and failure, mid-run cancellation,
  restart/duplicate-delivery resume, tenant isolation (repo total now 51).

### Changed

- `packages/shared`: status enums (`RUN/STEP/ATTEMPT/WORKFLOW`) are now
  the single source of truth; `node.type` validates against `STEP_KINDS`;
  edges accept optional `branch`; nodes accept optional `label`/`position`;
  added `workflowDraftSchema` (zero-node drafts, D3) and `WorkflowNode`/
  `WorkflowEdge` type exports.
- `apps/worker/src/main.ts`: consumes `{ runId, tenantId }` jobs
  (contract 5.2) instead of per-step payloads; connects MongoDB via
  `connectWorkflowRepository` (`ensureIndexes` on startup); BullMQ
  `lockDuration 120000` / `lockRenewTime 30000`.
- `handlers.ts`: `compensate()` performs concrete simulated undo actions
  (`cancel_http_side_effect`, named `compensationAction`) and supports
  simulated compensation failure (`compensateShouldFail`).
- `packages/data`: attempts persist `kind: execute|compensate` with
  attempt-scoped status and `error: { message }`, unique key is now
  `(runId, stepId, kind, attempt)`; runs carry `cancelRequested` and
  `error`; new `step_states` persistence for the timeline/resume;
  `requestRunCancellation`; `connectWorkflowRepository` helper.
- Root `postinstall` also builds `@workflow/data`.

## 2026-11-12 — Merged to `dev` + README "What we have done now"

- PRs #1 (orchestration foundation) and #2 (tenant-scoped persistence)
  merged into `dev`, so today's commits are visible on the integration
  branch (they previously lived only on the feature branches).
- README gained a dated **"What we have done now"** section summarising
  the delivered work, verification results, and next steps.

## 2026-11-12 — Tenant-scoped persistence layer (Member 4)

Branch: `feat/data-tenant-repository` (stacked on
`feat/orchestration-state-and-handlers`, PR into that branch until it merges)

### Added

- New package `packages/data` (`@workflow/data`):
  - `src/types.ts` / `src/schemas.ts` — document types and Zod schemas for
    organizations, memberships, workflows, immutable versions, runs, step
    attempts, and audit events (status names mirror `apps/worker/src/state.ts`).
  - `src/repository.ts` — the `WorkflowRepository` contract: every method is
    tenant-scoped, cross-tenant access returns null/empty, publishing freezes
    an immutable version, run creation is idempotent per idempotency key,
    and step attempts are keyed by `runId + stepId + attempt`.
  - `src/memory.ts` — in-memory implementation of the same contract, used by
    tests and Docker-free development; returns deep copies so stored
    versions cannot be mutated through a returned reference.
  - `src/mongo.ts` — MongoDB implementation plus `INDEX_SPECS` /
    `ensureIndexes`: unique `(tenantId, workflowId, version)`,
    `(tenantId, idempotencyKey)`, `(tenantId, userId)`, and
    `(runId, stepId, attempt)` indexes, tenant-first query indexes.
- Tests: tenant isolation suite (tenant B cannot read/update/publish/run
  tenant A's data), version immutability, run idempotency, duplicate-delivery
  attempt upserts, and index-contract tests — 10 new tests.

### Notes

- No Docker/MongoDB is available in the current dev sandbox, so the Mongo
  implementation is compile- and contract-tested here; live integration
  tests against Docker Compose remain a follow-up (see below).
- API routes and worker persistence wiring are the next step; routes must
  use this repository and never build raw Mongo queries.

## 2026-11-12 — Orchestration foundation (Member 3) + data model design (Member 4)

Branch: `feat/orchestration-state-and-handlers` (PR into `dev`)

### Added

- `apps/worker/src/state.ts` — run and step-attempt state machines using the
  status names agreed in `docs/TEAM_PLAN.md`. Illegal transitions throw, so
  run history cannot be corrupted by out-of-order status writes.
- `apps/worker/src/backoff.ts` — bounded exponential backoff (1s -> 2s,
  capped at 30s, 3 attempts by default) as the single source of truth for
  the retry schedule, with `shouldRetry()`.
- Real step handlers in `apps/worker/src/handlers.ts` for all five palette
  step kinds (`trigger`, `wait`, `http_request`, `condition`, `custom_task`).
  They are deterministic simulations: `shouldFail` / `mockStatus` inject the
  deliberate failure needed for the retry-and-compensation demo, and
  `http_request` / `custom_task` expose `compensate()` stubs.
- `docs/ORCHESTRATION.md` — how state, handlers, retry, and idempotency fit
  together, including the note that Member 2's enqueue code must set BullMQ
  `attempts` / `backoff` from `DEFAULT_RETRY_POLICY`.
- `docs/DATA_MODEL.md` — Member 4's MongoDB design: seven collections
  (organizations, memberships, workflows, workflow_versions, runs,
  step_attempts, audit_events), tenant-first indexes, unique version
  numbers, and the `runId + stepId + attempt` idempotency key.

### Changed

- `apps/worker/src/main.ts` — worker now logs the retry decision (attempt
  number, next delay, or "run should compensate") for every failed job,
  using `backoff.ts`. No behaviour change to job processing itself.
- `README.md` — feature table and a "Latest update" note reflect this work.

### Tests and verification

- Worker tests grew from 2 to 16 (state transitions, backoff sequence and
  cap, handler behaviour); repo total is now 25 tests, all passing.
- Worker `npm test` script now also runs `state.test.js` and
  `backoff.test.js`.
- Verified before pushing: `npm run build`, `npm test`, and
  `npm run check` (svelte-check) all pass.

### Not in this change (next steps)

- MongoDB persistence for runs/attempts and transition enforcement (Week 3).
- Implementing the `docs/DATA_MODEL.md` schemas and tenant-scoped
  repository (Member 4, Week 1–2).
- API enqueue of step jobs with idempotency keys (Member 2 + 3, Week 3).
