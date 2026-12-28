# Final Project Report — Workflow Automation Engine

**Project Name:** Workflow Automation Engine (FlowForge)
**Release Version:** `v1.0.0` (deployed from `main`, consolidated from `integration/week4-consolidation`)
**Live Frontend:** [https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)
**Live Backend API:** [https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com)
**Consolidation Date:** 2026-12-11 • **Live Cloud Demo Verification Date:** 2026-12-28

---

## 1. Project Introduction

The **Workflow Automation Engine** is a full-stack, multi-tenant directed acyclic graph (DAG) workflow builder and saga orchestration platform built as an npm workspaces monorepo (`apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `packages/data`, `packages/config`). Users visually author multi-step processes, validate graph integrity, publish immutable versions, dispatch asynchronous runs through Redis/BullMQ, and monitor step-by-step execution, retries, and reverse-order compensation in real time.

## 2. Problem Statement

Multi-step business processes (for example: reserve inventory → charge payment → create shipment) frequently fail partway through execution due to downstream timeouts or transient service errors. Hand-written orchestration code typically suffers from:
- Hidden execution ordering and branching logic.
- Lost state when worker processes crash or restart.
- Unsafe retries that duplicate side effects.
- Half-completed side effects left unrolled-back after terminal failures.
- Weak boundaries between customer organizations in shared infrastructure.

## 3. Objectives

1. Provide a visual DAG editor with per-step configuration, client-side validation, and authoritative server-side cycle/integrity validation.
2. Separate editable drafts from immutable published workflow versions.
3. Execute runs asynchronously via BullMQ/Redis while maintaining MongoDB as the authoritative source of truth.
4. Persist every run state, step state, step attempt (`execute` and `compensate`), and audit trace event.
5. Support bounded exponential-backoff retries, reverse-order saga compensation, cooperative cancellation, duplicate-job safety, and worker-restart recovery.
6. Enforce strict multi-tenant organization isolation across API middleware, repository queries, database indexes, and worker recovery.

## 4. Scope

### Verified Implemented Scope (MVP)
- Visual Svelte Flow DAG builder (`trigger`, `http_request`, `condition`, `wait`, `custom_task`), node inspector, draft save, immutable publish, and version inspection modal.
- Express 5 REST API with Zod request/schema validation, standardized error responses, idempotent run creation (`Idempotency-Key`), filtered/paginated run history, run detail timeline, paginated audit trace events, and cooperative cancellation.
- BullMQ background worker with registered step handlers only, Kahn topological traversal, condition branching, 3-attempt exponential backoff, reverse-order compensation, active heartbeats, per-run deadline, graceful shutdown, startup & periodic recovery sweeps, and structured JSON logging.
- Tenant-scoped `WorkflowRepository` (`MongoWorkflowRepository` & `InMemoryWorkflowRepository`), membership-checked dev auth (`AUTH_MODE=dev`), `404` cross-tenant hiding, and idempotent demo seeding (`seedDemoData`, `npm run seed`).
- Docker Compose infrastructure (`mongodb` replica set `rs0` + `redis` with health checks), provider-neutral production Dockerfiles (`docker/*.Dockerfile`), GitHub Actions CI, and comprehensive technical documentation.

### Out-of-Scope / Post-MVP
- Arbitrary user-authored scripts / Worker Threads sandboxing (excluded by security decision).
- Real external HTTP calls or real payment/inventory adapters (handlers remain deterministic simulations).
- Production JWT/OIDC authentication and API key lifecycle.
- Workflow/run deletion endpoints and optimistic draft locking (`ETag`).

## 5. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | SvelteKit 2, Svelte 5, TypeScript, Tailwind CSS 4, Svelte Flow (`@xyflow/svelte`), `@sveltejs/adapter-vercel` (cloud demo) / `@sveltejs/adapter-node` (container builds) |
| Backend API | Node.js (>=20, tested & deployed on Node 22), Express 5, TypeScript, Zod |
| Worker & Queue | BullMQ 5, `ioredis`, Redis 7 (Upstash Redis TLS in cloud demo; Docker Redis locally) |
| Database | MongoDB 8 (MongoDB Atlas M0 in cloud demo; single-node replica set `rs0` locally), `mongodb` official driver |
| Cloud Hosting | Vercel (Frontend), Render Free Web Service (API + BullMQ Worker) |
| Monorepo & Tooling | npm workspaces, TypeScript 5.9, `tsx`, `node --test`, `svelte-check`, Docker Compose, GitHub Actions |

## 6. System Architecture

See [Architecture](ARCHITECTURE.md) for full Mermaid diagrams. In summary:
- **Web (`apps/web`)** communicates exclusively via relative `/api/*` paths, proxied server-side by SvelteKit to `API_URL`.
- **API (`apps/api`)** validates requests with `@workflow/shared` Zod schemas, enforces tenant membership/scoping, persists records via `@workflow/data`, and enqueues `{ runId, tenantId }` jobs (`jobId = runId`) to BullMQ.
- **Worker (`apps/worker`)** consumes `{ runId, tenantId }`, loads the immutable version from `@workflow/data`, walks the DAG, executes registered handlers, and writes attempts, step states, heartbeats, and audit events back to MongoDB.

## 7. Module-Wise Implementation

- **`packages/shared`:** `STEP_KINDS`, `RUN_STATUSES`, `STEP_STATUSES`, `ATTEMPT_STATUSES`, `workflowDraftSchema`, `workflowDefinitionSchema`, `validateWorkflowGraph()`, `topologicalOrder()`.
- **`packages/config`:** Zod-validated environment configuration (`loadApiConfig()`, `loadWorkerConfig()`) loading from repository-root `.env`.
- **`packages/data`:** `WorkflowRepository` interface, `MongoWorkflowRepository` (`INDEX_SPECS`, `ensureIndexes`, `$set`/`$setOnInsert` disjoint upserts, `11000` duplicate-key idempotency handling), `InMemoryWorkflowRepository` (deep-cloned parity store), `seedDemoTenant()`, `seedDemoData()`, and `seed-cli.ts`.
- **`apps/api`:** `createApp()`, `server.ts` (Mongo connection with in-memory fallback, BullMQ retention options, graceful shutdown), `makeRequireTenant`, and workflow/version/run/events/cancel routes.
- **`apps/worker`:** `main.ts`, `orchestrator.ts`, `handlers.ts`, `state.ts`, `backoff.ts`, `recovery.ts`, `logger.ts`.
- **`apps/web`:** Dashboard (`/`), Workflows (`/workflows`, `/workflows/[id]`), Run History (`/runs` with `run-filters.ts`), Run Detail (`/runs/[id]` with `ExecutionTimeline` & Audit Trace Events), `WorkflowEditor` (`editor.svelte.ts`), `api.ts`, and accessible/responsive shell components.

## 8. Database Design

Eight collections in MongoDB (`organizations`, `memberships`, `workflows`, `workflow_versions`, `runs`, `step_attempts`, `step_states`, `audit_events`) enforce tenant-first compound indexes and unique constraints on `(tenantId, userId)`, `(tenantId, workflowId, version)`, `(tenantId, idempotencyKey)`, `(runId, stepId, kind, attempt)`, and `(runId, stepId)`. See [Database Schema](DATABASE_SCHEMA.md).

## 9. API & Worker Integration

`POST /api/workflows/:id/runs` creates the run in MongoDB **before** calling `queue.add("run", { runId, tenantId }, { jobId: runId, ... })`. If Redis enqueue fails, the API returns `500` while the persisted `pending` run remains recoverable by `recoverStaleRuns()`. BullMQ job hashes use bounded retention (`removeOnComplete` / `removeOnFail`) so Redis memory stays bounded while MongoDB keeps full history.

## 10. Workflow Execution, Retry, Recovery & Compensation

- **Execution:** Topological DAG order via Kahn's algorithm; `condition` nodes evaluate boolean branch outputs and mark unchosen downstream branches `skipped` transitively.
- **Retries & Backoff:** `DEFAULT_RETRY_POLICY` allows 3 attempts per step with delays `1s -> 2s` (capped at `30s`).
- **Compensation:** Exhausted retries, unregistered step kinds, or expired run deadlines (`RUN_DEADLINE_MS`) transition the run to `compensating` and invoke `handler.compensate()` across completed steps in strict reverse execution order.
- **Recovery & Duplicate Delivery:** `executionsInFlight` serializes concurrent same-process duplicates; persisted `step_states` and unique `(runId, stepId, kind, attempt)` keys prevent cross-process re-execution; `recoverStaleRuns()` sweeps stale runs on startup and periodically (`RECOVERY_SWEEP_INTERVAL_MS`), closing orphaned `running` attempts and preserving each run's `tenantId`. See [Execution & Recovery](EXECUTION_AND_RECOVERY.md).

## 11. Multi-Tenancy & Security

- Every protected API route requires `X-Tenant-Id` (and verified `X-User-Id` membership in `AUTH_MODE=dev`).
- Every `WorkflowRepository` query is scoped by `tenantId`; cross-tenant resource lookups return `404` or empty lists.
- Arbitrary user code execution is prohibited; only registered handlers in `apps/worker/src/handlers.ts` execute.
- See [Tenancy](TENANCY.md).

## 12. Testing Methodology & Verified Results

Verification covers unit tests, contract/index tests, tenant-isolation tests, API HTTP route tests, Svelte 5 / SvelteKit diagnostics, and E2E integration tests (`tests/e2e-integration.test.ts` exercising real Express HTTP routes + `InMemoryWorkflowRepository` + `executeRun()`):

| Check / Suite | Command | Result | Scope / Count |
|---|---|---|---|
| Monorepo Build | `npm run build` | Passed | All 6 workspaces (`config`, `data`, `shared`, `api`, `web`, `worker`) |
| Data & Tenancy | `npm run test -w @workflow/data` | Passed | 27/27 tests (repository, Mongo index/scoping, 10 isolation & seed tests) |
| Shared Contracts | `npm run test -w @workflow/shared` | Passed | 9/9 tests (DAG validation, cycles, schemas, status enums) |
| Backend API | `npm run test -w @workflow/api` | Passed | 26/26 tests (health, validation, CRUD, publish, idempotency, filters, events, cancel, isolation) |
| Frontend Web | `npm run test -w @workflow/web` | Passed | 60/60 tests (`run-status`, `run-filters`, editor, validation, lifecycle, Week 3 & Week 4 demo flow) |
| Worker & Engine | `npm run test -w @workflow/worker` | Passed | 60/60 tests (handlers, state machine, backoff, orchestrator, recovery, logger, demo) |
| E2E Integration | `npm run test:e2e` | Passed | 4/4 tests (happy path, transient retry, reverse compensation, cooperative cancellation) |
| Svelte Diagnostics | `npm run check` | Passed | 0 errors, 0 warnings (`svelte-check`) |
| Demo Rehearsal | `npm run demo` | Passed | Worker demo, recovery, and orchestrator suites |

| Docs Retrieval Eval | `node scripts/evaluate-search.mjs` | Passed | `recall@5 = 0.90`, `MRR = 0.68` (`18/20` golden questions) |
| Live Stack (Docker + MongoDB 8 + Redis 7) | Live integration harness (`apps/api`, `apps/worker`, `apps/web/build`) | Passed | 11/11 live scenarios: `ensureIndexes()`, `seedDemoData` idempotency, `upsertStepAttempt`, `11000` race, `/health/ready`, `worker.ready`, SvelteKit `/api/*` proxy, `v1` immutability, BullMQ happy path, 3x retry + reverse compensation (`compensated`), and `401`/`403`/`404` tenant isolation |

> **Honest Scope Note:** The 186 automated unit/E2E tests in `npm test` run against `InMemoryWorkflowRepository` and mock/in-process queue callbacks so CI passes without external service containers. Live MongoDB 8 (`rs0`), Redis 7, BullMQ, Express API, Worker, and built SvelteKit server integration was verified locally against Docker Compose using an isolated test database (`workflow_engine_audit_test`). See [Testing Guide](TESTING.md) and [Known Limitations](KNOWN_LIMITATIONS.md).

## 13. Live Cloud Demo Deployment & Verification

The demo application is deployed and verified live on free-tier cloud infrastructure:
- **Frontend (Vercel):** [https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)
- **Backend API & BullMQ Worker (Render Free Web Service):** [https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com)
- **Database:** MongoDB Atlas M0 Free (`workflow_engine`)
- **Queue:** Upstash Redis Free (TLS `rediss://`, queue `workflow-runs`)
- **Live Verification (`2026-12-28`):** `/health/live` (`200`), `/health/ready` (`200`), `/api/workflows` and `/api/runs?limit=10` via Vercel proxy (`200`), and end-to-end execution of `Order Fulfillment Saga` (`v1`, run `849b18a7-d3ec-4359-aa42-90ea4d50e3fa`: `202` in `783 ms`, BullMQ worker pickup in `78 ms`, all 4 steps `succeeded` in `401 ms`).

See [Deployment Guide](DEPLOYMENT.md) and [Environment Variables](ENVIRONMENT_VARIABLES.md) for exact Vercel/Render build commands, local Docker Compose startup, `docker/*.Dockerfile` container builds, health probes, and placeholder environment configuration.

## 14. Team Contributions

- **Member 1 — Nilakshi Patil (`Nilakshi15`):** Frontend architecture, visual DAG studio, run history filters, audit trace tab, immutable versions modal, responsive navigation drawer, accessibility, frontend test suites, API Contract v1.1 authorship, team-wide integration & technical coordination, completion of remaining assigned Member 4 responsibilities, and live cloud demo deployment & verification.
- **Member 2 — Moulya (`virtual`):** Express API routes, Zod validation, §7 error envelope, idempotency conflict handling, run cancellation, API tests, `mongo.test.ts` unique index assertion, and contract documentation.
- **Member 3 — Ruthvik (`geethudinoyt`):** Worker state machines, registered handlers, backoff policy, DAG/saga orchestrator, recovery sweeps, heartbeat, graceful shutdown, structured JSON logging, BullMQ job retention, and foundational Week 1–2 `packages/data` / `docs/DATA_MODEL.md` implementation commits.
- **Member 4 (Database & Multi-Tenancy — originally assigned to Shriyash):** Shriyash did not contribute to the project implementation. The foundational `packages/data` commits were authored collaboratively under `geethudinoyt`, `Nilakshi15` (`c2ad6e8`), and `virtual` (`a5acca8`), while **Nilakshi Patil** completed the remaining assigned work (integration, verification, and cloud MongoDB Atlas configuration).
- **Member 5 — Priya (`pkpkpk182004`):** Monorepo configuration, `@workflow/shared` contract governance, Docker Compose health checks, GitHub Actions CI, PR #13 draft update & tenant isolation API tests, deployment Dockerfiles, and documentation consolidation.

### Integration and Technical Coordination — Nilakshi Patil

- Integrating independently developed modules across frontend, backend API, worker, data layer, and shared contracts.
- Reviewing and combining different team members' implementations across weekly integration milestones (`integration/week1-complete`, `integration/week2-week3-audit`, `integration/week4-consolidation`).
- Resolving cross-module compatibility issues, identifying and fixing integration bugs, and performing regression and end-to-end testing.
- Coordinating integration activities, maintaining a working integrated repository, and completing additional implementation responsibilities originally assigned to Shriyash.

### Cloud Demo Deployment & Setup — Nilakshi Patil

- Deployed frontend on **Vercel** ([https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app)) and backend API + BullMQ worker on **Render** ([https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com)).
- Configured **MongoDB Atlas** (M0 Free) and **Upstash Redis** (Free TLS `rediss://`), managed cloud environment variables securely, and resolved Vercel monorepo `postinstall`, Render `--include=dev` (`@types/node`), Redis TLS (`ECONNRESET`), and authentication (`WRONGPASS`) issues.
- Verified `/health/live`, `/health/ready`, Vercel `/api/*` proxy routes, live API testing, BullMQ job enqueueing/pickup, and complete end-to-end workflow execution in the live cloud demo.

## 15. Challenges & Solutions

- **Concurrent `Idempotency-Key` collisions across workflows:** Handled both pre-check and `MongoServerError 11000` race paths in `routes.ts` by verifying `run.workflowId === workflow.id` and returning `409 idempotency_key_conflict`.
- **MongoDB `$set` / `$setOnInsert` path conflict on `upsertStepAttempt`:** Fixed disjoint field updates and pinned with a regression test in `mongo.test.ts`.
- **Deterministic compensation order after worker restart:** Combined persisted attempt finish timestamps with topological order tie-breaking in `orchestrator.ts`.
- **Frontend route-param navigation (`Re-run` & studio switching):** Added Svelte 5 `$effect` parameter watchers on `/workflows/[id]` and `/runs/[id]` so client-side navigation between IDs reloads cleanly.

## 16. Known Limitations & Future Scope

See [Known Limitations](KNOWN_LIMITATIONS.md) for verified MVP boundaries (simulated handlers, dev membership auth, offline test store, no delete routes, offset pagination). Future work includes production JWT/OIDC auth, sandboxed external HTTP/webhook connectors, keyset pagination, optimistic draft locking, and live Docker service CI jobs.

## 17. Conclusion

The **Workflow Automation Engine** delivers a complete, tested, multi-tenant DAG workflow and saga orchestration platform. Every workspace builds cleanly, 186 automated tests pass without skipped or relaxed assertions, the full application is deployed and verified live on free-tier cloud infrastructure (Vercel, Render, MongoDB Atlas, and Upstash Redis), and the repository is submission-ready and documented for academic evaluation and portfolio presentation.
