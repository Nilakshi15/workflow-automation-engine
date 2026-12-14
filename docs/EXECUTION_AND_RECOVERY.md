# Execution, Retries, Compensation & Recovery

This document details how runs transition across states, recover from failures or crashes, and stay safe under duplicate BullMQ deliveries.

## 1. Run & Step State Machines (`apps/worker/src/state.ts`)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> running
    pending --> cancelled
    running --> succeeded
    running --> failed
    running --> compensating
    running --> cancelled
    failed --> compensating
    compensating --> compensated
    compensating --> failed
    succeeded --> [*]
    compensated --> [*]
    cancelled --> [*]
```

- **Run statuses:** `pending`, `running`, `succeeded`, `failed`, `compensating`, `compensated`, `cancelled` (terminal: `succeeded`, `failed`, `compensated`, `cancelled`).
- **Step statuses:** `pending`, `running`, `succeeded`, `failed`, `compensated`, `skipped`.
- Every status write in `orchestrator.ts` is guarded by `assertRunTransition()` / `assertStepTransition()`, throwing immediately on illegal jumps (e.g., `pending -> succeeded` or `succeeded -> running`).

## 2. Bounded Retries & Backoff (`apps/worker/src/backoff.ts`)

- `DEFAULT_RETRY_POLICY`: `maxAttempts: 3`, `baseDelayMs: 1_000`, `maxDelayMs: 30_000`, `multiplier: 2`.
- Wait before retrying after failed attempt $N$ (1-based):
  $$\text{delay}(N) = \min(\text{maxDelayMs},\; \text{baseDelayMs} \times \text{multiplier}^{N - 1})$$
  With defaults: **1s** after attempt 1, **2s** after attempt 2, **0ms** (no retry left) after attempt 3.
- Every attempt is persisted via `upsertStepAttempt(tenantId, runId, stepId, attemptNo, { kind: "execute", ... })` before and after execution.

## 3. Reverse-Order Saga Compensation

```mermaid
flowchart TD
    StepFail["Step exhausts maxAttempts (or unregistered kind / deadline exceeded)"] --> HasComp{"Any completed steps with\nhandler.compensate()?"}
    HasComp -->|"No"| RunFailed["Transition run -> failed\nAudit: run.failed"]
    HasComp -->|"Yes"| RunComp["Transition run -> compensating"]
    RunComp --> Loop["Iterate completed steps in REVERSE execution order\n(skip already-compensated steps)"]
    Loop --> Undo["Invoke handler.compensate(context)\nPersist attempt (kind: 'compensate')"]
    Undo -->|"Succeeds"| MarkStep["recordStepStatus(..., 'compensated')"]
    MarkStep --> More{"More compensable steps?"}
    More -->|"Yes"| Loop
    More -->|"No"| RunCompDone["Transition run -> compensated\nAudit: run.compensated"]
    Undo -->|"Throws"| UndoFail["Transition run -> failed\nAudit: run.failed (compensation_failed)"]
```

- Execution completion order is persisted via attempt timestamps and restored deterministically on recovery using `(earliest succeeded finishedAt, topologicalOrder index)` tie-breaking.
- When compensation succeeds for all compensable steps, the run ends `compensated`; if any `compensate()` fails (e.g., `compensateShouldFail: true`), the run ends `failed`.

## 4. Cooperative Cancellation & Run Deadlines

- **Cooperative Cancellation:** `POST /api/runs/:id/cancel` sets `cancelRequested: true`. The worker checks `cancellationRequested()` at safe boundaries: before each step, before each retry, and before marking a run `succeeded` after the final step. When set, the run transitions to `cancelled` and audits `run.cancelled`.
- **Per-Run Wall-Clock Deadline:** `RUN_DEADLINE_MS` (default `600_000` ms / 10 min) is anchored at persisted `startedAt` (so resumed runs keep their original budget). On expiry at a safe boundary, the worker audits `run.deadline_exceeded` and runs compensation.

## 5. Duplicate-Job Delivery Safety

1. **Enqueue Deduplication:** `apps/api/src/server.ts` passes `jobId: runId` to `queue.add(...)` with bounded retention (`removeOnComplete`, `removeOnFail`).
2. **Same-Process Concurrency Guard:** `executionsInFlight` (`orchestrator.ts`) keys active executions by `${tenantId}\0${runId}`. A concurrent duplicate delivery awaits the in-flight execution, then re-reads the run (returning `"already-terminal"`).
3. **Cross-Process Idempotent Resume:** `executeRun` skips any step whose persisted `step_states` status is `succeeded`, `skipped`, or `compensated`, and `upsertStepAttempt` keys attempts uniquely by `(runId, stepId, kind, attempt)`.

## 6. Worker-Restart Recovery & Graceful Shutdown

- **Graceful Shutdown:** `SIGINT`/`SIGTERM` aborts `shutdownController.signal` in `apps/worker/src/main.ts`. In-flight runs stop cleanly at the next step/retry boundary with outcome `"interrupted"`, leaving the run in `running` and auditing `run.execution_interrupted`.
- **Interrupted Attempts:** On resume, any `step_attempts` left in `"running"` by a crashed worker are closed as `"failed"` (`"Attempt interrupted: worker stopped before it finished."`, audited as `step.attempt_interrupted`), and the step retries under its retry budget.
- **Condition Branch Restoration:** Resumed runs restore `conditionResults` from persisted succeeded `execute` attempts so condition nodes are never re-evaluated.
- **Active Heartbeats:** `touchRun(tenantId, runId)` refreshes `updatedAt` at every step/retry boundary so active long-running workflows are never mistaken for stale.
- **Startup & Periodic Recovery Sweeps (`recovery.ts`):** `recoverStaleRuns()` queries `listStaleRuns(now - 60_000)` for `pending | running | compensating` runs, resumes them using a bounded pool (`RECOVERY_SWEEP_CONCURRENCY`, default `4`), emits `RecoverySweepMetrics`, and skips overlapping ticks in `startPeriodicRecovery()` (`RECOVERY_SWEEP_INTERVAL_MS`, default `60_000` ms).
