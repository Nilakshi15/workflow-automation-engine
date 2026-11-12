
# Backend API Contract

## 1. Purpose

This document defines the backend API structure, existing workflow validation endpoint, and proposed API contracts for the Workflow Automation Engine.

**Note:** Planned features are not considered implemented until they are built and tested.

## 2. Backend API Structure

The backend uses Node.js, Express 5, TypeScript and Zod.

The API is responsible for:
- Workflow validation.
- Workflow creation, retrieval and updating.
- Publishing immutable workflow versions.
- Creating and retrieving workflow runs.
- Cancelling runs, if included in the agreed MVP.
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

## 4. Existing Workflow Validation API

### Endpoint

- Method: POST
- URL: `/api/workflows/validate`
- Content-Type: `application/json`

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

### Validation Rules

- Workflow name must contain 1–160 characters after trimming.
- At least one node is required.
- Maximum nodes: 500.
- Maximum edges: 2,000.
- Node IDs must be unique.
- Edge IDs must be unique.
- Every edge must reference existing nodes.
- Cycles are not allowed. The workflow must be a directed acyclic graph (DAG).

### Successful Response

HTTP 200

```json
{
  "valid": true,
  "nodeCount": 2
}
```

### Invalid Request Response

HTTP 400

```json
{
  "error": "invalid_workflow_definition",
  "details": []
}
```

### Invalid Graph Response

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

### Step Types

The shared contract declares these step kinds:

- trigger
- http_request
- condition
- wait
- custom_task

Note: The current schema accepts any non-empty string for the node type. The list above does not currently act as an enforced enum.

## 5. Proposed Workflow API Endpoints

These endpoints are suggested in the Team Guide and require implementation.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/workflows` | Create a workflow |
| GET | `/api/workflows` | List workflows |
| GET | `/api/workflows/:id` | Retrieve a workflow |
| PUT | `/api/workflows/:id` | Save or update a workflow draft |
| POST | `/api/workflows/validate` | Validate a workflow graph (exists today) |
| POST | `/api/workflows/:id/publish` | Publish an immutable workflow version |

## 6. Proposed Run API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/workflows/:id/runs` | Start a run from a published version |
| GET | `/api/runs` | List runs |
| GET | `/api/runs/:id` | Retrieve a run with step attempts and events |
| POST | `/api/runs/:id/cancel` | Request run cancellation, if agreed for the MVP |

### Idempotency

The run creation endpoint must accept an `Idempotency-Key` request header.

This helps prevent duplicate run creation when the same request is submitted more than once.

The exact idempotency behaviour and response format must be agreed with the team.

## 7. Proposed Run and Step Statuses

The following status names are proposed in the Team Guide and must be confirmed during Week 1.

### Run Statuses

- pending
- running
- succeeded
- failed
- compensating
- compensated
- cancelled

### Step Statuses

- pending
- running
- succeeded
- failed
- compensated
- skipped

## 8. API and Database Coordination

The API must use Shriyash's tenant/auth middleware on every route.

Every data query must be scoped to the relevant tenant.

Workflow, version and run persistence must use tenant-scoped repository methods.

The API and database responsibilities must be agreed between Moulya and Shriyash.

## 9. API and Worker Coordination

When a run is requested:

1. The API creates the run record first.
2. The API then adds a job to Redis/BullMQ.
3. The queue payload must contain:

```json
{
  "runId": "...",
  "tenantId": "..."
}
```

4. The worker processes the job.
5. The worker records run and step updates through the agreed database integration.

This flow must be agreed between Moulya and Ruthvik.

## 10. Frontend and API Coordination

The frontend and backend developers must agree on:

- Endpoint paths.
- Request body formats.
- Response formats.
- Validation error formats.
- Run status fields.
- Workflow publishing behaviour.
- Run creation and retrieval.

Owners: Nilakshi and Moulya.

## 11. Engineering Rules

- MongoDB is the source of truth.
- Redis/BullMQ is used for job delivery.
- Published workflow versions are immutable.
- Every data query must be tenant-scoped.
- Job delivery is assumed to be at least once.
- Attempts must be idempotent, keyed by runId, stepId and attempt.
- Only registered step handlers may execute. Arbitrary user-supplied code must not run.

## 12. Implementation Status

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
| Tenant/auth middleware integration | Pending |
| Consistent API error handling | To be finalized |

## 13. Implementation Files

Existing implementation:

- `apps/api/src/workflows/routes.ts`
- `apps/api/src/app.ts`
- `packages/shared/src/workflow.ts`
- `packages/shared/src/workflow.test.ts`

Future route modules may include:

- `apps/api/src/runs/routes.ts`

## 14. Week 1 Deliverables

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

**Document status:** Draft for team review.

**Owner:** Member 2 – Backend API (Express)
