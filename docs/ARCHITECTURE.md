# System Architecture

The **Workflow Automation Engine** is a multi-tenant directed acyclic graph (DAG) workflow and saga execution platform organized as an npm workspaces monorepo (`apps/*` and `packages/*`).

## 1. Overall System Architecture

```mermaid
flowchart LR
    Browser["Browser (FlowForge UI)"]
    Web["apps/web\n(SvelteKit 2 + Svelte 5 + Svelte Flow)"]
    API["apps/api\n(Express 5 REST API + Zod)"]
    Mongo[("MongoDB 8\n(Replica Set rs0 — Source of Truth)")]
    Redis[("Redis 7\n(BullMQ Job Queue)")]
    Worker["apps/worker\n(BullMQ Consumer + DAG Orchestrator)"]

    Browser -->|"HTTP / UI"| Web
    Web -->|"/api/* proxy (API_URL)"| API
    API -->|"Tenant-scoped reads/writes"| Mongo
    API -->|"Enqueue { runId, tenantId }\n(jobId = runId)"| Redis
    Redis -->|"At-least-once job delivery"| Worker
    Worker -->|"Persist step states, attempts,\nheartbeats & audit events"| Mongo
```

### Shared Workspace Packages

| Package | Purpose | Consumers |
|---|---|---|
| `packages/shared` (`@workflow/shared`) | Zod graph schemas (`workflowDraftSchema`, `workflowDefinitionSchema`), `STEP_KINDS`, status enums (`RUN_STATUSES`, `STEP_STATUSES`, `ATTEMPT_STATUSES`), `validateWorkflowGraph()`, `topologicalOrder()` | `apps/web`, `apps/api`, `apps/worker`, `packages/data` |
| `packages/data` (`@workflow/data`) | Tenant-scoped `WorkflowRepository` contract, `MongoWorkflowRepository`, `InMemoryWorkflowRepository`, Zod document schemas, `INDEX_SPECS` / `ensureIndexes()`, `seedDemoTenant()`, `seedDemoData()` | `apps/api`, `apps/worker` |
| `packages/config` (`@workflow/config`) | Shared TypeScript base config (`tsconfig.base.json`), Zod-validated environment loaders (`loadApiConfig()`, `loadWorkerConfig()`) loading root `.env` | `apps/api`, `apps/worker` |

## 2. Core Architectural Invariants

1. **MongoDB is the source of truth; Redis/BullMQ only delivers work.** All workflow definitions, immutable published versions, run statuses, step states, step attempts, and audit events live in MongoDB. If Redis is flushed or a job is lost, the worker's startup and periodic recovery sweeps (`apps/worker/src/recovery.ts`) resume stranded runs from MongoDB.
2. **At-least-once delivery with idempotent execution.** Duplicate BullMQ deliveries are safe: `executeRun()` serializes concurrent same-process deliveries via an in-flight map (`executionsInFlight`), skips steps already `succeeded`/`skipped`/`compensated`, and keys every attempt uniquely by `(runId, stepId, kind, attempt)`.
3. **Registered handlers only.** Workflows reference declarative step kinds (`trigger`, `http_request`, `condition`, `wait`, `custom_task`). Arbitrary user-supplied code execution (e.g., Node Worker Threads or `eval`) is explicitly rejected for security isolation.
4. **Immutable published versions.** Saving a draft updates `workflows.draft` only; publishing freezes a copy into `workflow_versions` (`(tenantId, workflowId, version)` unique index) and increments `latestVersion`. Existing versions never change.
5. **Tenant isolation at every layer.** Every API route under `/api/workflows` (except `/validate`) and `/api/runs` enforces tenant context (`makeRequireTenant`), every repository method requires `tenantId` first, and cross-tenant resource lookups return `404` rather than `403` to avoid leaking resource existence.
6. **Run-level queue jobs.** `POST /api/workflows/:id/runs` creates the run document in MongoDB first, then enqueues a single `{ runId, tenantId }` BullMQ job (`jobId: runId`). The worker loads the immutable version and walks the DAG in topological order.

## 3. Workflow Publishing & Execution Lifecycle

```mermaid
sequenceDiagram
    actor User
    participant Web as apps/web (SvelteKit)
    participant API as apps/api (Express)
    participant DB as MongoDB (@workflow/data)
    participant Q as Redis / BullMQ
    participant W as apps/worker

    User->>Web: Design DAG on Svelte Flow canvas
    Web->>API: PUT /api/workflows/:id (save draft)
    API->>DB: updateDraft(tenantId, workflowId, draft)
    DB-->>API: WorkflowDoc (status: draft)

    User->>Web: Click Publish
    Web->>API: POST /api/workflows/:id/publish
    API->>API: Validate workflowDefinitionSchema + validateWorkflowGraph()
    API->>DB: publishVersion(tenantId, workflowId, userId)
    API->>DB: recordAuditEvent("workflow.published")
    DB-->>API: WorkflowVersionDoc (immutable vN)

    User->>Web: Click Run Workflow (generates Idempotency-Key)
    Web->>API: POST /api/workflows/:id/runs (Idempotency-Key)
    API->>DB: createRun(tenantId, workflowId, version, idempotencyKey)
    API->>DB: recordAuditEvent("run.started")
    API->>Q: queue.add("run", { runId, tenantId }, { jobId: runId })
    API-->>Web: 202 Accepted { run }

    Q->>W: Deliver { runId, tenantId }
    W->>DB: Load run + immutable version + prior step states
    loop Topological DAG walk
        W->>DB: touchRun() heartbeat + check cancelRequested / deadline / signal
        W->>W: Execute registered StepHandler (with bounded retries)
        W->>DB: upsertStepAttempt() + recordStepStatus()
    end
    W->>DB: updateRunStatus("succeeded" | "compensated" | "failed" | "cancelled")
    W->>DB: recordAuditEvent("run.<outcome>")

    loop Every 2s until terminal
        Web->>API: GET /api/runs/:id & GET /api/runs/:id/events
        API-->>Web: Live step attempts, status & audit trace
    end
```

## 4. Tenant Isolation & Data Access Flow

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> Proxy["SvelteKit /api/* Forwarder\n(forwards X-Tenant-Id, X-User-Id, Idempotency-Key)"]
    Proxy --> Mw["makeRequireTenant(deps)"]
    Mw -->|"Missing X-Tenant-Id (or X-User-Id in dev mode)"| E401["401 unauthenticated"]
    Mw -->|"AUTH_MODE=dev: getMembership(tenantId, userId) == null"| E403["403 forbidden"]
    Mw -->|"Authorized"| Route["Express Route Handler (tenantId attached)"]
    Route --> Repo["WorkflowRepository.<method>(tenantId, ...)"]
    Repo -->|"Query scoped by { tenantId, ... }"| Mongo[("MongoDB Collections")]
    Mongo -->|"Owned by another tenant -> null / []"| E404["404 workflow_not_found / run_not_found"]
```

## 5. Related Documentation

- [API Reference](API_REFERENCE.md)
- [Database Schema](DATABASE_SCHEMA.md)
- [Multi-Tenancy & Isolation](TENANCY.md)
- [Worker & Orchestration](WORKER_AND_ORCHESTRATION.md)
- [Execution, Retries, Compensation & Recovery](EXECUTION_AND_RECOVERY.md)
- [Deployment Guide](DEPLOYMENT.md)
- [Environment Variables](ENVIRONMENT_VARIABLES.md)
