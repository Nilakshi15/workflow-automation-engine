# Workflow Automation Engine

A multi-tenant workflow and saga engine. Users design workflows as directed acyclic graphs (DAGs) on a
visual canvas, publish them as immutable versions, and run them in the background with retries,
exponential backoff, and reverse-order compensation when a step fails.

> **Project status (Week 1–3 consolidated, 2026-12-05):** Week 1, Week 2, and Week 3
> features are implemented, integrated, and tested across web, API, worker, data, and shared
> contracts. Full manager-ready progress reports, architecture docs, and API references live in
> [`docs/README.md`](docs/README.md) and [`UPDATES.md`](UPDATES.md). Week 4 focus is live
> Docker Compose end-to-end rehearsal and presentation prep (see [`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md)).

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
- Design notes in [`docs/ORCHESTRATION.md`](docs/ORCHESTRATION.md).

**Data & tenancy — `packages/data` (`@workflow/data`)**
- Zod document schemas and types for organizations, memberships,
  workflows, immutable versions, runs, step attempts, and audit events.
- A tenant-scoped `WorkflowRepository`: every call takes `tenantId`,
  cross-tenant access returns null/empty, publishing freezes an immutable
  version, run creation is idempotent per idempotency key, and step
  attempts are keyed by `runId + stepId + attempt`.
- In-memory implementation (tests, Docker-free development) and a MongoDB
  implementation with tenant-first and unique indexes
  (`ensureIndexes`). Data model in [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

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
| Per-step NodeInspector, condition branch routing, client validation & node highlighting | Implemented |
| Graph validation: duplicate IDs, dangling edges, cycle detection (`POST /api/workflows/validate`) | Implemented |
| Shared graph contract (Zod schemas and types) used by web, API, and worker | Implemented |
| Draft saving, immutable published versions, and version read endpoints | Implemented |
| Organization/tenant model, membership verification (`AUTH_MODE=dev`), and cross-tenant `404` isolation | Implemented |
| Workflow/run API: CRUD, publish, idempotent run start (202/200/409), history, timeline, paginated trace events, cancel | Implemented |
| Worker execution engine: DAG traversal, branching, retry/backoff, HTTP timeout, reverse-order compensation | Implemented |
| Resilience & observability: bounded-concurrency recovery sweep, metrics, run deadline, heartbeat, graceful shutdown, JSON logs | Implemented |
| Run history filters, live 2s polling timeline UI, and cancellation confirmation modal | Implemented |
| MongoDB and Redis via Docker Compose (single-node replica set) | Implemented |
| Live Docker Compose rehearsal, JWT auth replacement, and real external step integrations | Week 4 / Post-MVP |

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
│   ├── web/                    # SvelteKit 2 + Svelte 5 frontend
│   │   ├── src/routes/         #   /, /workflows, /workflows/[id], /runs, /runs/[id], /api/* proxy
│   │   ├── src/lib/components/ #   TopBar, Sidebar, PageHeading, StepPalette, CanvasPanel,
│   │   │                       #   WorkflowStepNode, NodeInspector, ValidationPanel, RunPanel,
│   │   │                       #   ExecutionTimeline, Toast
│   │   ├── src/lib/            #   editor.svelte.ts, api.ts, run-status.ts, timeline.ts, validation.ts, steps.ts, sample.ts
│   │   └── test/               #   editor, lifecycle, validation, execution tests
│   ├── api/                    # Express 5 REST API
│   │   └── src/                #   app.ts, server.ts, config.ts, http.ts, workflows/routes.ts (+ tests)
│   └── worker/                 # BullMQ worker and DAG saga engine
│       └── src/                #   main.ts, orchestrator.ts, recovery.ts, handlers.ts, state.ts, backoff.ts, logger.ts (+ tests)
├── packages/
│   ├── shared/                 # Graph schemas, types, validation, topologicalOrder (@workflow/shared)
│   ├── data/                   # Tenant-scoped persistence: schemas, indexes, memory/Mongo repositories (@workflow/data)
│   └── config/                 # tsconfig base, Zod environment loading (@workflow/config)
├── tests/
│   └── e2e-integration.test.ts # End-to-end HTTP + orchestrator integration tests
├── docs/                       # Manager-ready reports, architecture, module docs, API contract
├── docs-site/                  # Static indocs search/chat portal
├── docker-compose.yml          # MongoDB 8 (replica set rs0), Redis 7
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
git clone https://github.com/Nilakshi15/workflow-automation-engine.git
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
| `WORKFLOW_QUEUE_NAME` | `workflow-runs` | api, worker | BullMQ queue name |
| `RECOVERY_SWEEP_INTERVAL_MS` | `60000` | worker | Periodic stale-run recovery sweep interval |
| `RUN_DEADLINE_MS` | `600000` | worker | Max wall-clock duration per run before compensation |
| `RECOVERY_SWEEP_CONCURRENCY` | `4` | worker | Parallel lanes in stale-run recovery sweep |
| `AUTH_MODE` | `dev` | api | `dev` checks membership (`demo-tenant`/`demo-user`); `header` trusts `X-Tenant-Id` |
| `API_URL` | `http://localhost:4000` | web | Where the web server forwards `/api/*` |
| `JWT_SECRET` | placeholder | reserved | Reserved for future JWT authentication |

The API and worker connect to MongoDB via `@workflow/data` (calling `ensureIndexes` on startup).
When MongoDB is unavailable during local API development, `apps/api/src/server.ts` logs a warning
and falls back to `InMemoryWorkflowRepository`.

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
npm test              # all workspace unit tests + E2E integration tests
npm run test:e2e      # end-to-end HTTP + orchestrator integration tests
npm run demo          # builds & runs Week 3 demo, recovery, and orchestrator suites
npm run build         # compiles every workspace
```

## Using the application

1. Open http://localhost:5173. The dashboard summarizes workflows and recent executions; open `/workflows`
   or `/workflows/new` to edit a workflow in the studio.
2. **Add & configure steps:** add steps from the left palette, drag nodes, connect handles (including
   condition `true`/`false` branches), and configure properties or failure-injection flags in `NodeInspector`.
3. **Validate, save & publish:** validate the DAG (`POST /api/workflows/validate`), save the draft (`PUT`),
   and publish an immutable version (`POST /publish`).
4. **Run & monitor:** start a run (`Idempotency-Key` per click) and watch live 2-second updates in `RunPanel`,
   `/runs` (filtered by status or workflow), or `/runs/[id]` (`ExecutionTimeline` with retries and compensation).

### API

Full endpoint reference: [`docs/API/api-contract.md`](docs/API/api-contract.md).

| Method | Path | Description |
|---|---|---|
| `GET` | `/health/live`, `/health/ready` | Liveness and store-backed readiness probes |
| `POST` | `/api/workflows/validate` | Validate a workflow graph |
| `POST` / `GET` | `/api/workflows` | Create draft / list workflows |
| `GET` / `PUT` | `/api/workflows/:id` | Read / update draft workflow |
| `POST` | `/api/workflows/:id/publish` | Validate and publish an immutable version |
| `GET` | `/api/workflows/:id/versions`, `/:version` | List / read immutable published versions |
| `POST` | `/api/workflows/:id/runs` | Start a run (`Idempotency-Key` required) |
| `GET` | `/api/runs`, `/api/runs/:id` | Run history (filtered/paginated) and step timeline |
| `GET` | `/api/runs/:id/events` | Paginated audit trace events |
| `POST` | `/api/runs/:id/cancel` | Request cooperative cancellation |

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

| Member | Name | Role | Progress Report |
|---|---|---|---|
| Member 1 | Nilakshi Patil | Frontend & Team Leader | [`docs/member-progress/member-1-frontend.md`](docs/member-progress/member-1-frontend.md) |
| Member 2 | Moulya | Backend API | [`docs/member-progress/member-2-backend-api.md`](docs/member-progress/member-2-backend-api.md) |
| Member 3 | Ruthvik | Orchestration & Worker | [`docs/member-progress/member-3-orchestration-worker.md`](docs/member-progress/member-3-orchestration-worker.md) |
| Member 4 | Shriyash (see report note) | Data and tenancy | [`docs/member-progress/member-4-data-tenancy.md`](docs/member-progress/member-4-data-tenancy.md) |
| Member 5 | Priya | Integration and delivery | [`docs/member-progress/member-5-integration-delivery.md`](docs/member-progress/member-5-integration-delivery.md) |

Full documentation index: [`docs/README.md`](docs/README.md). Roadmap: [`docs/TEAM_PLAN.md`](docs/TEAM_PLAN.md). Contribution rules: [`CONTRIBUTING.md`](CONTRIBUTING.md).
