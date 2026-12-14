# Worker & Orchestration Engine

The background execution engine lives in `apps/worker/src/` and consumes run-level jobs (`{ runId, tenantId }`) from BullMQ/Redis while persisting every transition and attempt in MongoDB via `@workflow/data`.

## 1. Module Responsibilities

| File | Responsibility |
|---|---|
| `apps/worker/src/main.ts` | Connects MongoDB (`connectWorkflowRepository` + `ensureIndexes`), runs startup recovery sweep, starts periodic recovery (`startPeriodicRecovery`), runs BullMQ `Worker` (`lockDuration: 120_000`, `lockRenewTime: 30_000`), handles `SIGINT`/`SIGTERM` graceful shutdown |
| `apps/worker/src/orchestrator.ts` | `executeRun()`: loads run and immutable version, restores resume state, walks DAG in topological order, handles condition branching, retries with backoff, polls `cancelRequested`, enforces run deadline, runs reverse-order compensation |
| `apps/worker/src/handlers.ts` | Registered `StepHandler` implementations (`execute` and optional `compensate`) — the only code a workflow may invoke |
| `apps/worker/src/state.ts` | Run (`RUN_TRANSITIONS`) and step (`STEP_TRANSITIONS`) state machines with `assertRunTransition` / `assertStepTransition` |
| `apps/worker/src/backoff.ts` | Deterministic bounded exponential backoff (`DEFAULT_RETRY_POLICY`, `computeBackoffDelayMs`, `shouldRetry`) |
| `apps/worker/src/recovery.ts` | `recoverStaleRuns()` bounded-concurrency sweep (`RECOVERY_SWEEP_CONCURRENCY`), `startPeriodicRecovery()`, `RecoverySweepMetrics` |
| `apps/worker/src/logger.ts` | `createStructuredLogger()`: JSON line logger carrying `ts`, `level`, `event`, and merged context (`service`, `runId`, `tenantId`) |

## 2. Registered Step Handlers

Workflows reference step kinds from `STEP_KINDS` (`@workflow/shared`) and never carry executable scripts. `getHandler(kind)` rejects unregistered kinds; during execution, an unregistered kind fails the step terminally, records `run.failed` (`reason: "unregistered_step_kind"`), and triggers compensation for completed steps.

| Step Kind | Execution Behaviour | Compensation Behaviour | Key Config Fields |
|---|---|---|---|
| `trigger` | Entry point; returns `{ triggered: true }` | None | `event` (`manual \| webhook \| schedule`) |
| `wait` | Sleeps for `min(durationMs, 30_000)` ms (`MAX_WAIT_MS`) | None | `durationMs` (number >= 0, default `0`) |
| `http_request` | Deterministic simulated HTTP call with latency/timeout (`DEFAULT_HTTP_TIMEOUT_MS = 5000`) | Simulated cancel/void (`cancel_http_side_effect`) | `method`, `url`, `mockStatus` (>= 400 fails), `mockDelayMs`, `timeoutMs`, `shouldFail`, `failureMessage`, `compensateShouldFail` |
| `condition` | Evaluates boolean branch decision (`"true"` or `"false"`) | None | `expression`, `result` (boolean, default `true`) |
| `custom_task` | Simulated task work; supports deliberate failure injection | Named undo (`config.compensationAction` or `"undo_custom_task"`) | `taskName`, `compensationAction`, `shouldFail`, `failureMessage`, `compensateShouldFail` |

## 3. DAG Traversal & Condition Branching

1. `topologicalOrder(definition)` (`@workflow/shared`) orders nodes via Kahn's algorithm.
2. For each node, `isReachable(nodeId)` checks incoming edges:
   - Nodes with no incoming edges (entry triggers/roots) are reachable.
   - Otherwise, at least one incoming edge must have a `succeeded` source; if the source is a `condition` node and the edge declares `branch`, the edge's `branch` (`"true"` or `"false"`) must match the persisted condition output.
3. Unreachable nodes are recorded as `skipped` transitively without calling any handler.

## 4. Structured Trace Events & JSON Logs

- **Persisted audit trace events (`audit_events`):** Recorded via `recordAuditEvent` (best-effort) and exposed through `GET /api/runs/:id/events`:
  `workflow.published`, `run.started`, `run.cancel_requested`, `run.execution_started`, `run.execution_resumed`, `step.attempt_interrupted`, `run.recovery_requested`, `run.execution_interrupted`, `run.deadline_exceeded`, `run.succeeded`, `run.compensated`, `run.failed`, `run.cancelled`.
- **Worker JSON logs (`logger.ts`):** Every log line is a single JSON object containing `ts`, `level`, `event`, and context (`service`, `runId`, `tenantId`, `stepId`, `attempt`, metrics, or serialized error).
