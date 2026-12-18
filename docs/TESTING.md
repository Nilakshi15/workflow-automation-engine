# Testing Guide

The repository uses Node.js's built-in test runner (`node --test`), `tsx` for TypeScript test execution, `tsc` for workspace type checking, and `svelte-check` for Svelte 5 / SvelteKit diagnostics.

## 1. Quick Verification Commands

| Scope | Command | Notes |
|---|---|---|
| Full build (all 6 workspaces) | `npm run build` | Builds `config`, `data`, `shared`, `api`, `web`, `worker` |
| Full test suite (all workspaces + E2E) | `npm test` | Runs all 5 testable workspace suites sequentially, then `npm run test:e2e` (186 tests total) |
| E2E integration suite only | `npm run test:e2e` | Runs `tests/e2e-integration.test.ts` (4 tests: API + repository + orchestrator) |
| Svelte / frontend type-check | `npm run check` | Runs `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json` |
| Worker demo rehearsal | `npm run demo` | Builds all workspaces and executes `demo.test.ts`, `recovery.test.ts`, `orchestrator.test.ts` (35 tests) |
| Docs search evaluation | `node scripts/evaluate-search.mjs` | Verifies BM25 retrieval quality (`recall@5 >= 0.8`) on `docs-site/docs-index.json` |

## 2. Per-Workspace Test Suites

| Workspace | Command | Verified Count | What It Covers |
|---|---|---|---|
| `@workflow/data` | `npm run test -w @workflow/data` | 27 tests | `repository.test.ts` (CRUD, immutability, idempotency, attempts, states, heartbeat), `mongo.test.ts` (index specs, `$set`/`$setOnInsert` regression, `tenantId` query scoping), `isolation.test.ts` (cross-tenant isolation across all methods + `seedDemoData` idempotency) |
| `@workflow/shared` | `npm run test -w @workflow/shared` | 9 tests | `workflow.test.ts` (DAG validation, cycles, self-loops, missing/duplicate refs, `STEP_KINDS`, draft vs publish schemas, status enums) |
| `@workflow/api` | `npm run test -w @workflow/api` | 26 tests | `server.test.ts` (health/readiness, validation errors, CRUD, draft rename sync, publish/versions, idempotent run start, 409 conflict race, paginated events, cancel, dev auth 401/403, cross-tenant 404 isolation) |
| `@workflow/web` | `npm run test -w @workflow/web` | 60 tests | `run-status.test.ts`, `run-filters.test.ts`, `test/editor.test.ts`, `test/validation.test.ts`, `test/lifecycle.test.ts`, `test/week3-execution.test.ts`, `test/week4-demo-flow.test.ts` |
| `@workflow/worker` | `npm run test -w @workflow/worker` | 60 tests | `handlers.test.ts`, `state.test.ts`, `backoff.test.ts`, `orchestrator.test.ts`, `recovery.test.ts`, `logger.test.ts`, `demo.test.ts` |
| Root E2E | `npm run test:e2e` | 4 tests | `tests/e2e-integration.test.ts` (happy path, transient retry, reverse compensation, cooperative cancellation) |

> **Note for Restricted Sandboxes:** `apps/api` and `tests/e2e-integration.test.ts` bind an ephemeral loopback HTTP port (`127.0.0.1:0`) and call `fetch(...)`. Run `npm test` in a normal terminal with local loopback allowed.

## 3. Running Live Infrastructure Tests (Docker Compose)

The automated unit and E2E suites run against `InMemoryWorkflowRepository` and mock HTTP servers so CI and clean clones can verify logic without external daemons. To run against live MongoDB 8 replica set `rs0` and Redis 7:

```powershell
Copy-Item .env.example .env      # bash: cp .env.example .env
npm install
npm run infra:up                 # starts MongoDB (rs0) and Redis
docker compose ps                # wait until mongodb and redis show healthy
npm run build
npm run seed                     # idempotently seeds demo-tenant workflows & sample runs
```

Then start `npm run dev:api`, `npm run dev:worker`, and `npm run dev:web` in separate terminals and follow [`docs/DEMO_GUIDE.md`](DEMO_GUIDE.md).
