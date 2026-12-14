# Architecture

Start here. This file is the map; the detail lives in the module docs so
you (or an AI assistant) only need to read the one file relevant to a
question instead of every document in the repo.

## System overview

```mermaid
flowchart LR
  Browser[Browser / SvelteKit UI] -->|REST via /api proxy| API[Express API]
  API -->|tenant-scoped reads and writes| Mongo[(MongoDB replica set)]
  API -->|enqueue { runId, tenantId }| Queue[(Redis / BullMQ)]
  Queue --> Worker[Workflow worker]
  Worker -->|load published graph; persist run, attempts, events| Mongo
  Shared[Shared graph schemas and validation] -. contract .-> Browser
  Shared -. contract .-> API
  Shared -. contract .-> Worker
  Config[Validated environment config] -. settings .-> API
  Config -. settings .-> Worker
```

The browser builds and monitors workflows. The API validates requests and owns workflow/run lifecycle
operations. Redis transports run jobs; the worker executes registered step handlers and persists state
in MongoDB. The shared package keeps graph rules consistent across the UI, API, and worker.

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
 packages/data    : tenant-scoped persistence, MongoDB repository (used by api, worker)
 packages/config  : tsconfig base + validated environment loading (used by api, worker)
```

## Design rules

- **MongoDB is the source of truth.** Redis/BullMQ only delivers work.
- **At-least-once delivery.** A job may be delivered twice, so each step
  attempt is keyed by `runId + stepId + kind + attempt` and is idempotent.
- **Registered handlers only.** Workflows reference step kinds (`trigger`,
  `http_request`, `wait`, ...); the worker runs only handlers it has
  registered. Workflows never carry executable code.
- **Immutable versions.** Publishing creates a new version; editing a
  draft never changes a published one.
- **Tenant isolation.** Every workflow and run query is scoped by
  organization; cross-tenant resources look non-existent (404).
- **Run-level jobs.** The API creates a run in MongoDB, then enqueues one
  `{ runId, tenantId }` job; the worker loads the published version and
  walks the whole DAG (API Contract v1.1 §5.2).

## Module docs

| Area | Owner | Doc |
|---|---|---|
| Shared graph contract (`packages/shared`) | Priya / team | [modules/shared.md](modules/shared.md) |
| Worker, orchestration, retries (`apps/worker`) | Ruthvik (Member 3) | [modules/worker.md](modules/worker.md) |
| Data, MongoDB, tenancy (`packages/data`) | Ruthvik (Member 4) | [modules/data.md](modules/data.md) |
| API endpoints (`apps/api`) | Moulya (Member 2) | [modules/api.md](modules/api.md) |
| Frontend (`apps/web`) | Nilakshi (Member 1) | [modules/web.md](modules/web.md) |

## Other docs

- [SETUP.md](SETUP.md) — install, environment, running the stack
- [TECHNICAL.md](TECHNICAL.md) — conventions shared by every module
- [FAQ.md](FAQ.md) — questions people actually ask about this project
- [SEARCH_AND_AI.md](SEARCH_AND_AI.md) — indocs search/AI design, trust scores, MCP, evaluation
- [TEAM_PLAN.md](TEAM_PLAN.md) — four-week roadmap and collaboration rules
- [../UPDATES.md](../UPDATES.md) — running change log
- [../README.md](../README.md) — project overview
