# Updates and Changes Log

A running, human-readable record of what changed in this repository, newest
first. Every pull request should add an entry here so teammates can see at a
glance what landed without reading the full git history. For the formal
roadmap see `docs/TEAM_PLAN.md`.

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
