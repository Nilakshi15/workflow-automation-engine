# Multi-Tenancy & Tenant Isolation

Every customer organization is a tenant identified by `tenantId`. Isolation is enforced across the API middleware, repository interface, MongoDB query filters, worker execution, and frontend context.

## 1. Tenant Context & Authentication Modes

`apps/api/src/workflows/routes.ts` defines `makeRequireTenant(deps)`, applied to all `/api/workflows/*` routes (except public `POST /api/workflows/validate`) and all `/api/runs/*` routes:

| Mode (`AUTH_MODE`) | Required Headers | Verification | Missing / Unauthorized Response |
|---|---|---|---|
| `dev` (default in `server.ts`) | `X-Tenant-Id`, `X-User-Id` | Calls `repository.getMembership(tenantId, userId)` | Missing header → `401 unauthenticated`; non-member → `403 forbidden` |
| `header` (trusted proxy / `createApp()` default) | `X-Tenant-Id` | Trusts gateway-supplied tenant header | Missing/blank `X-Tenant-Id` → `401 unauthenticated` |

### Non-Disclosure Policy (`404` vs `403`)

Once a caller is authenticated for Tenant B, any attempt to read, update, publish, list versions, start runs, view run details/events, or cancel resources owned by Tenant A returns **`404`** (`workflow_not_found`, `version_not_found`, or `run_not_found`) — identical to a non-existent resource — so Tenant A's IDs are never leaked.

## 2. Repository-Level Isolation

`WorkflowRepository` (`packages/data/src/repository.ts`) is the **only** persistence boundary allowed for API routes and worker orchestration:

- Every tenant-facing method takes `tenantId` as its **first parameter**.
- `InMemoryWorkflowRepository` keys workflows, versions, runs, and memberships by `${tenantId}:${id}` and filters step states, step attempts, and audit events by `tenantId`, returning deep-cloned objects (`structuredClone`) so callers cannot mutate stored records.
- `MongoWorkflowRepository` includes `tenantId` in every `find`, `findOne`, `findOneAndUpdate`, and `updateOne` filter (including `upsertStepAttempt` and `recordStepStatus` after verifying run ownership via `getRun(tenantId, runId)`).
- **Idempotency key isolation:** `runs` has a compound unique index on `(tenantId, idempotencyKey)`, so two tenants using the same `Idempotency-Key` create independent runs without colliding, while two workflows in the same tenant reusing one key return `409 idempotency_key_conflict`.

## 3. Worker & Recovery Tenant Preservation

- BullMQ run jobs carry `{ runId, tenantId }`. `executeRun()` loads the run, workflow, version, step states, and step attempts strictly under that `tenantId`.
- `listStaleRuns(before)` is the sole system-level query (used only by `apps/worker/src/recovery.ts`). For every stranded run discovered, the recovery sweep immediately re-scopes `recordAuditEvent(run.tenantId, ...)` and `executeRun({ repository, runId: run.id, tenantId: run.tenantId, ... })` to that run's own `tenantId`.

## 4. Seeded Demo Tenant & Data

- `seedDemoTenant(repository)` (`packages/data/src/seed.ts`) creates `demo-tenant` (`"Demo Organization"`) and `demo-user` (`"owner"`).
- `seedDemoData(repository)` idempotently seeds 4 realistic workflows (`Order Fulfillment Saga`, `Payment Failure & Saga Compensation`, `Risk-Based Order Routing`, `Webhook Onboarding Draft`), immutable published versions, and 3 historical runs (succeeded, compensated failure, conditional branch) under `demo-tenant` only.
- In the web UI (`apps/web/src/lib/components/Sidebar.svelte`), switching from `demo-tenant` to `tenant-a` or `tenant-b` changes `X-Tenant-Id` sent by `api.ts`; when `AUTH_MODE=dev` is active, unseeded tenants are rejected (`401`/`403`) while `demo-tenant` sees only its own data.

## 5. Verification Coverage

- `packages/data/src/isolation.test.ts`: verifies cross-tenant isolation across workflows, versions, publish, runs, idempotency keys, step states, step attempts (`execute` & `compensate`), `touchRun`, `updateDraft`, filtered `listRuns`, filtered & unfiltered `listAuditEvents`, memberships, and `seedDemoData` isolation/idempotency.
- `packages/data/src/mongo.test.ts`: asserts every `MongoWorkflowRepository` query/update filter passes `tenantId` and pins all tenant-first compound/unique indexes.
- `apps/api/src/server.test.ts`: verifies `401`/`403` auth checks and `404`/empty-list cross-tenant isolation across workflow, version, draft update, run history, run detail, trace events, and cancellation routes.
- `apps/worker/src/recovery.test.ts`: verifies `recoverStaleRuns` preserves per-tenant boundaries when recovering stranded runs across multiple tenants.
