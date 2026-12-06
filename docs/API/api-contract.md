# API Contract (Consolidated Week 1–3, v1.1)

This document summarizes the implemented REST API contract across `apps/api`, `packages/shared`, and `apps/web`. For the original design draft and open decision log (D1–D10), see [`docs/API_CONTRACT.md`](../API_CONTRACT.md).

## 1. Conventions & Authentication

- **Base URL:** Browser calls `/api/...` (forwarded by SvelteKit `apps/web/src/routes/api/[...path]/+server.ts` to `API_URL`, default `http://localhost:4000`).
- **Tenant & User Headers:**
  - `AUTH_MODE=dev` (default in `apps/api/src/server.ts`): requires `X-Tenant-Id` and `X-User-Id`; verifies membership against `@workflow/data` (missing headers -> `401 unauthenticated`; non-member -> `403 forbidden`). Local dev seeds `demo-tenant` / `demo-user` as `owner`.
  - `AUTH_MODE=header` (default in `createApp()` unit tests): requires `X-Tenant-Id` (`401 unauthenticated` if missing).
- **Cross-tenant isolation:** Resources owned by another tenant return `404` (`workflow_not_found` or `run_not_found`), never `403`.
- **Timestamps & IDs:** ISO 8601 UTC strings; opaque `id` strings (Mongo `_id` is never exposed).

## 2. Implemented Endpoints

| Method | Path | Auth | Status Codes & Behaviour | Status |
|---|---|---|---|---|
| `GET` | `/health/live` | Public | `200 { status: "ok" }` | Implemented & Tested |
| `GET` | `/health/ready` | Public | `200 { status: "ready", checks: { store: "ok" } }` or `503 not_ready` when store ping fails | Implemented & Tested |
| `POST` | `/api/workflows/validate` | Public | `200 { valid: true, nodeCount }`, `400 invalid_request`, `422 invalid_workflow_graph` | Implemented & Tested |
| `POST` | `/api/workflows` | Tenant | Creates draft (`workflowDraftSchema`, zero nodes allowed); `201 { workflow }` | Implemented & Tested |
| `GET` | `/api/workflows` | Tenant | Lists tenant workflows (`id, name, status, latestVersion, createdAt, updatedAt`); `200 { workflows }` | Implemented & Tested |
| `GET` | `/api/workflows/:id` | Tenant | Gets workflow with draft `nodes` & `edges`; `200 { workflow }` or `404 workflow_not_found` | Implemented & Tested |
| `PUT` | `/api/workflows/:id` | Tenant | Replaces draft (`workflowDraftSchema`) and syncs `name`; `200 { workflow }` or `404` | Implemented & Tested |
| `POST` | `/api/workflows/:id/publish` | Tenant | Validates full DAG (`workflowDefinitionSchema` + `validateWorkflowGraph`); `201 { workflow, version }` or `422 invalid_workflow_graph`; audits `workflow.published` | Implemented & Tested |
| `GET` | `/api/workflows/:id/versions` | Tenant | Lists immutable published versions ascending; `200 { versions }` | Implemented & Tested |
| `GET` | `/api/workflows/:id/versions/:version` | Tenant | Gets specific immutable version snapshot; `200 { version }` or `404 version_not_found` | Implemented & Tested |
| `POST` | `/api/workflows/:id/runs` | Tenant | Requires `Idempotency-Key` (`400` if missing). `409 workflow_not_published` if unpublished; `409 idempotency_key_conflict` if reused across workflows (including concurrent races). Creates run in DB then enqueues `{ runId, tenantId }`. `202 { run }` (new) or `200 { run }` (repeat) | Implemented & Tested |
| `GET` | `/api/runs` | Tenant | Query params: `status`, `workflowId`, `limit` (default 20, max 100), `cursor` (offset). Newest first; `200 { runs, nextCursor }` | Implemented & Tested |
| `GET` | `/api/runs/:id` | Tenant | Run detail + ordered `steps` (topological order) with all `execute`/`compensate` attempts; `200 { run }` or `404 run_not_found` | Implemented & Tested |
| `GET` | `/api/runs/:id/events` | Tenant | Paginated audit trace (`limit` default 100 max 500, `cursor` offset); `200 { events, total, nextCursor }` or `404 run_not_found` | Implemented & Tested |
| `POST` | `/api/runs/:id/cancel` | Tenant | Sets `cancelRequested: true` (`200 { run }`), audits `run.cancel_requested`; `409 run_not_cancellable` if already terminal | Implemented & Tested |

## 3. Shared Statuses (`@workflow/shared`)

- **Workflow:** `draft`, `published`
- **Run:** `pending`, `running`, `succeeded`, `failed`, `compensating`, `compensated`, `cancelled`
- **Step:** `pending`, `running`, `succeeded`, `failed`, `compensated`, `skipped`
- **Attempt:** `running`, `succeeded`, `failed` (`kind`: `execute` | `compensate`)

## 4. Standard Error Shape (Section 7)

Every non-2xx API response returns:

```json
{
  "code": "invalid_workflow_graph",
  "message": "Workflow graph is invalid.",
  "errors": [
    { "code": "cycle", "message": "Workflow graph contains a cycle; DAGs must be acyclic.", "nodeId": "charge" }
  ]
}
```
