# Updates and Changes Log

A running, human-readable record of what changed in this repository, newest
first. Every pull request should add an entry here so teammates can see at a
glance what landed without reading the full git history. For the formal
roadmap see `docs/TEAM_PLAN.md`.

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
