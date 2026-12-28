# Workflow Automation Engine (FlowForge)

**Workflow Automation Engine (FlowForge)** is a multi-tenant directed acyclic graph (DAG) workflow designer and background saga orchestration platform. Users visually author multi-step workflows on an interactive canvas, validate graph structure, publish immutable workflow versions, execute runs asynchronously through Redis/BullMQ, and monitor step attempts, retries, reverse-order compensation, and audit trace events in real time.

> **Live Demo & Project Status (`v1.0.0`):** Deployed and verified end-to-end on free-tier cloud infrastructure. All **6 workspaces build cleanly**, **186/186 automated unit and E2E tests pass**, `svelte-check` reports **0 errors and 0 warnings**, and real asynchronous workflow execution (`trigger -> reserve -> charge -> notify`) has been verified in the **live cloud demo** across Vercel, Render, MongoDB Atlas, Upstash Redis, and BullMQ.

---

## Live Demo

| Service | Public URL | Platform |
|---|---|---|
| **Frontend (FlowForge Studio)** | **[https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)** | Vercel (Free Hobby Tier) |
| **Backend REST API** | [https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com) | Render (Free Web Service) |
| **API Liveness Check** | [`/health/live`](https://workflow-automation-engine-tpw5.onrender.com/health/live) | Express Health Endpoint |
| **DB Readiness Check** | [`/health/ready`](https://workflow-automation-engine-tpw5.onrender.com/health/ready) | MongoDB Atlas Ping |
| **GitHub Repository** | [Nilakshi15/workflow-automation-engine](https://github.com/Nilakshi15/workflow-automation-engine) | Source & Docs |

> **Demo Notes:** The frontend uses relative `/api/*` requests proxied server-side by SvelteKit to the Render backend. Demo mode (`AUTH_MODE=dev`, `SEED_DEMO_DATA=true`) loads seeded sample workflows and runs under `demo-tenant` / `demo-user` automatically. Because the backend runs on Render's **Free** tier, it spins down after 15 minutes of inactivity — the first request after sleep may take **~30–60 seconds** to wake up.

---

## Table of Contents

- [Live Demo](#live-demo)
- [1. Problem Statement & Objectives](#1-problem-statement--objectives)
- [2. Key Features & Implemented Functionality](#2-key-features--implemented-functionality)
- [3. Technology Stack](#3-technology-stack)
- [4. System Architecture](#4-system-architecture)
- [5. Complete Request & Execution Flow](#5-complete-request--execution-flow)
- [6. Module Architecture](#6-module-architecture)
- [7. Important Folders & File Structure](#7-important-folders--file-structure)
- [8. API Endpoint Documentation](#8-api-endpoint-documentation)
- [9. Workflow Lifecycle & Run Status Definitions](#9-workflow-lifecycle--run-status-definitions)
- [10. Retries, Recovery & Reverse-Order Compensation](#10-retries-recovery--reverse-order-compensation)
- [11. Multi-Tenancy & Data Isolation](#11-multi-tenancy--data-isolation)
- [12. Docker Infrastructure](#12-docker-infrastructure)
- [13. Prerequisites & Environment Setup](#13-prerequisites--environment-setup)
- [14. Step-by-Step Local Setup & Exact Run Commands (PowerShell)](#14-step-by-step-local-setup--exact-run-commands-powershell)
- [15. Testing & Verification](#15-testing--verification)
- [16. Running the Demonstration & Example Workflow](#16-running-the-demonstration--example-workflow)
- [17. Architecture & Design Decisions](#17-architecture--design-decisions)
- [18. Team Contributions & Responsibilities](#18-team-contributions--responsibilities)
- [19. Known Limitations & Future Improvements](#19-known-limitations--future-improvements)
- [20. Live Cloud Demo Deployment](#20-live-cloud-demo-deployment)
- [21. Troubleshooting](#21-troubleshooting)

---

## 1. Problem Statement & Objectives

### Problem Statement

Multi-step business processes—such as reserving inventory, charging a payment gateway, and creating a shipment—can fail midway due to transient outages or downstream errors. When orchestration is written as ad-hoc inline code:
- Execution order and conditional branching are hidden inside application code.
- Worker crashes or restarts lose in-flight progress.
- Naive retries risk duplicating side effects.
- Terminal failures leave earlier side effects unrolled-back.
- Shared multi-tenant platforms risk leaking data across customer organizations.

### Project Objectives

1. Provide a **visual DAG editor** with node/edge validation and server-authoritative cycle detection.
2. Separate mutable **drafts** from **immutable published versions**.
3. Execute runs asynchronously via **BullMQ / Redis** while keeping **MongoDB** as the single source of truth.
4. Persist every run state, step state, step attempt (`execute` / `compensate`), and audit event for live observability.
5. Enforce **bounded exponential-backoff retries**, **reverse-order saga compensation**, **cooperative cancellation**, **duplicate-job safety**, and **worker-restart recovery**.
6. Enforce strict **tenant isolation** across HTTP middleware, repository methods, MongoDB indexes, and background recovery.

---

## 2. Key Features & Implemented Functionality

| Feature Area | Status | What Is Actually Implemented |
|---|---|---|
| **Visual DAG Studio (`apps/web`)** | Implemented | Drag-and-drop Svelte Flow canvas (`StepPalette`, `CanvasPanel`, `NodeInspector`, `WorkflowStepNode`), per-step configuration for all 5 step kinds, live client validation + server 422 highlighting, draft save (`PUT /api/workflows/:id`), immutable publish (`POST /api/workflows/:id/publish`), and **Versions** inspection modal |
| **Monitoring & History (`apps/web`)** | Implemented | Dashboard (`/`), `/workflows` catalog, `/runs` history with status chips, workflow filter, client-side text search & date presets, `Load More Runs` pagination, `/runs/[id]` 2s live polling (tab-visibility aware + sequence-guarded), `ExecutionTimeline`, and paginated **Audit Trace Events** tab |
| **REST API (`apps/api`)** | Implemented | 15 Express 5 endpoints covering `/health/live`, `/health/ready`, graph validation, workflow CRUD, publishing, versions, idempotent run creation (`Idempotency-Key`), run history, run detail timeline, paginated audit events, and cooperative cancellation |
| **Background Worker (`apps/worker`)** | Implemented | BullMQ worker (`{ runId, tenantId }`), registered step handlers (`trigger`, `wait`, `http_request`, `condition`, `custom_task`), Kahn topological traversal, condition branching (`skipped` transitive marking), 3-attempt exponential backoff, reverse-order compensation, cooperative cancel, `RUN_DEADLINE_MS`, active heartbeats, startup & periodic recovery sweeps, graceful shutdown, structured JSON logging |
| **Multi-Tenant Data (`packages/data`)** | Implemented | `WorkflowRepository` interface with `MongoWorkflowRepository` (8 collections, compound/unique indexes) and `InMemoryWorkflowRepository`, membership-checked `AUTH_MODE=dev`, `404` non-disclosure across tenants, idempotent `seedDemoData` (`npm run seed`) |
| **Simulated Handlers vs Real External Calls** | MVP Boundary | `http_request` and `custom_task` are deterministic simulations (`mockStatus`, `mockDelayMs`, `shouldFail`, `compensateShouldFail`) rather than live external HTTP/payment integrations |
| **Production Auth (JWT/OIDC)** | Planned | Replaced for MVP by `AUTH_MODE=dev` (membership check via `X-Tenant-Id` + `X-User-Id`) and `AUTH_MODE=header` (trusted proxy header) |

---

## 3. Technology Stack

Verified directly from root and workspace `package.json` manifests:

| Layer | Technologies & Versions | Why It Is Used |
|---|---|---|
| **Frontend (`@workflow/web`)** | SvelteKit 2 (`^2.0.0`), Svelte 5 (`^5.25.0`), TypeScript (`^5.9.0`), Tailwind CSS 4 (`^4.0.0`), `@xyflow/svelte` (`^1.0.0`), Vite 7 (`^7.0.0`), `@sveltejs/adapter-vercel` (`^6.3.5`, active), `@sveltejs/adapter-node` (`^5.0.0`, container/Node builds) | Reactive UI (`$state`/`$derived`/`$effect`), interactive DAG canvas, and server-side `/api/*` proxy forwarding |
| **Backend API (`@workflow/api`)** | Node.js (`>=20`, CI & cloud demo on Node 22), Express 5 (`^5.1.0`), TypeScript (`^5.9.0`), Zod (`^4.1.12` via `@workflow/shared`) | REST routing, schema validation, tenant context middleware, and uniform §7 error responses |
| **Worker (`@workflow/worker`)** | Node.js, TypeScript, BullMQ (`^5.0.0`), `ioredis` (`^5.0.0`) | Reliable background job delivery, lock renewal, DAG orchestration, retries, and compensation |
| **Database (`@workflow/data`)** | MongoDB 8 (Atlas M0 in live cloud demo; `mongo:8` replica set `rs0` locally), `mongodb` official driver (`^6.0.0`), Zod (`^4.1.12`) | Authoritative document persistence, unique indexes (`(tenantId, idempotencyKey)`, `(tenantId, workflowId, version)`), and runtime document validation |
| **Queue** | Redis 7 (Upstash Redis TLS `rediss://` in live cloud demo; `redis:7-alpine` AOF locally) | At-least-once BullMQ job transport (`workflow-runs` queue) |
| **Cloud Hosting (Free Tier)** | Vercel (Frontend), Render Free Web Service (Express API + BullMQ Worker), MongoDB Atlas M0, Upstash Redis Free | Zero-cost public demo deployment with HTTPS endpoints and managed persistence/queueing |
| **Monorepo & Testing** | npm workspaces (`packages/*`, `apps/*`), `tsx` (`^4.20.0`), `node --test`, `svelte-check` (`^4.0.0`), Docker Compose, GitHub Actions | Single-repo shared types, fast zero-framework-overhead tests, and reproducible local infrastructure |

---

## 4. System Architecture

```mermaid
flowchart LR
    Browser["Browser (FlowForge UI)"]
    Web["apps/web (Vercel)\nSvelteKit 2 + Svelte 5 + Svelte Flow\n(/api/* server proxy -> API_URL)"]
    API["apps/api (Render)\nExpress 5 REST API\n(makeRequireTenant + Zod)"]
    Mongo[("MongoDB 8\n(Atlas M0 / local rs0)\nSource of Truth\n8 Collections + Indexes")]
    Redis[("Redis 7\n(Upstash TLS / local AOF)\nBullMQ Queue\n(Job Transport Only)")]
    Worker["apps/worker (Render)\nBullMQ Consumer + DAG Orchestrator\n+ Recovery Sweeps"]
    Shared["packages/shared (@workflow/shared)\nZod Schemas, STEP_KINDS, Statuses, DAG Validation"]
    Config["packages/config (@workflow/config)\nValidated Root .env Loaders"]

    Browser -->|"HTTPS UI & /api/*"| Web
    Web -->|"Proxied REST + Tenant Headers"| API
    API -->|"Tenant-scoped reads/writes (@workflow/data)"| Mongo
    API -->|"Enqueue { runId, tenantId } (jobId = runId)"| Redis
    Redis -->|"At-least-once delivery"| Worker
    Worker -->|"Persist step states, attempts, heartbeats & events"| Mongo
    Shared -.->|"Shared contract"| Web
    Shared -.->|"Shared contract"| API
    Shared -.->|"Shared contract"| Worker
    Config -.->|"Env config"| API
    Config -.->|"Env config"| Worker
```

> **Live Cloud Demo Topology (Free Tier):** In the live cloud demo, `apps/web` is hosted on **Vercel** (`@sveltejs/adapter-vercel`), while `apps/api` and `apps/worker` run side-by-side inside a single **Render Free Web Service** connected to **MongoDB Atlas (M0 Free)** and **Upstash Redis (Free TLS)**. Locally, all services run via `npm run dev:*` backed by `docker-compose.yml`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for sequence diagrams of publishing, execution, compensation, and tenant isolation.

---

## 5. Complete Request & Execution Flow

1. **Authoring & Validation:** In the browser (`apps/web`), the user builds a DAG on the Svelte Flow canvas. Client-side validation (`apps/web/src/lib/validation.ts`) gives immediate feedback; clicking **Validate** sends `POST /api/workflows/validate` through SvelteKit's `/api/*` proxy (`apps/web/src/routes/api/[...path]/+server.ts`) to `apps/api`, which runs `workflowDefinitionSchema` + `validateWorkflowGraph()` from `@workflow/shared`.
2. **Draft Save & Immutable Publish:** Saving calls `POST /api/workflows` or `PUT /api/workflows/:id`, updating `workflows.draft`. Clicking **Publish** calls `POST /api/workflows/:id/publish`, which enforces full graph validity, writes an insert-only document into `workflow_versions`, increments `latestVersion`, and appends a `workflow.published` audit event.
3. **Run Dispatch:** Clicking **Run workflow** generates a UUID `Idempotency-Key` and sends `POST /api/workflows/:id/runs`. `apps/api` inserts the `runs` document (`status: "pending"`) in MongoDB **first**, logs `run.started`, and then enqueues `{ runId, tenantId }` in BullMQ (`jobId: runId`) before returning `202 Accepted`.
4. **Worker Execution:** `apps/worker` receives `{ runId, tenantId }`, loads the run and its immutable `workflow_versions` snapshot from MongoDB, transitions the run to `running`, and walks `topologicalOrder(definition)` step-by-step using registered handlers in `apps/worker/src/handlers.ts`, recording `step_attempts`, `step_states`, heartbeats (`touchRun`), and `audit_events`.
5. **Live UI Updates:** While the run status is non-terminal (`pending`, `running`, `compensating`), `/runs/[id]` polls `GET /api/runs/:id` and `GET /api/runs/:id/events` every 2 seconds (pausing on hidden tabs and guarding against out-of-order responses) until a terminal status is reached.

---

## 6. Module Architecture

### Frontend (`apps/web`)
- **State Store (`src/lib/editor.svelte.ts`):** Manages editable Svelte Flow `nodes`/`edges`, dirty tracking (`saveStatus`), client & server validation highlighting, and live `stepExecutionMap` decoupled from saved graph state.
- **API Client (`src/lib/api.ts`):** Wraps `fetch("/api/...")`, injects `X-Tenant-Id` / `X-User-Id` from `localStorage` (defaulting to `demo-tenant` / `demo-user`), and maps non-2xx JSON bodies into `ApiError`.
- **Pages & Components:** Dashboard (`+page.svelte`), Workflows (`/workflows`, `/workflows/[id]`), Run History (`/runs` + `run-filters.ts`), Run Detail (`/runs/[id]` + `ExecutionTimeline.svelte`), `PageHeading.svelte` (Versions modal), `NodeInspector.svelte`, `Sidebar.svelte` (tenant switcher & mobile drawer).

### Backend API (`apps/api`)
- **App & Server (`src/app.ts`, `src/server.ts`):** Configures optional `CORS_ORIGIN`, `256kb` JSON limit, uniform error handler (`src/http.ts`), MongoDB connection with `InMemoryWorkflowRepository` fallback when Docker is offline, BullMQ `Queue` with bounded job retention (`removeOnComplete` / `removeOnFail`), demo data auto-seeding, and `SIGINT`/`SIGTERM` graceful shutdown.
- **Routes (`src/workflows/routes.ts`):** Enforces `makeRequireTenant` (`AUTH_MODE=dev` membership check or `AUTH_MODE=header`), validates payloads with `@workflow/shared`, handles concurrent `Idempotency-Key` conflicts (`409 idempotency_key_conflict`), and maps cross-tenant lookups to `404`.

### Worker & Orchestration (`apps/worker`)
- **Consumer (`src/main.ts`):** Runs startup stale-run recovery, starts non-overlapping `startPeriodicRecovery`, consumes BullMQ jobs (`lockDuration: 120_000`, `lockRenewTime: 30_000`), and aborts active runs cleanly at step boundaries on `SIGINT`/`SIGTERM`.
- **Orchestrator (`src/orchestrator.ts`):** Serializes same-process duplicate deliveries (`executionsInFlight`), closes orphaned `running` attempts on resume, restores `condition` branch decisions from persisted attempts, enforces `RUN_DEADLINE_MS` and `cancelRequested`, retries via `backoff.ts`, and executes reverse-order `compensate()` via `handlers.ts`.

### Database & Tenancy (`packages/data`)
- **Repository Contract (`src/repository.ts`):** Single persistence API (`WorkflowRepository`) where every tenant-facing method accepts `tenantId` first.
- **Implementations (`src/mongo.ts`, `src/memory.ts`):** `MongoWorkflowRepository` manages 8 collections, creates `INDEX_SPECS` via `ensureIndexes()`, uses `$set`/`$setOnInsert` disjoint upserts, and catches Mongo duplicate key `11000` races. `InMemoryWorkflowRepository` mirrors the exact contract using `structuredClone`.
- **Seeding (`src/seed.ts`, `src/seed-cli.ts`):** Idempotently seeds `demo-tenant` / `demo-user` plus 4 workflows and 3 historical runs.

### Redis & BullMQ Responsibilities
- **Transport Only:** Redis/BullMQ transports `{ runId, tenantId }` notifications (`jobId: runId` deduplicates enqueues). Redis is **never** the source of truth; if Redis is flushed or an enqueue fails after DB insert, `recoverStaleRuns()` recovers stranded runs from MongoDB.

---

## 7. Important Folders & File Structure

```text
workflow-automation-engine/
├── apps/
│   ├── web/                    # SvelteKit 2 + Svelte 5 UI, /api/* proxy, store & tests
│   ├── api/                    # Express 5 REST API, tenant middleware, server & tests
│   └── worker/                 # BullMQ consumer, DAG orchestrator, handlers, recovery & tests
├── packages/
│   ├── shared/                 # Zod graph contracts, STEP_KINDS, status enums, validateWorkflowGraph, topologicalOrder
│   ├── data/                   # WorkflowRepository, Mongo & InMemory repos, schemas, indexes, seed & isolation tests
│   └── config/                 # Shared tsconfig.base.json & Zod root .env loaders
├── tests/
│   └── e2e-integration.test.ts # Express HTTP + Repository + Orchestrator integration suite
├── docker/                     # api.Dockerfile, worker.Dockerfile, web.Dockerfile
├── docs/                       # Architecture, API reference, schema, tenancy, worker, testing, deployment, demo, final report
├── docs-site/                  # Static searchable documentation portal (indocs)
├── scripts/                    # build-docs-index.mjs and evaluate-search.mjs
├── tools/indocs-mcp/           # Optional MCP server for querying docs-index.json
├── week4-review-inputs/        # Archived Week 4 branch patches & SOURCE_MANIFEST.txt from consolidation review
├── .github/workflows/          # ci.yml (build, test, check) and pages.yml
├── docker-compose.yml          # MongoDB 8 (rs0) + mongo-init + Redis 7 (AOF) with health checks
├── .env.example                # Environment template
└── package.json                # npm workspaces & root scripts
```

---

## 8. API Endpoint Documentation

All endpoints exchange JSON and use `{ code, message, errors? }` for errors. Full payloads and examples are in [docs/API_REFERENCE.md](docs/API_REFERENCE.md).

| Method | Endpoint | Auth | Purpose & Responses |
|---|---|---|---|
| `GET` | `/health/live` | Public | Liveness check -> `200 { status: "ok" }` |
| `GET` | `/health/ready` | Public | MongoDB readiness (`repository.ping()`) -> `200 ready` or `503 not_ready` |
| `POST` | `/api/workflows/validate` | Public | Schema + DAG validation -> `200 { valid: true, nodeCount }`, `400 invalid_request`, `422 invalid_workflow_graph` |
| `POST` | `/api/workflows` | Tenant | Create draft workflow (`workflowDraftSchema`) -> `201 { workflow }` |
| `GET` | `/api/workflows` | Tenant | List tenant workflows (summary metadata) -> `200 { workflows }` |
| `GET` | `/api/workflows/:id` | Tenant | Fetch workflow & draft graph -> `200 { workflow }` / `404 workflow_not_found` |
| `PUT` | `/api/workflows/:id` | Tenant | Replace draft & sync name (versions untouched) -> `200 { workflow }` |
| `POST` | `/api/workflows/:id/publish` | Tenant | Validate full DAG, freeze immutable version, audit `workflow.published` -> `201 { workflow, version }` |
| `GET` | `/api/workflows/:id/versions` | Tenant | List immutable published versions -> `200 { versions }` |
| `GET` | `/api/workflows/:id/versions/:version` | Tenant | Inspect specific published version -> `200 { version }` / `404 version_not_found` |
| `POST` | `/api/workflows/:id/runs` | Tenant | Start run (requires `Idempotency-Key`; optional `{ versionNumber }`) -> `202` created, `200` replay, `409` conflict/unpublished |
| `GET` | `/api/runs` | Tenant | List runs filtered by `status`, `workflowId`, `limit` (`1..100`), `cursor` -> `200 { runs, nextCursor }` |
| `GET` | `/api/runs/:id` | Tenant | Run detail with topological `steps[]` & `attempts[]` -> `200 { run }` |
| `GET` | `/api/runs/:id/events` | Tenant | Paginated audit trace events (`limit` `1..500`, `cursor`) -> `200 { events, total, nextCursor }` |
| `POST` | `/api/runs/:id/cancel` | Tenant | Set `cancelRequested: true` -> `200 { run }` or `409 run_not_cancellable` if terminal |

---

## 9. Workflow Lifecycle & Run Status Definitions

- **Workflow Statuses (`WORKFLOW_STATUSES`):** `draft` (`latestVersion: null`) | `published` (`latestVersion >= 1`). Even after publishing, `workflows.draft` can be edited freely without mutating any published snapshot in `workflow_versions`.
- **Run Statuses (`RUN_STATUSES`):**
  - Active: `pending` -> `running` -> (on failure) `compensating`
  - Terminal: `succeeded`, `compensated`, `failed`, `cancelled`
- **Step Statuses (`STEP_STATUSES`):** `pending`, `running`, `succeeded`, `failed`, `compensated`, `skipped`
- **Attempt Statuses (`ATTEMPT_STATUSES`):** `running`, `succeeded`, `failed` (with `kind: "execute" | "compensate"`)

All transitions are guarded by `assertRunTransition()` and `assertStepTransition()` in `apps/worker/src/state.ts`.

---

## 10. Retries, Recovery & Reverse-Order Compensation

- **Bounded Exponential Backoff (`apps/worker/src/backoff.ts`):** `DEFAULT_RETRY_POLICY` allows `maxAttempts: 3` with `baseDelayMs: 1_000`, `multiplier: 2`, and `maxDelayMs: 30_000` (waits `1s` after attempt 1, `2s` after attempt 2).
- **Reverse-Order Compensation (`apps/worker/src/orchestrator.ts`):** If a step exhausts retries, encounters an unregistered step kind, or exceeds `RUN_DEADLINE_MS`, the run enters `compensating` and executes `handler.compensate()` across previously succeeded compensable steps in strict reverse execution order. If all undo actions succeed, the run becomes `compensated`; if any `compensate()` throws (e.g., `compensateShouldFail: true`), the run becomes `failed`.
- **Duplicate Delivery & Restart Recovery (`apps/worker/src/recovery.ts`):**
  - `executionsInFlight` serializes concurrent same-process duplicate jobs.
  - Persisted `step_states` and unique `(runId, stepId, kind, attempt)` keys prevent re-executing completed steps across processes.
  - `recoverStaleRuns()` runs on worker startup and every `RECOVERY_SWEEP_INTERVAL_MS` using bounded concurrency (`RECOVERY_SWEEP_CONCURRENCY`), closing interrupted `running` attempts, restoring `condition` branches, and resuming stranded runs under each run's own `tenantId`.

Deep dives: [docs/WORKER_AND_ORCHESTRATION.md](docs/WORKER_AND_ORCHESTRATION.md) and [docs/EXECUTION_AND_RECOVERY.md](docs/EXECUTION_AND_RECOVERY.md).

---

## 11. Multi-Tenancy & Data Isolation

- **Middleware:** `makeRequireTenant` (`apps/api/src/workflows/routes.ts`) checks `X-Tenant-Id` (and verifies `X-User-Id` against `memberships` in `AUTH_MODE=dev`, returning `401` if missing or `403` if not a member).
- **Repository & Indexes:** Every method in `WorkflowRepository` scopes queries by `tenantId`, and `INDEX_SPECS` enforces tenant-first compound/unique indexes (including `{ tenantId: 1, idempotencyKey: 1 }` and `{ tenantId: 1, workflowId: 1, version: 1 }`).
- **Non-Disclosure:** Cross-tenant lookups return `404` (`workflow_not_found`, `version_not_found`, `run_not_found`) rather than `403`.

Full details: [docs/TENANCY.md](docs/TENANCY.md) and [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md).

---

## 12. Docker Infrastructure

`docker-compose.yml` provisions:
- **`mongodb` (`mongo:8`):** Started with `--replSet rs0 --bind_ip_all`, port `27017`, persistent volume `mongo-data`, and `mongosh` ping health check.
- **`mongo-init` (`mongo:8`):** One-shot initializer (`restart: "no"`) that runs `rs.initiate({_id: 'rs0', members: [{_id: 0, host: 'localhost:27017'}]})` once `mongodb` is healthy.
- **`redis` (`redis:7-alpine`):** Append-only persistence (`--appendonly yes`), port `6379`, persistent volume `redis-data`, and `redis-cli ping` health check.

Production-style Dockerfiles (`docker/api.Dockerfile`, `docker/worker.Dockerfile`, `docker/web.Dockerfile`) are also included for container builds.

---

## 13. Prerequisites & Environment Setup

- **Node.js:** `>= 20` (tested on Node `22.19.0`)
- **npm:** `>= 10`
- **Docker Desktop:** Running Linux containers (for MongoDB 8 and Redis 7)
- **Git**

Copy `.env.example` to `.env` (never commit `.env`):

```powershell
Copy-Item .env.example .env
```

Key environment variables (full table in [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md)):

| Variable | Default | Used By | Purpose |
|---|---|---|---|
| `PORT` | `4000` (API) / `3000` (Web prod) | `api`, `web` | HTTP listen port |
| `AUTH_MODE` | `dev` | `api` | `dev` (checks `memberships`) or `header` |
| `SEED_DEMO_DATA` | `true` | `api` | Auto-seeds `demo-tenant` workflows & runs on startup |
| `CORS_ORIGIN` | _(unset)_ | `api` | Optional comma-separated allowed CORS origins |
| `MONGODB_URI` | `mongodb://localhost:27017/workflow_engine?replicaSet=rs0` | `api`, `worker`, `seed` | MongoDB replica set URI |
| `REDIS_URL` | `redis://localhost:6379` | `api`, `worker` | Redis connection URL |
| `WORKFLOW_QUEUE_NAME` | `workflow-runs` | `api`, `worker` | BullMQ queue name |
| `WORKER_CONCURRENCY` | `4` | `worker` | Concurrent jobs per worker |
| `RECOVERY_SWEEP_INTERVAL_MS` | `60000` | `worker` | Periodic recovery sweep interval (ms) |
| `RUN_DEADLINE_MS` | `600000` | `worker` | Max run duration before compensation (ms) |
| `RECOVERY_SWEEP_CONCURRENCY` | `4` | `worker` | Parallel lanes in recovery sweeps |
| `API_URL` | `http://localhost:4000` | `web` | Upstream Express API URL for `/api/*` proxy |
| `ORIGIN` | `http://localhost:3000` | `web` | Public web origin for production `adapter-node` |

---

## 14. Step-by-Step Local Setup & Exact Run Commands (PowerShell)

Run these commands from the repository root in **Windows PowerShell**:

### Step 1 — Install Dependencies & Start Docker Infrastructure

```powershell
Copy-Item .env.example .env
npm install
docker compose up -d
docker compose ps
```

Wait until `mongodb` and `redis` show `healthy` in `docker compose ps`.

### Step 2 — Verify MongoDB & Redis Connectivity

```powershell
docker exec workflow-automation-engine-mongodb-1 mongosh --quiet --eval "rs.status().ok"
docker exec workflow-automation-engine-redis-1 redis-cli ping
```

Expected output: `1` from `mongosh` and `PONG` from `redis-cli`.

### Step 3 — Start API, Worker, and Frontend in Separate VS Code Terminals

Open **three separate VS Code PowerShell terminals** at `c:\Users\DELL\workflow-automation-engine`:

```powershell
# Terminal 1 — Express REST API (http://localhost:4000)
npm run dev:api
```

```powershell
# Terminal 2 — BullMQ Worker (wait for "worker.ready" JSON log)
npm run dev:worker
```

```powershell
# Terminal 3 — SvelteKit Frontend (http://localhost:5173)
npm run dev:web
```

Open **http://localhost:5173** in your browser. (Optional manual re-seed at any time: `npm run seed`.)

### Step 4 — Stop Safely Without Losing Data

Press `Ctrl+C` in each of the three Node terminals, then run:

```powershell
docker compose down
```

Named volumes `mongo-data` and `redis-data` remain intact.

---

## 15. Testing & Verification

| Command | Verified Result | What It Runs |
|---|---|---|
| `npm run build` | Passed (all 6 workspaces) | Builds `config`, `data`, `shared`, `api`, `web` (Vite SSR + client), and `worker` |
| `npm test` | **186/186 passed** (0 failed, 0 skipped) | `@workflow/data` (27), `@workflow/shared` (9), `@workflow/api` (26), `@workflow/web` (60), `@workflow/worker` (60), `test:e2e` (4) |
| `npm run check` | **0 errors, 0 warnings** | `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json` |
| `npm run demo` | **35/35 passed** | Builds all workspaces and runs `demo.test.js`, `recovery.test.js`, and `orchestrator.test.js` |
| `node scripts/evaluate-search.mjs` | **`recall@5 = 0.90`, `MRR = 0.68` (18/20)** | BM25 retrieval evaluation over `docs-site/docs-index.json` |
| Live Docker Full-Stack Check | **11/11 scenarios passed** | Verified against live MongoDB 8 (`rs0`), Redis 7, BullMQ, `apps/api`, `apps/worker`, and `apps/web/build` |

See [docs/TESTING.md](docs/TESTING.md) for per-workspace breakdowns.

---

## 16. Running the Demonstration & Example Workflow

### Automated Rehearsal (No External Daemons Required)

```powershell
npm run demo
```

### Live Browser Walkthrough & Example Workflow

With Docker, API, Worker, and Web running on `http://localhost:5173` (`Tenant: demo-tenant`):
1. Open the seeded **Order Fulfillment Saga** (`trigger -> reserve -> charge -> notify`) or create one from the Dashboard **Order Fulfillment Saga** template.
2. **Validate** -> **Publish** (`v1`) -> **Run workflow** -> confirm **`Succeeded`**.
3. Create a draft change: on **Reserve inventory**, keep **Simulate Compensation Failure** unchecked (`compensationAction: "release_inventory"`); on **Charge payment**, enable **Simulate Task Failure** (or **Simulate Request Failure** on `http_request`), save draft, publish **`v2`**, and **Run workflow** -> watch 3 failed attempts + reverse-order undo -> **`Compensated`**.
4. Inspect **Audit Trace Events** and **Versions**, test `/runs` filters & cancellation on a `wait` workflow, and switch to `tenant-a` in the Sidebar to verify tenant isolation.

Full script: [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md).

**Example Workflow Definition (`POST /api/workflows`):**

```json
{
  "name": "Order Fulfillment Saga",
  "nodes": [
    { "id": "trigger", "type": "trigger", "label": "Order Received", "position": { "x": 80, "y": 130 }, "config": { "event": "webhook" } },
    { "id": "reserve", "type": "custom_task", "label": "Reserve Inventory", "position": { "x": 340, "y": 130 }, "config": { "taskName": "reserve_inventory", "compensationAction": "release_inventory" } },
    { "id": "charge", "type": "http_request", "label": "Charge Payment", "position": { "x": 600, "y": 130 }, "config": { "method": "POST", "url": "https://payments.example.test/charge", "mockStatus": 200 } },
    { "id": "notify", "type": "custom_task", "label": "Dispatch Shipment", "position": { "x": 860, "y": 130 }, "config": { "taskName": "dispatch_shipment", "compensationAction": "cancel_shipment" } }
  ],
  "edges": [
    { "id": "e-trigger-reserve", "from": "trigger", "to": "reserve" },
    { "id": "e-reserve-charge", "from": "reserve", "to": "charge" },
    { "id": "e-charge-notify", "from": "charge", "to": "notify" }
  ]
}
```

---

## 17. Architecture & Design Decisions

1. **MongoDB as Source of Truth, Redis as Queue Transport:** Durable run state, attempts, and audit events are always written to MongoDB first so Redis restarts or flushes never lose workflow state.
2. **Registered Step Handlers Only:** Workflows never execute arbitrary user scripts (`eval` / Worker Threads are prohibited by security design); every node `type` maps to a registered handler in `STEP_KINDS`.
3. **Run-Level BullMQ Jobs (`jobId = runId`):** Enqueueing one job per run keeps DAG traversal and condition routing deterministic inside `apps/worker`.
4. **Immutable Published Versions:** `workflow_versions` documents are insert-only (`(tenantId, workflowId, version)` unique index) so running workflows never observe mid-flight edits.
5. **Non-Disclosing Multi-Tenancy:** Authenticated cross-tenant lookups return `404` rather than `403`.

---

## 18. Team Contributions & Responsibilities

| Member | Role | Actual Scope & Verified Contributions |
|---|---|---|
| **Nilakshi Patil** (`Nilakshi15`) | Team Leader, Frontend, Integration & Deployment | App shell, Svelte Flow visual DAG editor, `NodeInspector`, client validation & highlighting, live 2s polling, `ExecutionTimeline`, Week 4 `/runs` filters, `/runs/[id]` Audit Trace Events tab, Versions modal, accessibility & responsive drawer, frontend tests, API Contract v1.1 authorship, team-wide integration & technical coordination, completion of remaining assigned Member 4 responsibilities, and live cloud demo deployment & verification |
| **Moulya** (`virtual`) | Backend API | Express 5 REST routes, Zod request validation, §7 error envelope (`sendError`/`zodErrors`), draft rename sync, immutable publish/versions, race-safe `Idempotency-Key` conflict handling (`409`), run history status filtering, cooperative cancellation (`409` on terminal), API HTTP tests, and `mongo.test.ts` unique index assertion |
| **Ruthvik** (`geethudinoyt`) | Orchestration & Worker | Run/step state machines, registered step handlers (`trigger`, `wait`, `http_request`, `condition`, `custom_task`), bounded exponential backoff, topological DAG & condition orchestrator, reverse-order compensation, cooperative cancellation, `RUN_DEADLINE_MS`, startup/periodic recovery sweeps, heartbeat, graceful shutdown, structured JSON logging, BullMQ retention, worker/demo test suites, and foundational Week 1–2 `packages/data` / `docs/DATA_MODEL.md` implementation commits |
| **Priya** (`pkpkpk182004`) | DevOps, Contracts & Documentation | GitHub Actions CI (`.github/workflows/ci.yml`), PR #13 draft update & tenant isolation API tests, `@workflow/shared` contract governance, Docker Compose health checks, provider-neutral `docker/*.Dockerfile`, Week 4 delivery documentation, Mermaid diagrams, demo script, and `build-docs-index.mjs` fix |

> **Contribution Attribution Note (Database & Multi-Tenancy — Member 4):** In the initial planning documents (`docs/API_CONTRACT.md`, `docs/TEAM_PLAN.md`), the Database & Multi-Tenancy stream (Member 4) was originally assigned to **Shriyash**. However, Shriyash did not contribute to the project implementation (no commits appear under his account in Git history). The foundational `packages/data` implementation commits were authored collaboratively under `geethudinoyt` (Ruthvik), `Nilakshi15` (Nilakshi Patil, including `upsertStepAttempt` fix `c2ad6e8`), and `virtual` (Moulya, `a5acca8`), and **Nilakshi Patil** completed the remaining assigned implementation, integration, verification, and cloud MongoDB Atlas setup.

### Integration and Technical Coordination — Nilakshi Patil

- Integrating independently developed modules across frontend, backend API, background worker, data layer, and shared contracts.
- Reviewing and combining different team members' implementations across weekly milestones (`integration/week1-complete`, `integration/week2-week3-audit`, `integration/week4-consolidation`).
- Resolving cross-module compatibility issues (API Contract v1.1 alignment, schema/status enums, route reactivity, and request/response envelopes).
- Identifying and fixing integration-related bugs (including the MongoDB `upsertStepAttempt` `$set`/`$setOnInsert` conflict and draft/run UI synchronization issues).
- Performing regression and end-to-end testing across the full stack.
- Verifying that the combined application worked correctly before delivery.
- Coordinating integration activities and maintaining a working integrated project repository.
- Completing additional implementation responsibilities originally assigned to Shriyash.

### Cloud Demo Deployment & Setup — Nilakshi Patil

- Deploying the frontend application (`apps/web`) using **Vercel** ([https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)) with workspace-aware monorepo install and build configuration.
- Deploying the backend API (`apps/api`) and BullMQ background worker (`apps/worker`) using **Render** ([https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com)) on a single free-tier Web Service.
- Configuring **MongoDB Atlas** (M0 Free cluster `workflow-cluster`) for persistent database storage with tenant-scoped indexes and `workflow_engine` database access.
- Configuring **Upstash Redis** (Free tier, TLS `rediss://`) for BullMQ job queuing.
- Managing cloud environment variables and service configuration securely without committing secrets or `.env` files.
- Troubleshooting deployment and connectivity issues (resolving Vercel workspace `postinstall` dependency resolution and Render `NODE_ENV=production` missing `@types/node` TypeScript build errors via `--include=dev`).
- Resolving Redis TLS (`rediss://` vs `redis://` `ECONNRESET`) and authentication (`WRONGPASS`) issues.
- Verifying backend health ([`/health/live`](https://workflow-automation-engine-tpw5.onrender.com/health/live)) and database readiness ([`/health/ready`](https://workflow-automation-engine-tpw5.onrender.com/health/ready)).
- Performing live cloud API testing (`/api/workflows`, `/api/runs?limit=10`, and workflow creation) both directly and through the Vercel `/api/*` proxy.
- Performing end-to-end workflow execution verification (`Order Fulfillment Saga` v1, run `849b18a7-d3ec-4359-aa42-90ea4d50e3fa`).
- Confirming successful job enqueueing (`202 Accepted` in `783 ms`), direct BullMQ worker pickup (`78 ms`), and complete step execution (`succeeded` in `401 ms`).
- Making the complete demo application publicly accessible on free-tier infrastructure.

---

## 19. Known Limitations & Future Improvements

- **Known Limitations:** Simulated `http_request`/`custom_task` handlers (no outbound network calls); membership dev auth rather than JWT/OIDC; automated CI tests run against `InMemoryWorkflowRepository` (live Mongo/Redis verified manually via Docker Compose and in the live cloud demo on MongoDB Atlas + Upstash Redis); no REST delete endpoints; offset-based pagination cursors; client-side text/date filtering on `/runs`; last-write-wins draft saves; app Dockerfiles not yet built via `docker build`; free-tier hosting constraints (Render spins down after 15 minutes of inactivity; Upstash Redis Free caps at 500,000 commands/month). See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).
- **Future Improvements:** Production JWT/OIDC authentication, sandboxed outbound webhook/HTTP connectors with secret management, optimistic locking (`ETag`) on draft saves, keyset cursor pagination, workflow/run archival or deletion, and CI service containers for automated live Mongo/Redis runs.

---

## 20. Live Cloud Demo Deployment

### Free-Tier Cloud Services

| Service | Configuration |
|---|---|
| **Frontend — Vercel** | URL: [https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app) • Root Directory: `apps/web` • Node: `22.x` • Install: `cd ../.. && npm ci --ignore-scripts` • Build: `cd ../.. && npm run build -w @workflow/shared -w @workflow/web` • Env: `API_URL=https://workflow-automation-engine-tpw5.onrender.com` |
| **API + Worker — Render** | URL: [https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com) • Free Web Service (`main`, Virginia US East) • Build: `npm ci --include=dev --ignore-scripts && npm run build -w @workflow/config -w @workflow/shared -w @workflow/data -w @workflow/api -w @workflow/worker` • Start: `bash -c "node apps/api/dist/server.js & node apps/worker/dist/main.js & wait -n"` • Health Check: `/health/live` |
| **Database — MongoDB Atlas** | M0 Free cluster (`AWS US_EAST_1`), database `workflow_engine`, configured via `MONGODB_URI` secret (never committed) |
| **Queue — Upstash Redis** | Free tier (`us-east-1`), TLS `rediss://` endpoint configured via `REDIS_URL` secret (never committed) |

- **Local Development / Demo:** Ready via `docker compose up -d` + `npm run dev:api` / `dev:worker` / `dev:web` (or built production Node scripts).
- **Full Deployment & Verification Guide:** See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 21. Troubleshooting

- **`MongoDB unavailable ... falling back to in-memory repository`:** Start Docker Desktop, run `docker compose up -d`, and confirm `docker compose ps` shows `mongodb` as `healthy`.
- **Runs stay `pending`:** Ensure `npm run dev:worker` is running and shares the same `MONGODB_URI`, `REDIS_URL`, and `WORKFLOW_QUEUE_NAME` as the API.
- **`401` / `403` after switching tenants in the UI:** In `AUTH_MODE=dev`, only `demo-tenant` / `demo-user` is seeded; switching to `tenant-a` or `tenant-b` intentionally demonstrates rejection of unauthenticated/non-member tenants. Switch back to `demo-tenant`.
- **Loopback `fetch failed` in restricted sandboxes:** `apps/api` tests and `tests/e2e-integration.test.ts` bind an ephemeral port on `127.0.0.1`; run `npm test` in a standard terminal with local loopback enabled.

---

## Documentation Index

Full technical references live under [`docs/`](docs/README.md):
[Architecture](docs/ARCHITECTURE.md) | [API Reference](docs/API_REFERENCE.md) | [Database Schema](docs/DATABASE_SCHEMA.md) | [Tenancy](docs/TENANCY.md) | [Worker & Orchestration](docs/WORKER_AND_ORCHESTRATION.md) | [Execution & Recovery](docs/EXECUTION_AND_RECOVERY.md) | [Deployment](docs/DEPLOYMENT.md) | [Testing](docs/TESTING.md) | [Demo Guide](docs/DEMO_GUIDE.md) | [Final Report](docs/FINAL_PROJECT_REPORT.md) | [Known Limitations](docs/KNOWN_LIMITATIONS.md)
