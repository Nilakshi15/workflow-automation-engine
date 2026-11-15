# Workflow Automation Engine

A multi-tenant workflow and saga engine. Users design workflows as directed acyclic graphs (DAGs) on a
visual canvas, publish them as immutable versions, and run them in the background with retries,
exponential backoff, and reverse-order compensation when a step fails.

> **Project status:** this repository is the team's starter. Sections below marked **Implemented**
> work today; sections marked **Planned** are the four-week MVP roadmap in
> [`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md).

> **Latest update (2026-11-13):** API + execution engine — workflow CRUD,
> publish, run start/timeline/cancel endpoints (API Contract v1.1 §7 error
> format, `X-Tenant-Id` dev tenant header, `Idempotency-Key` run creation)
> on top of the worker DAG engine, which consumes run-level
> `{ runId, tenantId }` jobs and walks the whole DAG
> (topological order, condition branching, retries with persisted attempts,
> cooperative cancellation, reverse-order compensation, idempotent resume),
> following API Contract v1.1. Details in
> [`docs/modules/worker.md`](docs/modules/worker.md) and [`UPDATES.md`](UPDATES.md).

## What we have done now (2026-11-12)

Work from Members 3 (orchestration) and 4 (data & tenancy), delivered in
PRs #1 and #2 and merged into `dev`:

**Orchestration — `apps/worker`**
- Run and step-attempt state machines (`state.ts`) using the agreed status
  names; illegal transitions throw instead of corrupting run history.
- Registered handlers for all five palette step kinds (`trigger`, `wait`,
  `http_request`, `condition`, `custom_task`) — deterministic simulations
  with deliberate-failure injection for the retry/compensation demo, and
  `compensate()` stubs for saga undo.
- Bounded exponential backoff (`backoff.ts`: 1s -> 2s, capped at 30s)
  wired into the worker's retry logging.
- Design notes in [`docs/modules/worker.md`](docs/modules/worker.md).

**Data & tenancy — `packages/data` (`@workflow/data`)**
- Zod document schemas and types for organizations, memberships,
  workflows, immutable versions, runs, step attempts, and audit events.
- A tenant-scoped `WorkflowRepository`: every call takes `tenantId`,
  cross-tenant access returns null/empty, publishing freezes an immutable
  version, run creation is idempotent per idempotency key, and step
  attempts are keyed by `runId + stepId + attempt`.
- In-memory implementation (tests, Docker-free development) and a MongoDB
  implementation with tenant-first and unique indexes
  (`ensureIndexes`). Data model in [`docs/modules/data.md`](docs/modules/data.md).

**Verification:** `npm run build` passes for every workspace, `npm test`
passes 35/35 (data 10, shared 5, API 4, worker 16), and `npm run check`
(svelte-check) reports 0 errors. Full history of changes is in
[`UPDATES.md`](UPDATES.md).

**Execution engine — `apps/worker` (2026-11-13, API Contract v1.1)**
- Run-level BullMQ jobs (`{ runId, tenantId }`); the worker connects to
  MongoDB via `@workflow/data` and runs `ensureIndexes` on startup.
- DAG orchestrator (`orchestrator.ts`): topological traversal, `condition`
  branch routing with unchosen branches `skipped`, per-step retries with
  every attempt persisted (`execute`/`compensate` kinds), cooperative
  cancellation via `cancelRequested`, and reverse-order compensation
  ending runs as `compensated` or `failed`.
- Idempotent resume: succeeded/skipped steps are never re-executed after
  a duplicate delivery or worker restart; all status writes are guarded
  by the state machines, whose enums now live in `@workflow/shared`.
- Shared contract: `node.type` is enforced against `STEP_KINDS`, edges
  support `branch`, and nodes support optional `label`/`position`.

**Still to do (next):** tenant membership verification + real auth
(replacing the `X-Tenant-Id` dev stand-in, D4), frontend run/publish UI,
and live-Mongo/Redis integration tests under Docker Compose.

## Documentation

Full docs live in [`docs/`](docs/ARCHITECTURE.md) — start with
`docs/ARCHITECTURE.md` (map), `docs/SETUP.md` (running), `docs/TECHNICAL.md`
(conventions), `docs/FAQ.md`, and per-owner files in `docs/modules/`.
A searchable docs website with an AI chatbot (algorithm mode with no API
key, plus Gemini/Ollama/LM Studio options) is in `docs-site/` and
publishes via GitHub Pages (`node scripts/build-docs-index.mjs` rebuilds
its index).

## Problem statement

Business processes such as order fulfilment span several systems: reserve stock, charge a payment,
create a shipment. Any step can fail midway. Hand-written glue code tends to hide ordering rules, lose
state when a process restarts, and leave half-finished work behind (stock reserved, payment never
captured).

This project makes the process explicit and recoverable:

- the order of steps is a validated graph, not scattered code;
- every run and every attempt is persisted, so progress survives restarts;
- failures are retried within bounds, and completed steps are undone in reverse order when a run cannot
  finish;
- each organization's data is isolated from every other organization's.

## Key features

| Feature | Status |
|---|---|
| Visual workflow canvas: add steps from a palette, drag, connect, delete | Implemented |
| Step palette with search (Trigger, HTTP request, Condition, Wait, Custom task) | Implemented |
| Graph validation: duplicate IDs, dangling edges, cycle detection (`POST /api/workflows/validate`) | Implemented |
| Shared graph contract (Zod schemas and types) used by web, API, and worker | Implemented |
| Worker process consuming a BullMQ queue through a registered-handler registry | Implemented |
| Handlers for all step kinds (trigger, wait, HTTP mock, condition, custom task) with failure injection | Implemented |
| Run/step state machines guarding every status transition (`apps/worker/src/state.ts`) | Implemented |
| Retry policy: bounded exponential backoff, 1s -> 2s capped at 30s (`apps/worker/src/backoff.ts`) | Implemented |
| Health endpoints (`/health/live`, `/health/ready`) | Implemented |
| MongoDB and Redis via Docker Compose (single-node replica set) | Implemented |
| MongoDB data model and tenant-isolation design ([`docs/modules/data.md`](docs/modules/data.md)) | Implemented (`@workflow/data`) |
| Tenant-scoped repository: draft save, immutable publish, idempotent runs and attempts | Implemented (`@workflow/data`; API wiring Week 2) |
| Draft saving and immutable published versions | Repository implemented; API routes planned (Week 2) |
| Organization/tenant model with tenant-scoped queries | Repository implemented; auth/middleware planned (Weeks 1-2) |
| Worker execution engine: DAG traversal, branching, persisted attempts/step state, resume | Implemented |
| Workflow/run API: CRUD, publish, idempotent run start (202), timeline, cancel request | Implemented |
| Compensation execution and idempotent step-attempt persistence | Implemented (worker) |
| Run filters, cancellation, structured logs, worker-restart recovery | Planned (Week 4) |

## Technology stack

- **Frontend:** SvelteKit 2, Svelte 5, TypeScript, Tailwind CSS 4, Svelte Flow (`@xyflow/svelte`)
- **API:** Node.js, Express 5, TypeScript, Zod
- **Worker:** Node.js, TypeScript, BullMQ, ioredis
- **Data:** MongoDB 8 (source of truth), Redis 7 (queue)
- **Tooling:** npm workspaces monorepo, Docker Compose, Node's built-in test runner

## Architecture overview

```text
 Browser
    |  (SvelteKit app: canvas, validation, run views)
    v
 apps/web  ──  /api/* forwarded by a SvelteKit server route  ──>  apps/api  (Express, REST)
                                                                      |
                                       ┌──────────────────────────────┤
                                       v                              v
                                   MongoDB                     Redis / BullMQ queue
                          (workflows, versions, runs,                 |
                           attempts, audit events)                    v
                                       ^                        apps/worker
                                       └──────── persists step state ─┘
                                               (registered handlers only)

 packages/shared  : workflow graph schemas, types, validation   (used by web, api, worker)
 packages/config  : tsconfig base + validated environment loading (used by api, worker)
```

Design rules:

- **MongoDB is the source of truth.** Redis/BullMQ only delivers work.
- **At-least-once delivery.** A job may be delivered twice, so each step attempt is keyed by
  `runId + stepId + attempt` and is idempotent.
- **Registered handlers only.** Workflows reference step kinds (`trigger`, `http_request`, `wait`, ...);
  the worker runs only handlers it has registered. Workflows never carry executable code. Node Worker
  Threads are not a security sandbox, so arbitrary user scripts are out of scope.
- **Immutable versions.** Publishing creates a new version; editing a draft never changes a published
  one.
- **Tenant isolation.** Every workflow and run query is scoped by organization.

## Project structure

```text
workflow-automation-engine/
├── apps/
│   ├── web/                    # SvelteKit frontend
│   │   ├── src/routes/         #   pages, layout, and the /api/* forwarding route
│   │   ├── src/lib/components/ #   TopBar, PageHeading, StepPalette, CanvasPanel, Toast
│   │   ├── src/lib/            #   editor state, API client, step catalog, sample graph
│   │   └── src/app.css         #   design system styles + Tailwind
│   ├── api/                    # Express REST API
│   │   └── src/                #   app.ts, server.ts, config.ts, workflows/routes.ts
│   └── worker/                 # BullMQ worker and step-handler registry
│       └── src/                #   main.ts, handlers.ts, state.ts, backoff.ts (+ tests)
├── packages/
│   ├── shared/                 # Graph schemas, types, validation (@workflow/shared)
│   ├── data/                   # Tenant-scoped persistence: schemas, indexes, repository (@workflow/data)
│   └── config/                 # tsconfig base, environment loading (@workflow/config)
├── docs/
│   ├── ARCHITECTURE.md         # System map + links to module docs
│   ├── SETUP.md                # Install, env, running the stack
│   ├── TECHNICAL.md            # Shared conventions (contract, statuses, errors)
│   ├── FAQ.md                  # Common questions (also powers the docs chatbot)
│   ├── TEAM_PLAN.md            # Team plan, roadmap, and collaboration workflow
│   └── modules/                # Per-owner docs: shared, worker, data, api, web
├── docker-compose.yml          # MongoDB (replica set), Redis
├── .env.example
├── CONTRIBUTING.md
├── UPDATES.md                  # Running log of changes, newest first
├── package.json                # npm workspaces and scripts
└── README.md
```

## Prerequisites

- Node.js 20 or newer (developed and tested on Node 22)
- npm 10 or newer
- Docker with Docker Compose (for MongoDB and Redis)
- Git

## Installation and setup

```bash
git clone https://github.com/<your-org>/workflow-automation-engine.git
cd workflow-automation-engine

cp .env.example .env          # PowerShell: Copy-Item .env.example .env
npm install                   # installs all workspaces and builds the shared packages
docker compose up -d          # starts MongoDB (replica set rs0) and Redis
```

The MongoDB replica-set initializer can take a few seconds on first start. Check it with
`docker compose ps`; `mongodb` should report `healthy`.

## Environment variables

All services read the repository-root `.env` file. Never commit `.env`.

| Variable | Default | Used by | Purpose |
|---|---|---|---|
| `NODE_ENV` | `development` | all | `development`, `test`, or `production` |
| `PORT` | `4000` | api | API listen port |
| `MONGODB_URI` | `mongodb://localhost:27017/workflow_engine?replicaSet=rs0` | api, worker | MongoDB connection string |
| `REDIS_URL` | `redis://localhost:6379` | api, worker | Redis connection string |
| `WORKER_CONCURRENCY` | `4` | worker | Jobs processed in parallel |
| `WORKFLOW_QUEUE_NAME` | `workflow-runs` | worker | BullMQ queue name |
| `API_URL` | `http://localhost:4000` | web | Where the web server forwards `/api/*` |
| `JWT_SECRET` | placeholder | reserved | Reserved for authentication work |

The API and worker currently validate `MONGODB_URI` and `REDIS_URL` but do not open a MongoDB
connection yet; persistence arrives with the Week 1-2 data work.

## Running the project

Run each command in its own terminal from the repository root.

```bash
npm run dev:api       # Express API on http://localhost:4000
npm run dev:worker    # BullMQ worker (needs Redis)
npm run dev:web       # SvelteKit dev server on http://localhost:5173
```

Docker services:

```bash
npm run infra:up      # docker compose up -d
npm run infra:down    # docker compose down
docker compose logs -f mongodb redis
```

Production-style build:

```bash
npm run build                                   # builds shared, api, worker, web
node apps/api/dist/server.js                    # API
node apps/worker/dist/main.js                   # worker
API_URL=http://localhost:4000 node apps/web/build/index.js   # web on port 3000
```

If you change a type or schema in `packages/shared`, rebuild it so the API and worker pick it up:
`npm run build -w @workflow/shared`.

### Checks and tests

```bash
npm run check         # svelte-check (type-checks the SvelteKit app)
npm test              # shared graph validation, API endpoint, and worker handler tests
npm run build         # compiles every workspace
```

## Using the application

1. Open http://localhost:5173. The studio loads a sample **Order fulfillment** workflow
   (Order received → Reserve inventory → Charge payment → Create shipment).
2. **Add steps:** click a step in the left palette (use the search box to filter). New steps appear on
   the canvas.
3. **Move steps:** drag nodes. Pan and zoom with the canvas, the controls, or the minimap.
4. **Connect steps:** drag from a step's right-hand handle to another step's left-hand handle. The
   connection defines the order in which steps run.
5. **Delete:** select a node or connection and press `Backspace` or `Delete`.
6. **Validate:** click **Validate workflow**. The graph is checked by the API, which reports duplicate
   IDs, connections to missing steps, and cycles. A valid graph shows "Workflow is valid"; an invalid
   one explains what to fix.

Saving drafts, publishing versions, starting runs, and the run timeline are on the roadmap (see
[`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md)).

### API

| Method | Path | Description |
|---|---|---|
| `GET` | `/health/live` | Liveness |
| `GET` | `/health/ready` | Readiness |
| `POST` | `/api/workflows/validate` | Validate a workflow graph |

Example:

```bash
curl -s -X POST http://localhost:4000/api/workflows/validate \
  -H 'content-type: application/json' \
  -d '{"name":"demo","nodes":[{"id":"a","type":"trigger"},{"id":"b","type":"wait"}],"edges":[{"id":"e1","from":"a","to":"b"}]}'
# {"valid":true,"nodeCount":2}
```

Responses: `200` valid, `422` graph issues (`duplicate_node_id`, `duplicate_edge_id`,
`missing_node_reference`, `cycle`), `400` malformed request body.

## Team contributions

| Member | Role | Owns |
|---|---|---|
| Member 1 | Frontend | SvelteKit app, workflow canvas, validation feedback, run timeline UI |
| Member 2 | Backend API | Express API, request contracts, workflow lifecycle, run start/cancel |
| Member 3 | Orchestration | Worker, BullMQ queue, saga state machine, retry/backoff, compensation |
| Member 4 | Data and tenancy | MongoDB schemas, indexes, tenant membership and isolation, audit events |
| Member 5 | Integration and delivery | Monorepo, Docker Compose, shared contracts, CI, end-to-end tests, docs |

Responsibilities, weekly milestones, and the collaboration workflow are in
[`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md). Contribution rules are in [`CONTRIBUTING.md`](CONTRIBUTING.md).
