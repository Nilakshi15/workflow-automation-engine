# Data Model (Member 4 — Data & Tenancy)

Design for the MongoDB persistence layer. This document is the Week 1
deliverable that Members 1–3 code against.

**Status:** implemented in `packages/data` (`@workflow/data`) — Zod document
schemas (`src/schemas.ts`), the tenant-scoped `WorkflowRepository` contract
(`src/repository.ts`), an in-memory implementation used by tests
(`src/memory.ts`), the MongoDB implementation with this index set
(`src/mongo.ts`, `ensureIndexes`), and idempotent demo seeding
(`src/seed.ts`, `src/seed-cli.ts`). Both `apps/api` and `apps/worker` are
wired directly to `WorkflowRepository`. See [`docs/DATABASE_SCHEMA.md`](../DATABASE_SCHEMA.md)
and [`docs/TENANCY.md`](../TENANCY.md).

Guiding rules (from `docs/TEAM_PLAN.md`):

- MongoDB is the source of truth; Redis/BullMQ only delivers work.
- Every document that belongs to a tenant carries `tenantId`, and every
  query is scoped by it. No route or handler touches a collection without a
  tenant argument.
- Published workflow versions are immutable.
- Step attempts are idempotent: key `runId + stepId + kind + attempt`.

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
| `cancelRequested` | Cooperative cancellation flag polled by the worker |
| `error` | Terminal failure summary `{ message }` or null |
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
| `kind` | `execute` or `compensate` (contract 5.4) |
| `attempt` | 1-based attempt number within that kind |
| `status` | Attempt status (`running`/`succeeded`/`failed`) |
| `output` / `error` | Handler result or `{ message }` failure object |
| `startedAt`, `finishedAt` | Timestamps |

Unique index: `(runId, stepId, kind, attempt)` — this is the idempotency
key that makes at-least-once delivery safe. `kind` is `execute` or
`compensate` (contract 5.4), and a companion `step_states` collection
(unique `(runId, stepId)`) holds each step's current status for the
timeline and for idempotent resume after a worker restart.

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

## Decisions

1. MongoDB driver vs. a light ODM — **decided:** the official `mongodb`
   driver, keeping the repository layer explicit about tenant scoping
   (implemented in `packages/data/src/mongo.ts`).
2. Whether `draft` stays embedded in `workflows` or moves to its own
   collection — **decided for now:** embedded until drafts need their own
   history.

## Status of follow-ups

- `apps/api` routes and `apps/worker` persistence are wired exclusively to
  `WorkflowRepository` (zero raw Mongo queries in routes or handlers).
- `tests/e2e-integration.test.ts`, `packages/data/src/isolation.test.ts`, and
  `packages/data/src/mongo.test.ts` cover repository semantics, index specs,
  `$set`/`$setOnInsert` disjointness, `tenantId` query scoping, and
  cross-tenant isolation; live MongoDB 8 replica-set execution is documented
  in [`docs/TESTING.md`](../TESTING.md).
- Tenant context middleware (`AUTH_MODE=dev`) verifies `X-User-Id` membership
  via `WorkflowRepository` (`401`/`403`), seeded by `seedDemoTenant` /
  `seedDemoData`; production JWT auth remains post-MVP.

## Crash recovery and duplicate delivery

Execution is idempotent, so worker crashes and duplicate BullMQ
deliveries are safe: each attempt is uniquely keyed by
`runId + stepId + kind + attempt` (unique index), step states are
persisted in MongoDB, and a resumed job skips steps already
`succeeded` or `skipped` instead of re-executing them.
