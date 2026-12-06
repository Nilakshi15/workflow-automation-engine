# Orchestration (Member 3)

How the worker executes workflow steps: state machines, registered handlers,
and the retry/backoff policy. Code lives in `apps/worker/src/`:

| File | What it owns |
|---|---|
| `orchestrator.ts` | Run-level DAG execution engine: traversal, branching, retry, cancellation, compensation, resume |
| `state.ts` | Run and step state machines (legal transitions); status enums live in `@workflow/shared` |
| `handlers.ts` | Registered step handlers — the only code a workflow can invoke |
| `backoff.ts` | Bounded exponential backoff and the retry decision |
| `main.ts` | BullMQ consumer: connects MongoDB, runs `ensureIndexes`, feeds `{ runId, tenantId }` jobs to the orchestrator; wires startup + periodic recovery and graceful shutdown |
| `recovery.ts` | Stale-run sweep: finds pending/running/compensating runs past the cutoff and resumes them with bounded concurrency; emits per-sweep metrics |
| `logger.ts` | Structured JSON logging (`level`, `message`, run/tenant/step context) for worker, orchestrator, and recovery |
| `demo.test.ts` | Executable Week 3/4 demo scenarios (success, retry-then-success, compensated failure) run via `npm run demo` |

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
calls in reverse completion order when a run cannot finish. `http_request`
and `custom_task` perform a concrete simulated undo (for example
`cancel_http_side_effect`) persisted as a `kind: "compensate"` attempt, and
`compensateShouldFail: true` simulates a failing undo.

## Retry and backoff

`backoff.ts` is the single source of truth for the retry schedule:

- `DEFAULT_RETRY_POLICY`: 3 total attempts, delays 1s -> 2s, capped at 30s.
- Delay after failed attempt N: `min(maxDelayMs, baseDelayMs * multiplier ** (N - 1))`.
- `shouldRetry(attempt)` / `computeBackoffDelayMs(attempt)` return the
  decision and the wait; the delay is `0` when no retry remains.

Retries are owned by the orchestrator, not BullMQ: the API enqueues one
run-level job with `attempts: 1`, and `executeRun` applies
`DEFAULT_RETRY_POLICY` per step, persisting every attempt. This keeps the
retry schedule, backoff timing, and attempt history in MongoDB (the source
of truth) instead of hidden inside the queue.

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

## Known limits (by design for the MVP)

- Handlers are deterministic simulations — no real HTTP calls and no real
  external side effects; compensation undoes the simulated effect only.
  Arbitrary user-authored code is out of scope (see the security decision
  in `docs/TEAM_PLAN.md` section 3).
- Live-Mongo/Redis integration under Docker Compose is verified on team
  machines; the automated suites run against the in-memory repository,
  which implements the same `WorkflowRepository` contract.

## Week 4 acceptance verification (Member 3)

Every orchestration acceptance criterion in `docs/TEAM_PLAN.md` section 10
is proven by an automated test — no manual-only claims:

| Criterion | Proven by |
|---|---|
| A worker restart does not silently mark unfinished work complete | `recovery.test.ts` sweep tests; orchestrator resume tests (succeeded/skipped steps never re-executed) |
| Duplicate job delivery is safe | In-flight execution guard + 3x concurrent duplicate-delivery stress test (`orchestrator.test.ts`) |
| A failed step retries according to policy | Backoff timing/cap tests (`backoff.test.ts`, recorded-sleep orchestrator tests) |
| Exhausted retries trigger compensation in reverse order | 4-step strict reverse-order compensation test; mid-compensation crash-resume test |
| Each step transition and attempt appears in run history with a timestamp | Persisted attempts (`execute`/`compensate`) + trace events endpoint tests (API suite) |
| Runs cannot strand forever | Per-run deadline (`RUN_DEADLINE_MS`), unregistered-kind terminal failure, graceful-shutdown `interrupted` outcome, heartbeat (`touchRun`) |
| Recovery is observable | `recovery.sweep_metrics` structured log (total / byOutcome / durationMs), bounded sweep concurrency (`RECOVERY_SWEEP_CONCURRENCY`) |

Full check: `npm run build && npm test && npm run check` (118 tests +
3 e2e, all green) and `npm run demo` (34 scenario tests).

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
`run.recovery_requested`, `run.execution_interrupted`, `run.deadline_exceeded`,
`run.succeeded`, `run.compensated`, `run.failed`, `run.cancelled`.
The endpoint is paginated (`limit` default 100, max 500; `cursor` offset;
response carries `total` + `nextCursor`, `events` key unchanged).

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
