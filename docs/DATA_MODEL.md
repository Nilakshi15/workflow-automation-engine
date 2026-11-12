# Data Model (Member 4 — Data & Tenancy)

Design for the MongoDB persistence layer. This document is the Week 1
deliverable that Members 1–3 code against; the schemas, indexes, and the
tenant-scoped repository are implemented next, on top of this design.

Guiding rules (from `docs/TEAM_PLAN.md`):

- MongoDB is the source of truth; Redis/BullMQ only delivers work.
- Every document that belongs to a tenant carries `tenantId`, and every
  query is scoped by it. No route or handler touches a collection without a
  tenant argument.
- Published workflow versions are immutable.
- Step attempts are idempotent: key `runId + stepId + attempt`.

## Collections

### `organizations` (tenants)

| Field | Notes |
|---|---|
| `_id` | Tenant id used as `tenantId` everywhere else |
| `name` | Display name |
| `createdAt`, `updatedAt` | Timestamps |

### `memberships`

| Field | Notes |
|---|---|
| `tenantId` | -> `organizations._id` |
| `userId` | Member identity (auth lands in Week 2) |
| `role` | Simple membership role (e.g. `owner`, `member`) |

Unique index: `(tenantId, userId)`.

### `workflows`

| Field | Notes |
|---|---|
| `tenantId` | Owner tenant |
| `name` | Workflow name |
| `draft` | Current editable `WorkflowDefinition` (see `packages/shared`) |
| `latestVersion` | Highest published version number (0 = never published) |
| `createdAt`, `updatedAt` | Timestamps |

### `workflow_versions` (immutable)

| Field | Notes |
|---|---|
| `tenantId` | Owner tenant |
| `workflowId` | -> `workflows._id` |
| `version` | 1, 2, 3, ... per workflow |
| `definition` | Frozen copy of the published graph |
| `publishedAt`, `publishedBy` | Audit fields |

Unique index: `(tenantId, workflowId, version)`. Updates and deletes are
rejected by the repository layer; publishing inserts a new document.

### `runs`

| Field | Notes |
|---|---|
| `tenantId` | Owner tenant |
| `workflowId`, `version` | The immutable version being executed |
| `status` | Run status — see `apps/worker/src/state.ts` |
| `idempotencyKey` | Client-supplied key from `POST /runs` |
| `startedAt`, `finishedAt` | Timestamps |
| `createdAt`, `updatedAt` | Timestamps |

Unique index: `(tenantId, idempotencyKey)` — a repeated start request with
the same key returns the existing run instead of creating a duplicate.

### `step_attempts`

| Field | Notes |
|---|---|
| `tenantId` | Owner tenant |
| `runId` | -> `runs._id` |
| `stepId` | Node id in the published definition |
| `attempt` | 1-based attempt number |
| `status` | Step status — see `apps/worker/src/state.ts` |
| `output` / `error` | Handler result or failure message |
| `startedAt`, `finishedAt` | Timestamps |

Unique index: `(runId, stepId, attempt)` — this is the idempotency key that
makes at-least-once delivery safe.

### `audit_events`

Append-only record of significant actions (`workflow.published`,
`run.started`, `run.compensated`, ...): `tenantId`, `actorId`, `type`,
`subjectId`, `payload`, `createdAt`.

## Indexes (summary)

- Tenant-first compound indexes on every tenant-owned collection, e.g.
  `(tenantId, workflowId, version)`, `(tenantId, status, createdAt)` for run
  list filters.
- Unique: `(tenantId, userId)` memberships, `(tenantId, workflowId, version)`
  versions, `(tenantId, idempotencyKey)` runs, `(runId, stepId, attempt)`
  attempts.

## Tenant isolation

- A repository module is the only code allowed to build Mongo queries, and
  every function takes `tenantId` as a required first argument.
- API tenant context (middleware, Week 2) derives `tenantId` from the
  authenticated membership — never from a client-supplied field alone.
- Isolation tests (Member 4 owns them): tenant A cannot read, update,
  publish, or run tenant B's workflows; cross-tenant ids return the same
  response as non-existent ids.

## Open decisions for the team

1. MongoDB driver vs. a light ODM — proposal: the official `mongodb`
   driver, keeping the repository layer explicit about tenant scoping.
2. Whether `draft` stays embedded in `workflows` or moves to its own
   collection — proposal: embedded until drafts need their own history.
