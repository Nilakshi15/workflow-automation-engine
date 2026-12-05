# Project Structure

This repository is organized as an **npm workspaces monorepo** containing shared packages (`packages/*`) and deployable applications (`apps/*`).

```text
workflow-automation-engine/
├── apps/
│   ├── api/                          # @workflow/api — Express 5 REST API
│   │   └── src/
│   │       ├── app.ts                # Express app factory, health probes, error middleware
│   │       ├── config.ts             # API config wrapper
│   │       ├── http.ts               # Contract §7 sendError & zodErrors helpers
│   │       ├── server.ts             # Production/dev startup (MongoDB + BullMQ + dev seed)
│   │       ├── server.test.ts        # 24 API HTTP tests (CRUD, publish, idempotency, pagination, auth)
│   │       └── workflows/routes.ts   # /api/workflows and /api/runs routers
│   ├── web/                          # @workflow/web — SvelteKit 2 + Svelte 5 frontend
│   │   ├── src/
│   │   │   ├── app.css, app.html     # Global design tokens and layout shell
│   │   │   ├── lib/
│   │   │   │   ├── api.ts            # Typed fetch client, ApiError, tenant/user headers
│   │   │   │   ├── editor.svelte.ts  # Svelte 5 editor store, graph serialization, polling
│   │   │   │   ├── run-status.ts     # Shared status helpers, polling predicate, durations (+ tests)
│   │   │   │   ├── sample.ts         # Default sample workflow & horizontal layout helpers
│   │   │   │   ├── steps.ts          # Step palette definitions & default configs
│   │   │   │   ├── timeline.ts       # Execution timeline builder & status/duration formatters
│   │   │   │   ├── validation.ts     # Client-side pre-publish graph validation
│   │   │   │   └── components/       # TopBar, Sidebar, PageHeading, StepPalette, CanvasPanel,
│   │   │   │                         # WorkflowStepNode, NodeInspector, ValidationPanel,
│   │   │   │                         # RunPanel, ExecutionTimeline, Toast
│   │   │   └── routes/
│   │   │       ├── +layout.svelte    # App shell with skip-link & main landmark
│   │   │       ├── +page.svelte      # Dashboard home (metrics, catalog, recent runs, live monitor)
│   │   │       ├── api/[...path]/    # SvelteKit proxy forwarding /api/* to API_URL
│   │   │       ├── workflows/        # Workflows catalog (/workflows) and studio (/workflows/[id])
│   │   │       └── runs/             # Run history (/runs) and detail timeline (/runs/[id])
│   │   └── test/                     # Frontend unit tests (editor, lifecycle, validation, execution)
│   └── worker/                       # @workflow/worker — BullMQ consumer & DAG saga engine
│       └── src/
│           ├── backoff.ts            # Bounded exponential backoff policy (+ backoff.test.ts)
│           ├── handlers.ts           # Registered step handlers + compensation stubs (+ handlers.test.ts)
│           ├── logger.ts             # Structured JSON logger (+ logger.test.ts)
│           ├── main.ts               # BullMQ worker, startup/periodic recovery, graceful shutdown
│           ├── orchestrator.ts       # DAG walk, retries, deadline, cancel, compensation, resume (+ tests)
│           ├── recovery.ts           # Bounded-concurrency stale run sweep & metrics (+ recovery.test.ts)
│           ├── state.ts              # Run and step transition state machines (+ state.test.ts)
│           └── demo.test.ts          # Executable Week 3 demo scenarios (success, retry, compensate)
├── packages/
│   ├── config/                       # @workflow/config — base tsconfig + Zod env validation
│   ├── data/                         # @workflow/data — schemas, types, WorkflowRepository, memory & Mongo
│   └── shared/                       # @workflow/shared — graph schemas, status enums, validation, topo sort
├── tests/
│   └── e2e-integration.test.ts       # End-to-end HTTP + orchestrator integration tests
├── docs/                             # Manager-ready & technical documentation
├── docs-site/                        # Static indocs search/chat portal
├── scripts/                          # Docs index builder & search evaluator
├── tools/indocs-mcp/                 # Local MCP docs search server
├── .github/
│   ├── pull_request_template.md      # PR definition-of-done checklist
│   └── workflows/                    # CI (build/test/check) and GitHub Pages workflows
├── docker-compose.yml                # MongoDB 8 (rs0) and Redis 7 services
├── .env.example                      # Documented environment variable defaults
├── package.json                      # Workspace scripts (build, test, test:e2e, check, demo)
├── README.md                         # Repository landing guide
└── UPDATES.md                        # Chronological team change log
```

## Workspace Dependency Graph

```text
@workflow/config ──┬──> @workflow/api
                   └──> @workflow/worker

@workflow/shared ──┬──> @workflow/data ──┬──> @workflow/api
                   ├──> @workflow/api    └──> @workflow/worker
                   ├──> @workflow/worker
                   └──> @workflow/web
```
