# API Reference

This reference documents every implemented REST endpoint in `apps/api` (`apps/api/src/app.ts` and `apps/api/src/workflows/routes.ts`).

## 1. General Conventions

- **Browser Proxy:** The SvelteKit frontend (`apps/web/src/routes/api/[...path]/+server.ts`) forwards relative `/api/*` requests to `API_URL` (default `http://localhost:4000`), forwarding `Content-Type`, `X-Tenant-Id`, `X-User-Id`, `Authorization`, and `Idempotency-Key`.
- **Content Type:** `application/json` (request body limit: `256kb`). Malformed JSON returns `400 invalid_request`.
- **IDs & Timestamps:** Opaque string `id` fields (MongoDB `_id` is never exposed); ISO 8601 UTC timestamp strings (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- **Standard Error Envelope:** All non-2xx responses return:
  ```json
  {
    "code": "snake_case_error_code",
    "message": "Human-readable explanation",
    "errors": [{ "code": "optional", "message": "Detail", "path": "optional.field", "nodeId": "optional", "edgeId": "optional" }]
  }
  ```
  (`errors` is omitted when empty.)
- **Authentication & Tenant Requirements:**
  - **Public endpoints** (`/health/live`, `/health/ready`, `/api/workflows/validate`): require no tenant or user headers.
  - **Tenant-scoped endpoints** (all other `/api/workflows/*` and `/api/runs/*` routes): protected by `makeRequireTenant(deps)`:
    - `AUTH_MODE=dev` (default in `apps/api/src/server.ts`): requires non-empty `X-Tenant-Id` and `X-User-Id` headers (`401 unauthenticated` if missing) and verifies membership in `memberships` (`403 forbidden` if not a member). Local dev seeds `demo-tenant` / `demo-user` (`owner`).
    - `AUTH_MODE=header` (trusted gateway / unit test default): requires non-empty `X-Tenant-Id` (`401 unauthenticated` if missing).
  - **Cross-tenant access:** Accessing another tenant's workflow, version, run, or events returns `404` (`workflow_not_found`, `version_not_found`, or `run_not_found`) so resource existence is never leaked.

---

## 2. Health & Readiness Endpoints

### `GET /health/live`

- **Purpose:** Liveness probe for container orchestrators and uptime monitors.
- **Auth / Tenant:** Public.
- **Success (`200 OK`):**
  ```json
  { "status": "ok" }
  ```

### `GET /health/ready`

- **Purpose:** Readiness probe verifying connectivity to the backing store (`repository.ping()`).
- **Auth / Tenant:** Public.
- **Success (`200 OK`):**
  ```json
  { "status": "ready", "checks": { "store": "ok" } }
  ```
- **Error (`503 Service Unavailable`):**
  ```json
  { "status": "not_ready", "checks": { "store": "unreachable" } }
  ```

---

## 3. Workflow Endpoints

### `POST /api/workflows/validate`

- **Purpose:** Validates a complete `WorkflowDefinition` (schema + DAG structural checks: duplicate IDs, missing node references, cycles). Does not persist anything.
- **Auth / Tenant:** Public.
- **Required Headers:** `Content-Type: application/json`
- **Request Body (`WorkflowDefinition`):**
  ```json
  {
    "name": "Order fulfillment",
    "nodes": [
      { "id": "trigger", "type": "trigger", "label": "Order received", "position": { "x": 80, "y": 130 }, "config": {} },
      { "id": "reserve", "type": "custom_task", "label": "Reserve", "position": { "x": 340, "y": 130 }, "config": { "taskName": "reserve" } }
    ],
    "edges": [
      { "id": "e1", "from": "trigger", "to": "reserve" }
    ]
  }
  ```
  `nodes` must contain 1–500 items; `edges` 0–2000 items; `type` must be in `STEP_KINDS` (`trigger | http_request | condition | wait | custom_task`).
- **Success (`200 OK`):**
  ```json
  { "valid": true, "nodeCount": 2 }
  ```
- **Errors:**
  - `400 invalid_request` — Zod schema failure (e.g., empty name, 0 nodes, unknown step `type`).
  - `422 invalid_workflow_graph` — Graph integrity error (`duplicate_node_id`, `duplicate_edge_id`, `missing_node_reference`, `cycle`).

---

### `POST /api/workflows`

- **Purpose:** Creates a new workflow in `draft` state (`latestVersion: null`). Drafts may contain zero nodes (`workflowDraftSchema`).
- **Auth / Tenant:** Tenant-scoped (`X-Tenant-Id`, plus `X-User-Id` in `dev` mode).
- **Required Headers:** `Content-Type: application/json`, tenant auth headers.
- **Request Body (`WorkflowDraft`):** `{ "name": string, "nodes": WorkflowNode[], "edges": WorkflowEdge[] }`
- **Success (`201 Created`):**
  ```json
  {
    "workflow": {
      "id": "uuid",
      "name": "Order fulfillment",
      "status": "draft",
      "latestVersion": null,
      "nodes": [],
      "edges": [],
      "createdAt": "2026-12-06T10:00:00.000Z",
      "updatedAt": "2026-12-06T10:00:00.000Z"
    }
  }
  ```
- **Errors:** `400 invalid_request`, `401 unauthenticated`, `403 forbidden`.

---

### `GET /api/workflows`

- **Purpose:** Lists all workflows belonging to the active tenant (without inlining `nodes`/`edges`).
- **Auth / Tenant:** Tenant-scoped.
- **Success (`200 OK`):**
  ```json
  {
    "workflows": [
      {
        "id": "uuid",
        "name": "Order fulfillment",
        "status": "published",
        "latestVersion": 1,
        "createdAt": "2026-12-06T10:00:00.000Z",
        "updatedAt": "2026-12-06T10:05:00.000Z"
      }
    ]
  }
  ```
- **Errors:** `401 unauthenticated`, `403 forbidden`.

---

### `GET /api/workflows/:id`

- **Purpose:** Fetches a single workflow and its editable draft graph (`nodes` and `edges`).
- **Auth / Tenant:** Tenant-scoped.
- **Success (`200 OK`):** `{ "workflow": WorkflowDetail }`
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 workflow_not_found` (missing or owned by another tenant).

---

### `PUT /api/workflows/:id`

- **Purpose:** Replaces the workflow's draft (`nodes`, `edges`) and syncs `name`. Published immutable versions are never modified.
- **Auth / Tenant:** Tenant-scoped.
- **Required Headers:** `Content-Type: application/json`, tenant auth headers.
- **Request Body (`WorkflowDraft`):** `{ "name": string, "nodes": WorkflowNode[], "edges": WorkflowEdge[] }`
- **Success (`200 OK`):** `{ "workflow": WorkflowDetail }`
- **Errors:** `400 invalid_request`, `401 unauthenticated`, `403 forbidden`, `404 workflow_not_found`.

---

### `POST /api/workflows/:id/publish`

- **Purpose:** Validates the workflow's saved draft against the full `workflowDefinitionSchema` and `validateWorkflowGraph()`, freezes an immutable `workflow_versions` snapshot (`versionNumber = latestVersion + 1`), updates `latestVersion`, and records a `workflow.published` audit event.
- **Auth / Tenant:** Tenant-scoped.
- **Request Body:** None.
- **Success (`201 Created`):**
  ```json
  {
    "workflow": { "...": "status: 'published', latestVersion: 1" },
    "version": {
      "id": "uuid",
      "workflowId": "wf-uuid",
      "versionNumber": 1,
      "createdAt": "2026-12-06T10:05:00.000Z"
    }
  }
  ```
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 workflow_not_found`, `422 invalid_workflow_graph`.

---

### `GET /api/workflows/:id/versions`

- **Purpose:** Lists all immutable published versions for a workflow in ascending `versionNumber` order.
- **Auth / Tenant:** Tenant-scoped.
- **Success (`200 OK`):**
  ```json
  {
    "versions": [
      {
        "id": "ver-uuid",
        "workflowId": "wf-uuid",
        "versionNumber": 1,
        "createdAt": "2026-12-06T10:05:00.000Z",
        "definition": { "name": "...", "nodes": [], "edges": [] }
      }
    ]
  }
  ```
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 workflow_not_found`.

---

### `GET /api/workflows/:id/versions/:version`

- **Purpose:** Retrieves one specific immutable published version snapshot (`:version` positive integer).
- **Auth / Tenant:** Tenant-scoped.
- **Success (`200 OK`):** `{ "version": WorkflowVersionDetail }`
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 workflow_not_found`, `404 version_not_found`.

---

## 4. Run Endpoints

### `POST /api/workflows/:id/runs`

- **Purpose:** Creates a workflow run from a published version (default: `latestVersion`), records a `run.started` audit event, and enqueues `{ runId, tenantId }` to BullMQ (`jobId = runId`). Idempotent per `(tenantId, Idempotency-Key)`.
- **Auth / Tenant:** Tenant-scoped.
- **Required Headers:** `Idempotency-Key: <non-empty string>` (plus tenant auth headers).
- **Optional Request Body:** `{ "versionNumber": 1 }` (positive integer; defaults to `workflow.latestVersion`).
- **Success Responses:**
  - `202 Accepted` (new run created and enqueued): `{ "run": RunSummary }`
  - `200 OK` (repeated `Idempotency-Key` for the same tenant and workflow): `{ "run": RunSummary }`
- **Errors:**
  - `400 invalid_request` — missing `Idempotency-Key` or invalid `versionNumber`.
  - `401 unauthenticated`, `403 forbidden`.
  - `404 workflow_not_found` — workflow or requested version does not exist for this tenant.
  - `409 workflow_not_published` — workflow has `latestVersion === 0`.
  - `409 idempotency_key_conflict` — `Idempotency-Key` was already used for a different workflow within the same tenant (including concurrent race conditions).
  - `500 internal_error` — run was persisted in MongoDB, but BullMQ enqueue failed (recoverable via worker recovery sweep).

---

### `GET /api/runs`

- **Purpose:** Lists runs for the active tenant, ordered newest first, with optional filtering and offset cursor pagination.
- **Auth / Tenant:** Tenant-scoped.
- **Query Parameters:**
  - `status` (optional): one of `pending | running | succeeded | failed | compensating | compensated | cancelled`. Invalid values return `400 invalid_request`.
  - `workflowId` (optional): filter runs by workflow ID.
  - `limit` (optional): integer clamped to `1..100` (default `20`).
  - `cursor` (optional): non-negative integer offset string (default `"0"`).
- **Success (`200 OK`):**
  ```json
  {
    "runs": [
      {
        "id": "run-uuid",
        "workflowId": "wf-uuid",
        "versionNumber": 1,
        "status": "succeeded",
        "cancelRequested": false,
        "createdAt": "2026-12-06T10:06:00.000Z",
        "startedAt": "2026-12-06T10:06:00.050Z",
        "finishedAt": "2026-12-06T10:06:01.200Z"
      }
    ],
    "nextCursor": "20"
  }
  ```
- **Errors:** `400 invalid_request`, `401 unauthenticated`, `403 forbidden`.

---

### `GET /api/runs/:id`

- **Purpose:** Retrieves full run details and step-level execution timeline in topological order, including all `execute` and `compensate` attempts.
- **Auth / Tenant:** Tenant-scoped.
- **Success (`200 OK`):**
  ```json
  {
    "run": {
      "id": "run-uuid",
      "workflowId": "wf-uuid",
      "versionNumber": 1,
      "status": "compensated",
      "cancelRequested": false,
      "createdAt": "...",
      "startedAt": "...",
      "finishedAt": "...",
      "error": { "message": "Carrier API unavailable" },
      "steps": [
        {
          "nodeId": "reserve",
          "label": "Reserve Stock",
          "kind": "custom_task",
          "status": "compensated",
          "attempts": [
            { "attempt": 1, "kind": "execute", "status": "succeeded", "startedAt": "...", "finishedAt": "...", "error": null },
            { "attempt": 1, "kind": "compensate", "status": "succeeded", "startedAt": "...", "finishedAt": "...", "error": null }
          ]
        }
      ]
    }
  }
  ```
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 run_not_found`.

---

### `GET /api/runs/:id/events`

- **Purpose:** Lists persisted audit trace events for a run in chronological order (`createdAt` ascending) with bounded pagination.
- **Auth / Tenant:** Tenant-scoped.
- **Query Parameters:**
  - `limit` (optional): integer clamped to `1..500` (default `100`).
  - `cursor` (optional): non-negative integer offset string (default `"0"`).
- **Success (`200 OK`):**
  ```json
  {
    "events": [
      {
        "id": "evt-uuid",
        "type": "run.started",
        "actorId": "demo-user",
        "subjectId": "run-uuid",
        "createdAt": "2026-12-06T10:06:00.000Z",
        "payload": { "workflowId": "wf-uuid", "version": 1 }
      }
    ],
    "total": 4,
    "nextCursor": null
  }
  ```
- **Errors:** `401 unauthenticated`, `403 forbidden`, `404 run_not_found`.

---

### `POST /api/runs/:id/cancel`

- **Purpose:** Requests cooperative cancellation of a non-terminal run (`cancelRequested: true`) and records a `run.cancel_requested` audit event. The worker halts at the next step or retry boundary and transitions the run to `cancelled`.
- **Auth / Tenant:** Tenant-scoped.
- **Request Body:** None.
- **Success (`200 OK`):** `{ "run": RunSummary }` (`cancelRequested: true`).
- **Errors:**
  - `401 unauthenticated`, `403 forbidden`.
  - `404 run_not_found`.
  - `409 run_not_cancellable` — run is already in a terminal status (`succeeded`, `failed`, `compensated`, `cancelled`).
