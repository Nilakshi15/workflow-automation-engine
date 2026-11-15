
# Backend API Contract

## 1. Purpose

This document defines the existing backend API implementation and the proposed API contracts for the Workflow Automation Engine.

It is aligned with API Contract v1.1, which is currently proposed and subject to team approval.

**Note:** Proposed features are not considered implemented until they are built and tested. Final implementation must follow the approved team contract.

## 2. Backend API Structure

The backend uses Node.js, Express 5, TypeScript and Zod.

The API is responsible for:
- Workflow validation.
- Workflow creation, retrieval and updating.
- Publishing immutable workflow versions.
- Creating and retrieving workflow runs.
- Run cancellation, if included in the agreed MVP.
- Request validation and consistent error responses.
- Tenant-scoped access through authentication and tenant middleware.

## 3. Proposed Folder Structure

```text
apps/api/src/
├── workflows/
│   └── routes.ts
├── runs/
│   └── routes.ts
├── app.ts
├── config.ts
├── server.ts
└── server.test.ts
```

### File Responsibilities

| File | Responsibility |
|---|---|
| workflows/routes.ts | Workflow validation and workflow endpoints |
| runs/routes.ts | Run creation, retrieval and cancellation |
| app.ts | Express application and route registration |
| config.ts | Application configuration |
| server.ts | API server startup |
| server.test.ts | API server tests |

The exact module structure may be adjusted as implementation progresses.

## 4. API Conventions

The following conventions are proposed in API Contract v1.1:

- API requests and responses use JSON.
- Field names use camelCase.
- API responses use `id`, not MongoDB `_id`.
- IDs are treated as opaque strings.
- Timestamps use ISO 8601 UTC strings.
- Successful responses are wrapped using resource names such as `workflow` and `run`.
- Non-success responses follow a common error structure.
- All workflow and run resources are tenant-scoped.
- Requests from one tenant must not access another tenant's resources.

## 5. Existing Workflow Validation API

### Endpoint

- Method: POST
- URL: `/api/workflows/validate`
- Content-Type: `application/json`

This endpoint currently validates workflow definitions without saving them.

### Request Body

```json
{
  "name": "My First Workflow",
  "nodes": [
    {
      "id": "node1",
      "type": "trigger",
      "config": {}
    },
    {
      "id": "node2",
      "type": "wait",
      "config": {}
    }
  ],
  "edges": [
    {
      "id": "edge1",
      "from": "node1",
      "to": "node2"
    }
  ]
}
```

### Current Validation Rules

- Workflow name must contain 1–160 characters after trimming.
- At least one node is currently required by the existing validation schema.
- Maximum nodes: 500.
- Maximum edges: 2,000.
- Node IDs must be unique.
- Edge IDs must be unique.
- Every edge must reference existing nodes.
- Cycles are not allowed.
- The workflow must form a directed acyclic graph (DAG).

### Successful Response

HTTP 200

```json
{
  "valid": true,
  "nodeCount": 2
}
```

### Current Invalid Request Response

HTTP 400

```json
{
  "error": "invalid_workflow_definition",
  "details": []
}
```

### Current Invalid Graph Response

HTTP 422

```json
{
  "valid": false,
  "issues": [
    {
      "code": "cycle",
      "message": "Workflow graph contains a cycle; DAGs must be acyclic."
    }
  ]
}
```

**Important:** The above 400 and 422 examples describe the existing implementation. API Contract v1.1 proposes a unified error format, which is documented in Section 12.

### Step Types

The shared contract declares these step kinds:

- trigger
- http_request
- condition
- wait
- custom_task

The current schema accepts any non-empty string for the node type. The list above does not currently act as an enforced enum.

## 6. Shared Workflow Graph Model

API Contract v1.1 proposes a common workflow graph model in `packages/shared`.

Validation, draft creation, draft saving and publishing should use the agreed shared schemas.

### Node Structure

Nodes should support the following fields:

```json
{
  "id": "node-1",
  "type": "http_request",
  "label": "Fetch User Data",
  "position": {
    "x": 100,
    "y": 200
  },
  "config": {}
}
```

- `id`: Unique node identifier.
- `type`: Registered step type.
- `label`: Optional display name.
- `position`: Optional editor position.
- `config`: Node-specific configuration.

### Edge Structure

```json
{
  "id": "edge-1",
  "from": "node-1",
  "to": "node-2"
}
```

Edges use `from` and `to` to reference node IDs.

### Validation Issue Structure

```json
{
  "code": "missing_node_reference",
  "message": "Edge references a node that does not exist",
  "nodeId": "node-1",
  "edgeId": "edge-1",
  "path": "edges"
}
```

The `nodeId`, `edgeId` and `path` fields are optional where applicable.

### Graph Validation Limits

- Workflow name: 1–160 characters.
- Maximum nodes: 500.
- Maximum edges: 2,000.
- Node and edge IDs: 1–100 characters.
- Duplicate node IDs are not allowed.
- Duplicate edge IDs are not allowed.
- Edge references must point to existing nodes.
- Cycles are not allowed.

These fields and rules must be reflected in the finalized shared schemas.

## 7. Proposed Workflow API Endpoints

These endpoints are proposed in the team contract and require implementation.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/workflows` | Create a workflow draft |
| GET | `/api/workflows` | List workflows |
| GET | `/api/workflows/:id` | Retrieve a workflow |
| PUT | `/api/workflows/:id` | Save or update a workflow draft |
| POST | `/api/workflows/validate` | Validate a workflow graph |
| POST | `/api/workflows/:id/publish` | Publish an immutable workflow version |

### 7.1 Create Workflow

POST `/api/workflows`

- Creates a new workflow draft.
- A draft may contain zero nodes.
- The request uses the shared workflow graph model.

Proposed response: HTTP 201

```json
{
  "workflow": {
    "id": "workflow-1",
    "name": "My Workflow",
    "status": "draft",
    "latestVersion": null,
    "nodes": [],
    "edges": [],
    "createdAt": "2026-11-13T10:00:00.000Z",
    "updatedAt": "2026-11-13T10:00:00.000Z"
  }
}
```

### 7.2 List Workflows

GET `/api/workflows`

Returns workflow summaries without full node and edge data.

Proposed response: HTTP 200

```json
{
  "workflows": [
    {
      "id": "workflow-1",
      "name": "My Workflow",
      "status": "draft",
      "latestVersion": null,
      "createdAt": "2026-11-13T10:00:00.000Z",
      "updatedAt": "2026-11-13T10:00:00.000Z"
    }
  ]
}
```

### 7.3 Retrieve Workflow

GET `/api/workflows/:id`

Returns the workflow, including its nodes and edges.

Proposed response: HTTP 200

```json
{
  "workflow": {
    "id": "workflow-1",
    "name": "My Workflow",
    "status": "draft",
    "latestVersion": null,
    "nodes": [],
    "edges": [],
    "createdAt": "2026-11-13T10:00:00.000Z",
    "updatedAt": "2026-11-13T10:00:00.000Z"
  }
}
```

If the workflow does not exist or belongs to another tenant, return HTTP 404 with `workflow_not_found`.

### 7.4 Update Workflow Draft

PUT `/api/workflows/:id`

- Saves the complete draft graph.
- Uses full replacement rather than partial updates.
- Drafts may be incomplete or contain graph validation issues.
- Request schema validation still applies.
- Full graph validation is required before publishing.
- Last-write-wins behaviour is proposed for MVP.

Proposed response: HTTP 200

```json
{
  "workflow": {
    "id": "workflow-1",
    "name": "Updated Workflow",
    "status": "draft",
    "latestVersion": null,
    "nodes": [],
    "edges": [],
    "createdAt": "2026-11-13T10:00:00.000Z",
    "updatedAt": "2026-11-13T11:00:00.000Z"
  }
}
```

### 7.5 Publish Workflow

POST `/api/workflows/:id/publish`

- Validates the saved workflow draft.
- A valid workflow must contain at least one node.
- Creates an immutable workflow version.
- Increments the version number.
- Published versions cannot be modified.
- Later draft edits must not change previously published versions.
- The frontend must save the draft before publishing.

Proposed response: HTTP 201

```json
{
  "workflow": {},
  "version": {}
}
```

Invalid graph response: HTTP 422 with `invalid_workflow_graph`.

## 8. Proposed Run API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/workflows/:id/runs` | Start a run from a published version |
| GET | `/api/runs` | List workflow runs |
| GET | `/api/runs/:id` | Retrieve run details |
| POST | `/api/runs/:id/cancel` | Request run cancellation, if agreed for MVP |

### 8.1 Create Run

POST `/api/workflows/:id/runs`

Required request header:

`Idempotency-Key: <uuid>`

Optional request body:

```json
{
  "versionNumber": 1
}
```

If `versionNumber` is omitted, the latest published version is used.

Proposed response: HTTP 202

```json
{
  "run": {
    "id": "run-1",
    "workflowId": "workflow-1",
    "versionNumber": 1,
    "status": "pending",
    "cancelRequested": false,
    "createdAt": "2026-11-13T10:00:00.000Z",
    "startedAt": null,
    "finishedAt": null
  }
}
```

### Idempotency Behaviour

- The frontend generates one idempotency key per run creation action.
- The same key must be reused when retrying that action.
- Repeated requests with the same key and tenant/workflow combination return the original run.
- First successful creation returns HTTP 202.
- A repeated request returns HTTP 200 with the original run.
- Missing idempotency header returns HTTP 400 with `invalid_request`.

### Run Creation and Queue Flow

1. Validate the request and published workflow version.
2. Create the run record in MongoDB.
3. Add a job to Redis/BullMQ.
4. Return HTTP 202 to the frontend.
5. The worker processes the queued job.
6. The worker updates run and step information.

The API must create the MongoDB run record before adding the job to the queue.

Queue payload:

```json
{
  "runId": "run-1",
  "tenantId": "tenant-1"
}
```

HTTP 202 means the run has been accepted, not completed.

### 8.2 List Runs

GET `/api/runs`

Supported query parameters:

- `workflowId`: Filter by workflow.
- `status`: Filter by run status.
- `limit`: Number of results.
- `cursor`: Pagination cursor.

Proposed behaviour:

- Default limit: 20.
- Maximum limit: 100.
- Results are ordered newest first.
- Limit support is prioritized for MVP.
- Filters and cursor pagination are planned for Week 4.

Proposed response: HTTP 200

```json
{
  "runs": []
}
```

### 8.3 Retrieve Run Details

GET `/api/runs/:id`

Returns the run summary, steps in execution order and all execution attempts.

Each attempt includes:
- Attempt kind: `execute` or `compensate`.
- Attempt status: `running`, `succeeded` or `failed`.
- Relevant attempt details.

Step label and kind must come from the published workflow version.

Proposed response structure:

```json
{
  "run": {
    "id": "run-1",
    "workflowId": "workflow-1",
    "versionNumber": 1,
    "status": "running",
    "cancelRequested": false,
    "createdAt": "2026-11-13T10:00:00.000Z",
    "startedAt": "2026-11-13T10:01:00.000Z",
    "finishedAt": null,
    "steps": []
  }
}
```

### 8.4 Cancel Run

POST `/api/runs/:id/cancel`

Cancellation is optional for the MVP and requires confirmation from the orchestration developer.

Proposed behaviour:
- Set `cancelRequested` to true.
- The worker stops execution at a safe point.
- The run status later changes to `cancelled`.
- Completed runs return HTTP 409 with `run_not_cancellable`.

Proposed response: HTTP 200

```json
{
  "run": {
    "id": "run-1",
    "status": "running",
    "cancelRequested": true
  }
}
```

## 9. Workflow, Run and Step Statuses

### Workflow Statuses

- draft
- published

A workflow remains a draft until its first version is published.

### Run Statuses

- pending
- running
- succeeded
- failed
- compensating
- compensated
- cancelled

Terminal run statuses:
- succeeded
- failed
- compensated
- cancelled

### Step Statuses

- pending
- running
- succeeded
- failed
- compensated
- skipped

### Attempt Statuses

- running
- succeeded
- failed

Attempt kinds:
- execute
- compensate

These statuses must be consistent across the shared package, API and orchestration engine.

## 10. API and Database Coordination

The API must use Shriyash's tenant/auth middleware on every non-validation route.

### Development Tenant Handling

API Contract v1.1 proposes the following development headers:

- `X-Tenant-Id`
- `X-User-Id`

These headers are a development-mode stand-in, not trusted authentication.

The server must:
- Accept these headers only when `AUTH_MODE=dev`.
- Verify the user belongs to the requested tenant using the membership collection.
- Reject unauthorized tenant access.
- Never allow users to access another tenant's resources.

Production authentication must use the agreed real authentication mechanism.

### Database Rules

- MongoDB is the source of truth.
- Every database query must be tenant-scoped.
- Workflow, version and run persistence must use tenant-scoped repository methods.
- MongoDB `_id` must be mapped to API `id`.
- Published workflow versions must remain immutable.

All database integration details must be agreed between Moulya and Shriyash.

## 11. API and Worker Coordination

When a run is requested:

1. The API validates the request.
2. The API creates the run record in MongoDB.
3. The API adds a job to Redis/BullMQ.
4. The queue payload contains `runId` and `tenantId`.
5. The worker processes the job.
6. The worker records run and step updates through the agreed database integration.

### Engineering Rules

- MongoDB is the source of truth.
- Redis/BullMQ is used for job delivery.
- Job delivery is assumed to be at least once.
- Attempts must be idempotent, keyed by `runId`, `stepId` and attempt.
- Only registered step handlers may execute.
- Arbitrary user-supplied code must not run.
- Published workflow versions are immutable.

This flow must be agreed between Moulya and Ruthvik.

## 12. Error Response Format

API Contract v1.1 proposes one consistent error response structure for all non-2xx responses.

### Standard Structure

```json
{
  "code": "invalid_request",
  "message": "Request validation failed",
  "errors": [
    {
      "path": "name",
      "message": "Name is required"
    }
  ]
}
```

The `errors` field is optional.

### Error Codes and HTTP Statuses

| HTTP Status | Error Code | Meaning |
|---|---|---|
| 400 | invalid_request | Invalid request body or missing required header |
| 401 | unauthenticated | User is not authenticated |
| 403 | forbidden | User is not authorized |
| 404 | workflow_not_found | Workflow does not exist or belongs to another tenant |
| 404 | run_not_found | Run does not exist or belongs to another tenant |
| 409 | workflow_not_published | Workflow has no published version |
| 409 | run_not_cancellable | Run cannot be cancelled |
| 422 | invalid_workflow_graph | Workflow graph validation failed |
| 500 | internal_error | Unexpected server error |
| 502 | api_unavailable | API service is unavailable |

### Proposed Invalid Graph Response

HTTP 422

```json
{
  "code": "invalid_workflow_graph",
  "message": "Workflow graph is invalid",
  "errors": [
    {
      "code": "cycle",
      "message": "Workflow graph contains a cycle"
    }
  ]
}
```

### Important Implementation Note

The existing validation endpoint currently uses different 400 and 422 response formats.

The unified error format is a proposed change under decision D1. The existing implementation must not be treated as already migrated.

## 13. Frontend and API Coordination

The frontend and backend developers must agree on:

- Endpoint paths.
- Request body formats.
- Response formats.
- Shared workflow schemas.
- Validation and API error formats.
- Tenant headers.
- Run status fields.
- Workflow publishing behaviour.
- Run creation and retrieval.
- Run polling behaviour.

### Frontend Integration

- The frontend uses relative `/api/...` routes.
- The SvelteKit server forwards API requests to the backend.
- The frontend must use the agreed API fetch wrapper.
- The frontend must handle the standard `ApiError` format.
- The frontend saves the draft before publishing.
- The frontend generates one idempotency key per run creation action.
- The frontend polls `GET /api/runs/:id` every 2 seconds until the run reaches a terminal status.
- Server-Sent Events may be considered later.

Owners: Nilakshi and Moulya.

## 14. Shared Package Coordination

The shared package `packages/shared` is the source of truth for common API types and schemas.

Proposed shared package changes:

- Add optional `label` and `position` fields to workflow nodes.
- Add optional `nodeId` and `edgeId` fields to validation issues.
- Define workflow, run, step and attempt statuses.
- Define API response types.
- Define the common `ApiError` type.
- Separate draft schema from full graph validation schema.
- Allow drafts with zero nodes.
- Require valid graph structure before publishing.

Owner: Priya, in coordination with Moulya.

Shared package changes must be coordinated before backend implementation depends on them.

## 15. Open Decisions – API Contract v1.1

The following decisions require team confirmation before final implementation.

| Decision | Description | Owner |
|---|---|---|
| D1 | Unified error response format, including validation | Moulya, Nilakshi |
| D2 | Optional node label/position and issue nodeId/edgeId | Priya, Moulya, Nilakshi |
| D3 | Drafts may contain zero nodes; publishing requires a valid graph | Moulya |
| D4 | Development tenant headers and membership verification | Shriyash, Moulya |
| D5 | API uses string `id` instead of MongoDB `_id` | Confirm |
| D6 | Run polling every 2 seconds | Nilakshi, Ruthvik |
| D7 | Run cancellation semantics | Ruthvik, Moulya |
| D8 | Pagination and filtering implementation schedule | Moulya, Nilakshi |
| D9 | Last-write-wins draft update behaviour | Moulya |
| D10 | Run step and attempt response structure | Ruthvik, Shriyash |

These decisions must be confirmed before treating the proposed contract as final.

## 16. Implementation Status

| Feature | Status |
|---|---|
| Workflow validation | Implemented |
| Workflow creation | Pending |
| Workflow listing | Pending |
| Workflow retrieval | Pending |
| Workflow updating | Pending |
| Workflow publishing | Pending |
| Run creation | Pending |
| Run retrieval | Pending |
| Run cancellation | Pending / subject to MVP agreement |
| Unified API error handling | Proposed / pending approval |
| Node label and position support | Proposed / pending shared schema update |
| Draft schema changes | Proposed / pending shared schema update |
| Tenant/auth middleware integration | Pending |
| Idempotent run creation | Pending |
| Run step and attempt details | Pending |

## 17. Implementation Files

Existing implementation:

- `apps/api/src/workflows/routes.ts`
- `apps/api/src/app.ts`
- `packages/shared/src/workflow.ts`
- `packages/shared/src/workflow.test.ts`

Future route modules may include:

- `apps/api/src/runs/routes.ts`

The exact implementation status must be updated as features are completed and tested.

## 18. Backend Developer Responsibilities

As Member 2 – Backend API (Express), responsibilities include:

1. Inspect existing Express routes and validation.
2. Finalize API request and response contracts with the team.
3. Implement workflow creation, listing, retrieval and updating.
4. Implement workflow publishing and immutable version handling.
5. Implement run creation and retrieval.
6. Implement run cancellation if included in the MVP.
7. Apply tenant/auth middleware to every non-validation route.
8. Implement request validation and consistent error handling.
9. Coordinate shared schemas with Priya.
10. Coordinate database and tenant-scoping requirements with Shriyash.
11. Coordinate queue integration with Ruthvik.
12. Write and maintain API tests.

## 19. Week 1 Deliverables

As the Backend API developer, the Week 1 responsibilities are:

1. Inspect existing Express routes and validation.
2. Propose workflow and run endpoint contracts.
3. Define request and response types.
4. Agree on endpoint paths and response formats with the frontend developer.
5. Agree on database and tenant-scoping requirements with the database developer.
6. Agree on the queue payload with the orchestration developer.
7. Document the agreed contracts in the repository.

**Week 1 deadline: Friday, November 13, 2026.**

Final API contracts, statuses and integration details must be confirmed with the relevant team members before implementation.

---

**Document status:** Draft aligned with proposed API Contract v1.1; pending team approval.

**Owner:** Member 2 – Backend API (Express)
