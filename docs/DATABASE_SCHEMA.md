# Database Schema & Indexing

All persistence is implemented in `packages/data` (`@workflow/data`) behind the `WorkflowRepository` interface (`packages/data/src/repository.ts`), with two parity-tested implementations:
- `MongoWorkflowRepository` (`packages/data/src/mongo.ts`) for MongoDB 8 (single-node replica set `rs0` in Docker Compose).
- `InMemoryWorkflowRepository` (`packages/data/src/memory.ts`) for fast unit tests and Docker-free local development.

Document shapes are validated on read with Zod (`packages/data/src/schemas.ts`), and `id` is mapped to/from MongoDB `_id` internally so `_id` never leaks over the API.

## 1. Collections

| Collection | Constant (`COLLECTIONS`) | Purpose |
|---|---|---|
| `organizations` | `organizations` | Tenant organizations (`_id` is `tenantId`) |
| `memberships` | `memberships` | User-to-tenant memberships (`owner` / `member`) |
| `workflows` | `workflows` | Workflow metadata, editable `draft`, and `latestVersion` |
| `workflow_versions` | `workflowVersions` | Immutable published workflow snapshots |
| `runs` | `runs` | Execution runs, status, idempotency key, cancellation flag |
| `step_attempts` | `stepAttempts` | Individual `execute` and `compensate` attempt records |
| `step_states` | `stepStates` | Latest per-step status (`pending`/`running`/`succeeded`/`failed`/`compensated`/`skipped`) |
| `audit_events` | `auditEvents` | Append-only lifecycle & execution trace events |

## 2. Document Schemas

### `organizations`
- `_id` (`id`): `string` (UUID or pinned ID such as `"demo-tenant"`)
- `name`: `string` (1–200 chars)
- `createdAt`, `updatedAt`: `Date`

### `memberships`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `userId`: `string`
- `role`: `"owner" | "member"`
- `createdAt`: `Date`

### `workflows`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `name`: `string` (1–200 chars, synced on `updateDraft`)
- `draft`: `WorkflowDraft` (`{ name, nodes[], edges[] }`; 0 nodes allowed while editing)
- `latestVersion`: `number` (`0` = unpublished; `>= 1` = highest published version)
- `createdAt`, `updatedAt`: `Date`

### `workflow_versions` (Immutable)
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `workflowId`: `string`
- `version`: `number` (`>= 1`, increments monotonically per workflow)
- `definition`: `WorkflowDefinition` (complete frozen graph, 1–500 nodes)
- `publishedAt`: `Date`
- `publishedBy`: `string`

### `runs`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `workflowId`: `string`
- `version`: `number` (`>= 1`)
- `status`: `"pending" | "running" | "succeeded" | "failed" | "compensating" | "compensated" | "cancelled"`
- `idempotencyKey`: `string` (1–200 chars)
- `cancelRequested`: `boolean`
- `error`: `{ message: string } | null`
- `startedAt` (optional), `finishedAt` (optional): `Date`
- `createdAt`, `updatedAt`: `Date`

### `step_attempts`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `runId`: `string`
- `stepId`: `string`
- `kind`: `"execute" | "compensate"`
- `attempt`: `number` (1-based integer)
- `status`: `"running" | "succeeded" | "failed"`
- `output` (optional): `Record<string, unknown>`
- `error` (optional): `{ message: string }`
- `startedAt` (optional), `finishedAt` (optional): `Date`
- `createdAt`, `updatedAt`: `Date`

### `step_states`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `runId`: `string`
- `stepId`: `string`
- `stepKind`: `string`
- `label` (optional): `string`
- `status`: `"pending" | "running" | "succeeded" | "failed" | "compensated" | "skipped"`
- `createdAt`, `updatedAt`: `Date`

### `audit_events`
- `_id` (`id`): `string` (UUID)
- `tenantId`: `string`
- `actorId`: `string` (`demo-user`, `api`, `worker`, `worker-recovery`)
- `type`: `string` (e.g. `workflow.published`, `run.started`, `run.execution_started`, `run.succeeded`, `run.compensated`, `run.failed`, `run.cancelled`)
- `subjectId`: `string` (workflow ID or run ID)
- `payload`: `Record<string, unknown>`
- `createdAt`: `Date`

## 3. Indexes (`INDEX_SPECS`)

Created idempotently on startup via `ensureIndexes(db)` inside `connectWorkflowRepository(mongodbUri)`:

| Collection | Key | Options | Purpose |
|---|---|---|---|
| `memberships` | `{ tenantId: 1, userId: 1 }` | `unique: true` | One membership per user per tenant |
| `workflows` | `{ tenantId: 1, updatedAt: -1 }` | — | Tenant-scoped workflow listing |
| `workflow_versions` | `{ tenantId: 1, workflowId: 1, version: 1 }` | `unique: true` | Enforces unique, immutable version numbers |
| `runs` | `{ tenantId: 1, idempotencyKey: 1 }` | `unique: true` | Per-tenant idempotent run creation (handles `MongoServerError 11000` races) |
| `runs` | `{ tenantId: 1, status: 1, createdAt: -1 }` | — | Run history status filtering (newest first) |
| `runs` | `{ tenantId: 1, workflowId: 1, createdAt: -1 }` | — | Run history workflow filtering (newest first) |
| `step_attempts` | `{ runId: 1, stepId: 1, kind: 1, attempt: 1 }` | `unique: true` | Idempotent attempt upsert across redeliveries |
| `step_attempts` | `{ tenantId: 1, runId: 1 }` | — | Tenant-scoped attempt listing |
| `step_states` | `{ runId: 1, stepId: 1 }` | `unique: true` | Single current state per step per run |
| `audit_events` | `{ tenantId: 1, subjectId: 1, createdAt: 1 / -1 }` | — | Ordered audit trail lookup per tenant/subject |
