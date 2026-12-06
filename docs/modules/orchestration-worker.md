# Orchestration & Worker Module (`apps/worker`)

**Owner:** Ruthvik (Member 3)
**Stack:** Node.js, TypeScript, BullMQ, ioredis, `@workflow/data`, `@workflow/shared`

## Core Components

- `apps/worker/src/state.ts`: Enforces legal run (`pending -> running -> succeeded | compensating | cancelled`, `compensating -> compensated | failed`) and step (`pending -> running | skipped`, `running -> succeeded | failed`, `failed -> running`, `succeeded -> compensated`) transitions via `assertRunTransition` / `assertStepTransition`.
- `apps/worker/src/backoff.ts`: `DEFAULT_RETRY_POLICY` (3 max attempts, 1s base delay, 2x multiplier, 30s cap) with `shouldRetry()` and `computeBackoffDelayMs()`.
- `apps/worker/src/handlers.ts`: Registry of deterministic step handlers for `trigger`, `wait` (capped at `MAX_WAIT_MS` 30s), `http_request` (with `mockDelayMs` and `timeoutMs` budget), `condition` (`result` boolean), and `custom_task`, plus `compensate()` undo handlers.
- `apps/worker/src/orchestrator.ts`: `executeRun()` engine:
  - Per-process `inFlightRuns` map preventing concurrent duplicate-delivery races.
  - Closes orphaned `running` attempts left by crashed workers as `failed` (`step.attempt_interrupted`).
  - Restores execution order (earliest succeeded finish timestamp + topological tie-break `topoIndex`) and condition branch outcomes from persisted attempts.
  - Walks the DAG in `topologicalOrder`, marking unreachable conditional branches `skipped`.
  - Heartbeats (`touchRun`) and checks cooperative cancellation, `AbortSignal` (`interrupted`), and `RUN_DEADLINE_MS` at step/retry boundaries.
  - Handles unregistered step kinds as terminal step failures (`unregistered_step_kind`) triggering compensation instead of stranding the run.
  - Runs reverse-order `compensate()` on completed compensable steps, ending as `compensated` or `failed`.
- `apps/worker/src/recovery.ts`: `recoverStaleRuns` (bounded concurrency pool via `RECOVERY_SWEEP_CONCURRENCY`, default 4, emitting `RecoverySweepMetrics`) and `startPeriodicRecovery`.
- `apps/worker/src/logger.ts`: Structured JSON line logger (`ts`, `level`, `event`, `runId`, `tenantId`, `stepId`).
- `apps/worker/src/main.ts`: Connects MongoDB (`ensureIndexes`), runs startup recovery, starts periodic recovery, consumes `{ runId, tenantId }` BullMQ jobs (`lockDuration: 120000`, `lockRenewTime: 30000`), and handles `SIGINT`/`SIGTERM` graceful shutdown.

## Testing

- `npm test -w @workflow/worker`: runs `backoff.test.ts`, `handlers.test.ts`, `logger.test.ts`, `orchestrator.test.ts`, `recovery.test.ts`, `state.test.ts`, and `demo.test.ts` (**59 tests**).
- `npm run demo`: builds and executes `demo.test.js`, `recovery.test.js`, and `orchestrator.test.js`.
