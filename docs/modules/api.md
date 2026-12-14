# API (`apps/api`)

Express 5 REST API. Owner: Moulya (Member 2). Data access goes only
through `@workflow/data`; routes never build raw Mongo queries.

## Endpoints (API Contract v1.1 §§4–5)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/workflows/validate` | 200 valid / 422 graph issues / 400 schema; no tenant needed |
| POST / GET | `/api/workflows` | Create draft (201) / list (no nodes/edges in list items) |
| GET / PUT | `/api/workflows/:id` | Read / save draft (full replacement, last write wins) |
| POST | `/api/workflows/:id/publish` | Full graph validation, then immutable version (201) |
| GET | `/api/workflows/:id/versions` | List immutable published versions ascending (200) |
| GET | `/api/workflows/:id/versions/:version` | Get specific immutable published version snapshot (200 / 404) |
| POST | `/api/workflows/:id/runs` | `Idempotency-Key` required; 202 created, 200 repeat, 409 unpublished or conflict |
| GET | `/api/runs?workflowId=&status=&limit=&cursor=` | Newest first; validates `status` against `RUN_STATUSES` |
| GET | `/api/runs/:id` | Run detail + timeline steps/attempts in execution order |
| GET | `/api/runs/:id/events?limit=&cursor=` | Paginated audit trace events (max 500 per page) |
| POST | `/api/runs/:id/cancel` | Sets `cancelRequested`; 409 if already terminal |
| GET | `/health/live`, `/health/ready` | Liveness / readiness |

For complete request/response schemas and error codes, see [`docs/API_REFERENCE.md`](../API_REFERENCE.md).

## Cross-cutting

- Single §7 error body everywhere: `{ code, message, errors? }`.
- Tenant middleware: `X-Tenant-Id` required (401 without it);
  `AUTH_MODE=dev` (default in `server.ts`) also requires `X-User-Id`
  verified against memberships (403 non-member) with the seeded
  `demo-tenant` / `demo-user`; `AUTH_MODE=header` trusts the tenant header.
- Start-run order (§5.2): create the run record in MongoDB first, then
  enqueue `{ runId, tenantId }` in BullMQ (jobId = runId).
- `server.ts` connects Mongo via `connectWorkflowRepository` and falls
  back to the in-memory repository (loud warning) when Mongo is down.

## Publish a workflow

Save the draft first, then `POST /api/workflows/:id/publish`. The
server validates the full graph (schema + cycles + references); on
success it creates an **immutable** version and returns `201` with the
workflow and version number. Invalid graphs return `422` with
per-issue `code`, `message`, and optional `nodeId`/`edgeId`.

## Start a run (idempotency)

`POST /api/workflows/:id/runs` requires an `Idempotency-Key` header.
The API creates the run record in MongoDB first, then enqueues
`{ runId, tenantId }`. A new key returns `202`; repeating a key returns
`200` with the original run and never creates a duplicate. An
unpublished workflow returns `409 workflow_not_published`.

## Cancel a run

`POST /api/runs/:id/cancel` sets `cancelRequested: true`; the worker
finalizes the run to `cancelled` at the next safe point between steps.
Cancelling a terminal run returns `409 run_not_cancellable`.

## Error format

Every non-2xx response uses the single contract §7 body:
`{ code, message, errors? }` — for example `workflow_not_found`,
`run_not_found`, `invalid_workflow_graph`, `forbidden`,
`unauthenticated`. Cross-tenant resources return `404`, never `403`.
