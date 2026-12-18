# Orchestration (Member 3)

How the worker executes workflow steps: state machines, registered handlers,
and the retry/backoff policy. Code lives in `apps/worker/src/`:

| File | What it owns |
|---|---|
| `orchestrator.ts` | Run-level DAG execution engine: traversal, branching, retry, cancellation, compensation, resume |
| `state.ts` | Run and step state machines (legal transitions); status enums live in `@workflow/shared` |
| `handlers.ts` | Registered step handlers — the only code a workflow can invoke |
| `backoff.ts` | Bounded exponential backoff and the retry decision |
| `main.ts` | BullMQ consumer: connects MongoDB, runs `ensureIndexes`, feeds `{ runId, tenantId }` jobs to the orchestrator |

## Status names

Agreed in `docs/TEAM_PLAN.md` section 6 and enforced by `state.ts`:

- **Run:** `pending | running | succeeded | failed | compensating | compensated | cancelled`
- **Step:** `pending | running | succeeded | failed | compensated | skipped`

## State machines

Runs move `pending -> running`, then either `-> succeeded`, or on failure
`-> failed -> compensating -> compensated` (or `-> cancelled` while active).
Terminal run states (`succeeded`, `compensated`, `cancelled`) have no exits.

Steps move `pending -> running -> succeeded | failed`. A failed step may go
back to `running` (retry); a succeeded step may go to `compensated` when the
saga undoes it in reverse order; a pending step may be `skipped`.

Any other jump (for example `pending -> succeeded`) is illegal:
`assertRunTransition` / `assertStepTransition` throw, and the
`canRunTransition` / `canStepTransition` predicates return `false`. The
persistence layer (Week 3) must route every status write through these
guards so run history can never be corrupted by an out-of-order update.

## Registered handlers

Workflows reference step *kinds* only (`STEP_KINDS` in `packages/shared`);
they never carry executable code. `getHandler(kind)` throws for an
unregistered kind. Current handlers are deterministic simulations so the
demo is repeatable — no real network calls are made:

| Kind | Behaviour | Config |
|---|---|---|
| `trigger` | Starts the run; always succeeds | — |
| `wait` | Sleeps, capped at 30s (`MAX_WAIT_MS`) | `durationMs` (default 0) |
| `http_request` | Simulated HTTP response | `url`, `method` (default `GET`), `mockStatus` (default 200; `>= 400` fails) |
| `condition` | Reports a branch decision | `result` (default `true`) |
| `custom_task` | Simulated work item | `shouldFail: true` forces failure |

Any handler accepts `shouldFail: true` / `failureMessage` for failure
injection. Handlers with side effects expose `compensate()`, which the saga
calls in reverse completion order when a run cannot finish. Today
`http_request` and `custom_task` expose compensation stubs; the side effects
are simulated, so compensation is a no-op until real integrations land.

## Retry and backoff

`backoff.ts` is the single source of truth for the retry schedule:

- `DEFAULT_RETRY_POLICY`: 3 total attempts, delays 1s -> 2s, capped at 30s.
- Delay after failed attempt N: `min(maxDelayMs, baseDelayMs * multiplier ** (N - 1))`.
- `shouldRetry(attempt)` / `computeBackoffDelayMs(attempt)` return the
  decision and the wait; the delay is `0` when no retry remains.

`main.ts` logs the retry decision (attempt, next delay, or "run should
compensate") for every failed job. When the API starts enqueueing jobs
(Week 3), the BullMQ job options `attempts` / `backoff` must be set from
`DEFAULT_RETRY_POLICY` so the queue schedule matches this module.

## Idempotency

Delivery is at-least-once, so a job may run twice. Every attempt is keyed by
`runId + stepId + attempt` (see `StepContext` in `handlers.ts`); the
persistence layer stores that key as unique (see `docs/DATA_MODEL.md`) so a
duplicate delivery updates the same attempt instead of duplicating work.

## Run-level execution (API Contract v1.1 Section 5.2)

The worker consumes one job per run — `{ runId, tenantId }` — not per-step
payloads. `main.ts` connects to MongoDB via `@workflow/data`
(`connectWorkflowRepository`, which runs `ensureIndexes`) and configures
BullMQ with `lockDuration: 120000` / `lockRenewTime: 30000` so long `wait`
steps do not cause false stalled-job redeliveries.

`executeRun()` in `orchestrator.ts` then:

1. Loads the run and its immutable published version, tenant-scoped.
2. Restores resume state from persisted step states/attempts: steps
   already `succeeded`/`skipped` are never re-executed, so duplicate
   deliveries and worker restarts are safe.
3. Walks the DAG in topological order. A step runs when at least one
   incoming edge is live (source succeeded; for `condition` sources the
   edge `branch` must match the condition result). Unreachable steps are
   marked `skipped`, transitively.
4. Runs each step through the handler registry with up to
   `DEFAULT_RETRY_POLICY.maxAttempts` (3) attempts, applying
   `computeBackoffDelayMs` between attempts and persisting every attempt
   (`kind: "execute"`, status, timestamps, `error: { message }`).
   Every status write is guarded by `assertRunTransition` /
   `assertStepTransition`.
5. Polls `cancelRequested` before each step and before each retry; at
   that safe boundary the run becomes `cancelled` (Section 5.5/D7).
6. On terminal step failure, transitions to `compensating` and invokes
   `compensate()` on already-succeeded steps in reverse execution order,
   persisting `kind: "compensate"` attempts. All succeed -> `compensated`;
   a compensation failure (or nothing compensable) -> `failed` (Section 6).

## Current MVP boundaries

- `http_request` and `custom_task` handlers remain deterministic simulations
  for repeatable retry/compensation demonstrations.
- Automated test suites run with `InMemoryWorkflowRepository`; live
  MongoDB + Redis execution is verified under Docker Compose (see
  [`docs/TESTING.md`](TESTING.md)). For the consolidated Week 4 orchestration
  guides, see [`docs/WORKER_AND_ORCHESTRATION.md`](WORKER_AND_ORCHESTRATION.md)
  and [`docs/EXECUTION_AND_RECOVERY.md`](EXECUTION_AND_RECOVERY.md).

## Recovery and audit

- Restart recovery: `apps/worker/src/recovery.ts` sweeps stale runs on startup
  (`listStaleRuns`, 60s threshold) and resumes them idempotently; every
  recovery and terminal outcome is written to the audit trail.
- Audit events: API (`workflow.published`, `run.started`,
  `run.cancel_requested`) and worker (`run.execution_*`, `run.succeeded`,
  `run.compensated`, `run.failed`, `run.cancelled`) via
  `recordAuditEvent` in `@workflow/data` (best-effort, never blocking).

Recovery runs at worker startup **and** periodically
(`RECOVERY_SWEEP_INTERVAL_MS`, default 60s) via `startPeriodicRecovery` —
non-overlapping and non-fatal — so runs stranded while the worker stays
up are resumed too.

## Trace events

Every run carries an ordered audit trace (API: workflow/run lifecycle,
worker: execution, outcomes, recovery). Fetch it with
`GET /api/runs/:id/events` (tenant-scoped; cross-tenant is 404). Event
types: `workflow.published`, `run.started`, `run.cancel_requested`,
`run.execution_started`, `run.execution_resumed`, `step.attempt_interrupted`,
`run.recovery_requested`, `run.execution_interrupted`, `run.succeeded`, `run.compensated`,
`run.failed`, `run.cancelled`.

Duplicate deliveries of the same run are guarded twice: persisted step
states make cross-process redelivery resumable, and an in-flight
execution map in the orchestrator makes concurrent same-process
deliveries wait and re-read instead of executing steps twice.

HTTP steps simulate upstream latency with `config.mockDelayMs` and a
per-attempt `config.timeoutMs` (default 5s). A latency beyond the
timeout fails that attempt after the timeout budget (never the full
latency), so the retry/backoff policy applies to slow upstreams.

Recovery also covers runs stranded mid-compensation: a recovered
`compensating` run resumes undoing the remaining steps only — steps
already compensated are skipped and no step is re-executed.

Runs have a wall-clock deadline (`RUN_DEADLINE_MS`, default 10 min),
anchored at the persisted start time so resumed runs keep their
budget. It is checked before each step and each retry; on expiry the
run compensates completed steps and ends `compensated` (or `failed`
when there is nothing to undo), auditing `run.deadline_exceeded`.
Compensation itself is always allowed to finish.

Graceful shutdown: the worker wires SIGINT/SIGTERM to an abort
signal; in-flight runs stop at the next step boundary with an
`interrupted` outcome, staying `running` so recovery resumes them
exactly where they stopped — no step duplicated or lost.

While a run executes, the orchestrator heartbeats (`touchRun`) at
every step/retry boundary, refreshing `updatedAt` without changing
status — so the recovery sweep only ever picks up genuinely stranded
runs, never a healthy long-running one.

A step kind with no registered handler is a terminal step failure
(audited `run.failed` with reason `unregistered_step_kind`): the
step is marked failed, completed steps are compensated, and the run
never strands in `running`.

Recovery sweeps (`recoverStaleRuns`) use a bounded worker pool
(`RECOVERY_SWEEP_CONCURRENCY`, default 4) so outage backlogs resume
in parallel while preserving deterministic result order and reporting
`RecoverySweepMetrics` (`total`, `byOutcome`, `durationMs`).
