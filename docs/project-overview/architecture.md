# System Architecture

## Overview

The **Workflow Automation Engine** is a multi-tenant workflow and saga orchestration platform. Users visually design workflows as directed acyclic graphs (DAGs), save editable drafts, publish immutable workflow versions, start idempotent background runs, and monitor step-by-step execution, retries, cancellation, and reverse-order saga compensation.

```text
+-------------------------------------------------------------------------+
| Browser (SvelteKit 2 / Svelte 5 / Svelte Flow)                          |
|  - Dashboard (/), Workflows (/workflows, /workflows/[id])               |
|  - Run History & Timeline (/runs, /runs/[id])                           |
+------------------------------------+------------------------------------+
                                     |  Relative HTTP (/api/*)
                                     v
+-------------------------------------------------------------------------+
| SvelteKit Server Forwarder (apps/web/src/routes/api/[...path]/+server.ts)|
|  - Forwards headers: X-Tenant-Id, X-User-Id, Idempotency-Key            |
+------------------------------------+------------------------------------+
                                     |  API_URL (http://localhost:4000)
                                     v
+-------------------------------------------------------------------------+
| Express 5 REST API (apps/api)                                           |
|  - Tenant context & membership verification (authMode: "dev" | "header")|
|  - Workflow CRUD, graph validation, immutable publish, version reads    |
|  - Idempotent run creation, run history, timeline, cancel, trace events |
+-----------------+----------------------------------+--------------------+
                  |                                  |
                  | Reads/Writes                     | Enqueue { runId, tenantId }
                  v                                  v (jobId = runId)
+-----------------------------------+    +--------------------------------+
| MongoDB 8 (Replica Set rs0)       |    | Redis 7 / BullMQ Queue         |
|  - Source of truth                |    |  - Work delivery only          |
|  - organizations, memberships     |    +---------------+----------------+
|  - workflows, workflow_versions   |                    |
|  - runs, step_attempts            |                    v
|  - step_states, audit_events      |    +--------------------------------+
+-----------------^-----------------+    | Worker Process (apps/worker)   |
                  |                      |  - DAG Orchestrator            |
                  +----------------------+  - Registered Step Handlers    |
                  Reads version / writes |  - Retry + Exponential Backoff |
                  attempts & step states |  - Reverse-order Compensation  |
                                         |  - Concurrent Recovery Sweep   |
                                         +--------------------------------+
```

## Core Architectural Rules

1. **MongoDB is the source of truth.** Redis/BullMQ is strictly a delivery transport. Even if Redis is flushed or a job is lost, MongoDB holds run status, step states, step attempts, and audit events so the worker recovery sweep can resume stranded runs.
2. **At-least-once delivery & idempotency.**
   - Run creation is idempotent per `(tenantId, idempotencyKey)` via a unique index in MongoDB and cross-workflow collision checks (`409 idempotency_key_conflict`).
   - Step attempts are keyed uniquely by `(runId, stepId, kind, attempt)`.
   - Succeeded/skipped/compensated steps are never re-executed on duplicate job delivery or restart recovery; an in-process execution lock map (`inFlightRuns`) serializes concurrent duplicate deliveries within the same worker.
3. **Registered handlers only.** Workflows reference step kinds (`trigger`, `wait`, `http_request`, `condition`, `custom_task`) validated against `STEP_KINDS` in `@workflow/shared`. No arbitrary user scripts are evaluated. Unregistered step kinds fail terminally and trigger compensation rather than stranding runs.
4. **Immutable published versions.** Publishing validates the full DAG (cycles, dangling edges, duplicate IDs) and freezes a snapshot in `workflow_versions`. Subsequent draft updates never alter published versions.
5. **Tenant isolation.** Every repository method takes `tenantId` as its first parameter. Cross-tenant workflow, version, run, or trace event queries return `404` (`workflow_not_found` / `run_not_found`) so resource existence is never leaked.
6. **Cooperative cancellation & graceful shutdown.** `POST /api/runs/:id/cancel` sets `cancelRequested: true`; the orchestrator checks this at step and retry boundaries (plus after the final step) before marking `cancelled`. `SIGINT`/`SIGTERM` aborts an `AbortSignal` so in-flight runs stop cleanly as `interrupted` while remaining `running` for recovery.

## Execution & Recovery Lifecycle

```text
Run:  pending ──> running ──> succeeded
                     │
                     ├──(cancelRequested)──> cancelled
                     │
                     └──(step retries exhausted / deadline / unregistered kind)
                            └──> compensating ──> compensated
                                      └──(compensation error or nothing to undo)──> failed
```

- **Heartbeat:** The orchestrator calls `touchRun` at step and retry boundaries so healthy long-running runs are not mistaken for stale by the 60-second recovery window.
- **Recovery sweep:** Runs on worker startup and periodically (`RECOVERY_SWEEP_INTERVAL_MS`), using a bounded concurrency pool (`RECOVERY_SWEEP_CONCURRENCY`, default `4`) and emitting `RecoverySweepMetrics`.
