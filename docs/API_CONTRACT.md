# Workflow Automation Engine: API Contract, Draft v1.1

**Purpose:** the agreed way the SvelteKit frontend and the Express backend communicate, so both sides can
build independently.

**Frontend:** Nilakshi | **Backend:** Moulya | **Reviewers:** Ruthvik (runs and steps), Shriyash
(tenancy and data), Priya (shared types)

> *Historical planning note:* The reviewer assignments in this Week 1 draft reflect the original kickoff plan. For actual completed contributions (including Member 4 work completed collaboratively and by Nilakshi Patil, as Shriyash did not contribute to implementation), see [`README.md`](../README.md#18-team-contributions--responsibilities) and [`docs/FINAL_PROJECT_REPORT.md`](FINAL_PROJECT_REPORT.md#14-team-contributions).

**Status:** Proposed. Reviewed against the current code in `packages/shared` and `apps/api` (v1.0 was not).
Approve or change the open decisions in section 9 by the **Week 1 checkpoint, Fri 13 Nov 2026**. Once
approved, record the final version at `docs/api-contracts.md` and treat `packages/shared` as the source of truth.

---

## 1. Conventions

| Item | Rule |
|---|---|
| Base URL | The browser always calls the **relative** path `/api/...`. SvelteKit forwards it to the API (`API_URL`, default `http://localhost:4000`). In dev the web app is `http://localhost:5173`. Same origin, so no CORS. |
| Direct API (curl, tests) | `http://localhost:4000` (`PORT` in `.env`). Port 3000 is the production web server, not the API. |
| Format | JSON, `Content-Type: application/json` |
| IDs | Opaque strings, always called `id`. The API maps MongoDB `_id` to `id`; `_id` and `ObjectId` never appear in a response. |
| Timestamps | ISO 8601 UTC strings, for example `2026-11-13T10:00:00.000Z` |
| Field names | camelCase |
| Codes | lowercase `snake_case` everywhere (error codes, issue codes), matching the existing validator |
| Success bodies | Return the resource, wrapped by name (`{ "workflow": ... }`). **No `success` flag and no UI `message` text.** The HTTP status already says whether it worked, and the frontend owns the wording shown to users. |
| Tenant | Every workflow and run request is tenant-scoped on the server (see D4). The frontend never decides data access. Other tenants' resources return `404`, not `403`, so their existence is not leaked. |
| Idempotency | `POST /api/workflows/:id/runs` requires an `Idempotency-Key` header. |

## 2. Shared graph model

This is the `WorkflowDefinition` in `packages/shared`. **Validate, create, save and publish all use the
same schema.** Do not wrap it in a `definition` object.

```json
{
  "name": "Order fulfillment",
  "nodes": [
    {
      "id": "trigger",
      "type": "trigger",
      "label": "Order received",
      "position": { "x": 80, "y": 130 },
      "config": {}
    }
  ],
  "edges": [{ "id": "e-trigger-reserve", "from": "trigger", "to": "reserve" }]
}
```

- `type` is a step kind: `trigger | http_request | condition | wait | custom_task`. It selects the worker handler.
- Edges use **`from` / `to`** (not `source` / `target`). The web app converts at its boundary.
- **`label` and `position` are new optional fields (D2).** The current schema has neither, so saving a draft
  would lose the step names and the canvas layout. The run timeline also needs `label`.
- Limits (current): name 1-160 chars; nodes up to 500; edges up to 2000; ids 1-100 chars.

### Issue object (used wherever problems are reported)

```json
{ "code": "cycle", "message": "Workflow graph contains a cycle; DAGs must be acyclic.", "nodeId": "charge" }
```

`code` is one of `duplicate_node_id`, `duplicate_edge_id`, `missing_node_reference`, `cycle`.
`nodeId`, `edgeId` and `path` are optional; they let the canvas highlight the offending node or edge.

## 3. Endpoints

| Method | Path | Purpose | Build in | Status |
|---|---|---|---|---|
| POST | `/api/workflows/validate` | Validate a graph (no saving, no tenant needed) | Exists | Implemented |
| POST | `/api/workflows` | Create a workflow (draft) | Week 2 | Implemented |
| GET | `/api/workflows` | List workflows | Week 2 | Implemented |
| GET | `/api/workflows/:id` | Get one workflow with its draft graph | Week 2 | Implemented |
| PUT | `/api/workflows/:id` | Save the draft | Week 2 | Implemented |
| POST | `/api/workflows/:id/publish` | Publish an immutable version | Week 2 | Implemented |
| POST | `/api/workflows/:id/runs` | Start a run | Week 3 | Implemented |
| GET | `/api/workflows/:id/versions` | List published versions (immutable) | Week 2 | Implemented |
| GET | `/api/workflows/:id/versions/:version` | Get one published version | Week 2 | Implemented |
| GET | `/api/runs` | Run history | Week 3 | Implemented |
| GET | `/api/runs/:id` | Run details and timeline | Week 3 | Implemented |
| GET | `/api/runs/:id/events` | Run trace events (audit timeline, paginated) | Week 3–4 | Implemented |
| POST | `/api/runs/:id/cancel` | Request cancellation (optional) | Week 4, if time permits | Implemented |

No delete endpoints in the MVP.

## 4. Workflow endpoints

### 4.1 Workflow resource

```json
{
  "id": "wf_8f3a",
  "name": "Order fulfillment",
  "status": "draft",
  "latestVersion": null,
  "nodes": [],
  "edges": [],
  "createdAt": "2026-11-16T09:00:00.000Z",
  "updatedAt": "2026-11-16T09:05:00.000Z"
}
```

- A workflow has **one editable draft** (`nodes`, `edges`) and zero or more **immutable versions**.
- `status` is `draft` while `latestVersion` is `null`, and `published` once at least one version exists.
  Editing a published workflow edits the draft only; existing versions never change.
- List items contain `id, name, status, latestVersion, updatedAt` (no `nodes`/`edges`).

### 4.2 Validate

`POST /api/workflows/validate`, body: `WorkflowDefinition`

| Result | HTTP | Body |
|---|---|---|
| Valid | `200` | `{ "valid": true, "nodeCount": 4 }` |
| Graph problems | `422` | `{ "code": "invalid_workflow_graph", "message": "...", "errors": [ Issue, ... ] }` |
| Schema problems (missing name, wrong types, no nodes) | `400` | `{ "code": "invalid_request", "message": "...", "errors": [ { "path": "name", "message": "..." } ] }` |

The current code returns `{ "valid": false, "issues": [...] }` on 422; see section 10.

### 4.3 Create

`POST /api/workflows`, body: the graph model (D3: a draft may have zero nodes).
**`201`** `{ "workflow": Workflow }` with `status: "draft"`.

### 4.4 List / Get

`GET /api/workflows` returns **`200`** `{ "workflows": [ ListItem ] }`.
`GET /api/workflows/:id` returns **`200`** `{ "workflow": Workflow }`, or `404 workflow_not_found`.

### 4.5 Save draft

`PUT /api/workflows/:id`, body: the graph model (full replacement of the draft).
**`200`** `{ "workflow": Workflow }`.

- A draft may be saved while incomplete or not yet valid (for example, mid-edit with a cycle). Only the
  **schema** is enforced (`400 invalid_request`). Full graph validation happens at publish.
- Concurrent edits: last write wins in the MVP (D9).

### 4.6 Publish

`POST /api/workflows/:id/publish`, no body.
**`201`** `{ "workflow": Workflow, "version": { "id": "ver_1c2", "workflowId": "wf_8f3a", "versionNumber": 1, "createdAt": "..." } }`

- The server validates the saved draft first. If invalid: **`422`** `invalid_workflow_graph` with `errors[]`.
- The version is a frozen copy of the draft. `versionNumber` increases by 1 per workflow.
- The frontend should save the draft before publishing; the server publishes **what is saved**, not what is on screen.

## 5. Run endpoints

### 5.1 Run summary

```json
{
  "id": "run_5d1",
  "workflowId": "wf_8f3a",
  "versionNumber": 1,
  "status": "pending",
  "cancelRequested": false,
  "createdAt": "2026-11-23T10:00:00.000Z",
  "startedAt": null,
  "finishedAt": null
}
```

### 5.2 Start a run

`POST /api/workflows/:id/runs`, header `Idempotency-Key: <uuid>` (required), optional body `{ "versionNumber": 1 }`
(default: latest published version).

| Case | HTTP | Body |
|---|---|---|
| Run created and queued | `202` | `{ "run": RunSummary }` (`status: "pending"`) |
| Same key, same tenant and workflow (repeat) | `200` | `{ "run": <the original run> }`, no duplicate |
| Header missing | `400` | `invalid_request` |
| Workflow has no published version | `409` | `workflow_not_published` |
| Workflow / version not found | `404` | `workflow_not_found` |

Server order: create the run record in MongoDB, then enqueue `{ "runId", "tenantId" }` in BullMQ.
The frontend generates one key per click (`crypto.randomUUID()`) and reuses it if it retries the same click.
`202` means *accepted*, not finished.

### 5.3 Run history

`GET /api/runs?workflowId=&status=&limit=&cursor=` returns **`200`**
`{ "runs": [ RunSummary ], "nextCursor": null }`.
Newest first. `limit` defaults to 20 (max 100). Filters and `cursor` paging are Week 4 (D8); until then
`limit` is enough.

### 5.4 Run details and timeline

`GET /api/runs/:id` returns **`200`** `{ "run": RunDetail }`, or `404 run_not_found`.

```json
{
  "run": {
    "id": "run_5d1", "workflowId": "wf_8f3a", "versionNumber": 1,
    "status": "compensating", "cancelRequested": false,
    "createdAt": "...", "startedAt": "...", "finishedAt": null,
    "error": null,
    "steps": [
      {
        "nodeId": "reserve", "label": "Reserve inventory", "kind": "custom_task", "status": "succeeded",
        "attempts": [
          { "attempt": 1, "kind": "execute", "status": "succeeded", "startedAt": "...", "finishedAt": "...", "error": null },
          { "attempt": 1, "kind": "compensate", "status": "running", "startedAt": "...", "finishedAt": null, "error": null }
        ]
      },
      {
        "nodeId": "charge", "label": "Charge payment", "kind": "custom_task", "status": "failed",
        "attempts": [
          { "attempt": 1, "kind": "execute", "status": "failed", "startedAt": "...", "finishedAt": "...", "error": { "message": "Simulated payment failure" } },
          { "attempt": 2, "kind": "execute", "status": "failed", "startedAt": "...", "finishedAt": "...", "error": { "message": "Simulated payment failure" } }
        ]
      }
    ]
  }
}
```

- **Every attempt is listed.** v1.0 had a single `attempt` number per step, which cannot show retries or
  compensation, the two things the demo must show. `attempts[].kind` is `execute` or `compensate`;
  attempt `status` is `running | succeeded | failed`.
- `steps` are in execution order; `label` and `kind` come from the published version.

### 5.5 Cancel (optional)

`POST /api/runs/:id/cancel`, no body. **`200`** `{ "run": RunSummary }` with `cancelRequested: true`.

The run is **not** `cancelled` yet when this returns. The worker stops at the next safe point and then the
status becomes `cancelled`; the frontend keeps polling. (v1.0 returned `status: "cancelled"` together with the
message "Cancellation requested", which contradicts itself.) A run that is already finished returns
**`409`** `run_not_cancellable`. Exact behaviour during execution is for Ruthvik to confirm (D7).

## 6. Statuses

The backend, worker, database and frontend must use exactly these strings. They live in `packages/shared`.

| Kind | Values |
|---|---|
| Workflow | `draft`, `published` |
| Run | `pending`, `running`, `succeeded`, `failed`, `compensating`, `compensated`, `cancelled` |
| Step | `pending`, `running`, `succeeded`, `failed`, `compensated`, `skipped` |
| Attempt | `running`, `succeeded`, `failed` |

**Terminal run statuses** (stop polling): `succeeded`, `failed`, `compensated`, `cancelled`.
A run that fails and is rolled back ends as `compensated`; `failed` means it failed with nothing to compensate
or compensation itself could not finish.

## 7. Errors

**Every non-2xx response uses one body:**

```json
{
  "code": "invalid_request",
  "message": "Human-readable summary for logs and developers",
  "errors": [ { "code": "optional", "message": "What is wrong", "path": "name", "nodeId": "optional", "edgeId": "optional" } ]
}
```

`errors` is optional. `message` is for developers; the UI decides its own wording from `code`.

| HTTP | `code` | When |
|---|---|---|
| 400 | `invalid_request` | Body, query or header fails schema validation (`errors[].path` names the field) |
| 401 | `unauthenticated` | No valid identity / tenant context |
| 403 | `forbidden` | Authenticated but not allowed (for example, not a member of that tenant) |
| 404 | `workflow_not_found`, `run_not_found` | Missing, or belongs to another tenant |
| 409 | `workflow_not_published`, `run_not_cancellable` | Request conflicts with current state |
| 422 | `invalid_workflow_graph` | Graph breaks the rules (`errors[]` are Issue objects) |
| 500 | `internal_error` | Unexpected server error (no stack traces in the body) |
| 502 | `api_unavailable` | Returned by the SvelteKit forwarder when the API is down (already implemented) |

The frontend wraps `fetch` once, parses this shape into an `ApiError`, and handles network failures
(no JSON body) as `api_unavailable`.

## 8. Run progress and responsibilities

- **Progress:** the frontend polls `GET /api/runs/:id` every 2 seconds while the status is not terminal, and
  stops at a terminal status. Server-sent events can replace polling later without changing the shapes (D6).
- A `202` or `201` never means a background run has finished.
- **Frontend (Nilakshi):** one `fetch` wrapper that sends the tenant header, parses `ApiError`, handles
  loading and failure states; never talks to MongoDB or Redis; saves the draft before publishing.
- **Backend (Moulya):** Zod validation with the shared schemas; one error-handling middleware that produces
  section 7; tenant middleware on every non-validate route; MongoDB access only through the data layer;
  create the run first, then enqueue.
- **Shared (Priya, reviewed by both sides):** statuses, schemas and response types in `packages/shared`,
  rebuilt with `npm run build -w @workflow/shared` after any change.
- **Technical agreements:** MongoDB is the source of truth; Redis/BullMQ only delivers jobs; every query is
  tenant-scoped; versions are immutable; run creation is idempotent; the worker runs registered handlers only.

## 9. Open decisions

Each has a recommendation, so approving is a yes/no. **Needed by Fri 13 Nov** unless noted.

| # | Decision | Recommendation | Who decides |
|---|---|---|---|
| D1 | Error format and validate's 422 body | Use the single error body in section 7 everywhere, including validate (replaces `{valid:false, issues}` and `{error, details}`) | Moulya, Nilakshi |
| D2 | Add optional `label` and `position` to nodes, and optional `nodeId`/`edgeId` to issues | Yes. Backward compatible; without it drafts lose layout and the timeline has no step names | Priya (shared), Moulya, Nilakshi |
| D3 | Draft rules | Drafts may have zero nodes and may be invalid; only publish requires a valid graph with at least one node | Moulya |
| D4 | Tenant and auth for the MVP | Interim: the frontend sends `X-Tenant-Id` (and `X-User-Id`); the server accepts them only in dev mode (`AUTH_MODE=dev`) and checks them against the membership collection and seeded demo data. Real login (JWT) only if time permits. Section 1 says the frontend must not choose its tenant; this header is a dev stand-in that is verified, not trusted | Shriyash, Moulya |
| D5 | `id` vs `_id` | `id` (string), mapped at the API boundary | Decided here; confirm |
| D6 | Progress updates | Polling every 2 s for the MVP | Nilakshi, Ruthvik |
| D7 | Cancellation semantics | As in 5.5; optional, Week 4 | Ruthvik, Moulya |
| D8 | Pagination and filters | `limit` now; filters and cursor in Week 4 | Moulya, Nilakshi |
| D9 | Concurrent draft edits | Last write wins in the MVP | Moulya |
| D10 | Step and attempt shape in run details | As in 5.4 (all attempts, `execute` / `compensate`) | Ruthvik, Shriyash |

## 10. Changes needed in the current code once approved

| Area | Change | Owner |
|---|---|---|
| `packages/shared` | Add `label`/`position` (optional) to nodes; `nodeId`/`edgeId` to issues; status constants; response and `ApiError` types; allow empty-node drafts via a separate draft schema | Priya |
| `apps/api` | Error middleware producing section 7; change validate's 422/400 bodies (current code returns `{valid:false, issues}` and `{error, details}`) and update `server.test.ts`; add workflow and run routes | Moulya |
| `apps/web` | Update `src/lib/api.ts` for the new error body; add the `fetch` wrapper (tenant header, `ApiError`); keep `from`/`to` mapping in `editor.svelte.ts`; send `label` and `position` | Nilakshi |
| Docs | Copy the approved version to `docs/api-contracts.md` | Nilakshi |
