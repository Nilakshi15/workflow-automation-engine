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
| POST | `/api/workflows/:id/runs` | `Idempotency-Key` required; 202 created, 200 repeat, 409 unpublished |
| GET | `/api/runs?workflowId=&status=&limit=&cursor=` | Newest first |
| GET | `/api/runs/:id` | Run detail + timeline steps/attempts in execution order |
| POST | `/api/runs/:id/cancel` | Sets `cancelRequested`; 409 if already terminal |
| GET | `/health/live`, `/health/ready` | Liveness / readiness |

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
