# Backend API Module (`apps/api`)

**Owner:** Moulya (Member 2)
**Framework:** Express 5, TypeScript, Zod, BullMQ (queue producer)

## Responsibilities

- Expose REST endpoints defined in [API Contract](../API/api-contract.md) without direct MongoDB queries (all persistence via `@workflow/data`).
- Enforce tenant context via `makeRequireTenant(deps)`:
  - `authMode: "dev"` (default in `server.ts`): checks `X-Tenant-Id` and `X-User-Id` against `repository.getMembership()` (`401` if missing, `403` if non-member).
  - `authMode: "header"` (unit tests): requires `X-Tenant-Id` (`401` if missing).
- Normalize all non-2xx responses through `sendError` and `zodErrors` (`apps/api/src/http.ts`).

## Key Modules

- `apps/api/src/app.ts`: Express app factory (`createApp`), JSON body parsing (`256kb`), malformed JSON handler (`400 invalid_request`), `/health/live`, `/health/ready` (`repository.ping()`), 404 fallback, and 500 handler.
- `apps/api/src/workflows/routes.ts`:
  - `createWorkflowRouter`: `/validate`, CRUD (`POST/GET /`, `GET/PUT /:id`), `/publish`, `/versions`, `/versions/:version`, and `POST /:id/runs` (with pre-create and post-create `Idempotency-Key` cross-workflow conflict detection returning `409 idempotency_key_conflict`).
  - `createRunsRouter`: `GET /` (status/workflowId filters, limit/cursor pagination), `GET /:id` (topological step timeline + execute/compensate attempts), `GET /:id/events` (bounded `limit` 1–500 / `cursor` audit trace pagination), `POST /:id/cancel` (`409 run_not_cancellable` if terminal).
- `apps/api/src/server.ts`: Connects MongoDB via `connectWorkflowRepository` (falling back to `InMemoryWorkflowRepository` when MongoDB is unavailable), seeds `demo-tenant`/`demo-user` in `dev` auth mode, and enqueues `{ runId, tenantId }` jobs into BullMQ (`jobId: runId`).

## Testing

- `npm test -w @workflow/api`: runs `apps/api/src/server.test.ts` (**24 tests** covering error helpers, health/readiness, validation, CRUD, draft rename sync, publish immutability, version reads, idempotency replay & concurrent cross-workflow race, cancellation 409, trace event pagination, dev membership auth, and cross-tenant `404` isolation).
