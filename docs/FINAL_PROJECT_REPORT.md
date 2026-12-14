# Final Project Report — Workflow Automation Engine

**Project Name:** Workflow Automation Engine (FlowForge)
**Consolidation Branch:** `integration/week4-consolidation`
**Consolidation Date:** 2026-12-11 (Schedule: Weeks 1–4, Demo Checkpoint: 4 December)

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
| Frontend | SvelteKit 2, Svelte 5, TypeScript, Tailwind CSS 4, Svelte Flow (`@xyflow/svelte`), `@sveltejs/adapter-node` |
| Backend API | Node.js (>=20, tested on Node 22), Express 5, TypeScript, Zod |
| Worker & Queue | BullMQ 5, `ioredis`, Redis 7 |
| Database | MongoDB 8 (single-node replica set `rs0`), `mongodb` official driver |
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

## 13. Deployment Procedure

See [Deployment Guide](DEPLOYMENT.md) and [Environment Variables](ENVIRONMENT_VARIABLES.md) for node startup commands, `docker/*.Dockerfile` container builds, MongoDB/Redis prerequisites, health probes (`/health/live`, `/health/ready`), and production configuration (`SEED_DEMO_DATA=false`, `AUTH_MODE`, `API_URL`, `ORIGIN`, `CORS_ORIGIN`).

## 14. Team Contributions

- **Member 1 — Nilakshi Patil (`Nilakshi15`):** Frontend architecture, visual DAG studio, run history filters, audit trace tab, immutable versions modal, responsive navigation drawer, accessibility, and frontend test suites.
- **Member 2 — Moulya (`virtual`):** Express API routes, Zod validation, §7 error envelope, idempotency conflict handling, run cancellation, API tests, and contract documentation.
- **Member 3 — Ruthvik (`geethudinoyt`):** Worker state machines, registered handlers, backoff policy, DAG/saga orchestrator, recovery sweeps, heartbeat, graceful shutdown, structured JSON logging, and BullMQ job retention.
- **Member 4 — Shriyash (assigned owner; Week 1–3 data layer authored collaboratively; Week 4 completed during consolidation):** Data model & indexes, `WorkflowRepository`, membership dev auth, defense-in-depth tenant scoping, idempotent `seedDemoData` (`npm run seed`), and expanded cross-tenant isolation tests.
- **Member 5 — Priya (`pkpkpk182004`):** Monorepo configuration, `@workflow/shared` contracts, Docker Compose & health checks, GitHub Actions CI, E2E integration suite, deployment Dockerfiles, and documentation consolidation.

## 15. Challenges & Solutions

- **Concurrent `Idempotency-Key` collisions across workflows:** Handled both pre-check and `MongoServerError 11000` race paths in `routes.ts` by verifying `run.workflowId === workflow.id` and returning `409 idempotency_key_conflict`.
- **MongoDB `$set` / `$setOnInsert` path conflict on `upsertStepAttempt`:** Fixed disjoint field updates and pinned with a regression test in `mongo.test.ts`.
- **Deterministic compensation order after worker restart:** Combined persisted attempt finish timestamps with topological order tie-breaking in `orchestrator.ts`.
- **Frontend route-param navigation (`Re-run` & studio switching):** Added Svelte 5 `$effect` parameter watchers on `/workflows/[id]` and `/runs/[id]` so client-side navigation between IDs reloads cleanly.

## 16. Known Limitations & Future Scope

See [Known Limitations](KNOWN_LIMITATIONS.md) for verified MVP boundaries (simulated handlers, dev membership auth, offline test store, no delete routes, offset pagination). Future work includes production JWT/OIDC auth, sandboxed external HTTP/webhook connectors, keyset pagination, optimistic draft locking, and live Docker service CI jobs.

## 17. Conclusion

The **Workflow Automation Engine** delivers a complete, tested, multi-tenant DAG workflow and saga orchestration MVP across all five team streams. Every workspace builds cleanly, 186 automated tests pass without skipped or relaxed assertions, and the repository is documented and ready for demonstration and provider-neutral deployment.
