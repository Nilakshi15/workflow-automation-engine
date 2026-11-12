# Orchestration (Member 3)

How the worker executes workflow steps: state machines, registered handlers,
and the retry/backoff policy. Code lives in `apps/worker/src/`:

| File | What it owns |
|---|---|
| `state.ts` | Run and step-attempt state machines (legal transitions) |
| `handlers.ts` | Registered step handlers — the only code a workflow can invoke |
| `backoff.ts` | Bounded exponential backoff and the retry decision |
| `main.ts` | BullMQ consumer wiring the three together |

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

## What is not built yet

- Persisting runs/attempts and enforcing transitions against MongoDB (Week 3).
- Topological DAG traversal of a published version inside the worker.
- Real HTTP calls and real compensation side effects.
- Worker-restart recovery of unfinished runs (Week 4).
