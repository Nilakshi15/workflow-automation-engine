# Data & Tenancy Module (`packages/data`)

**Ownership & Attribution:** Originally assigned to Shriyash (did not contribute to implementation); completed by **Nilakshi Patil** with foundational Week 1–2 commits by `geethudinoyt` and tests/fixes by `Nilakshi15` and `virtual` (see [Member 4 report](../member-progress/member-4-data-tenancy.md)).
**Stack:** TypeScript, MongoDB 8 official driver (`mongodb` ^6.0.0), Zod 4, `@workflow/shared`

## Collections & Indexes (`docs/DATA_MODEL.md`)

| Collection | Key Indexes | Invariant |
|---|---|---|
| `organizations` | `_id` (tenantId) | Tenant root record |
| `memberships` | Unique `{ tenantId: 1, userId: 1 }` | One role per user per tenant |
| `workflows` | `{ tenantId: 1, updatedAt: -1 }` | Embedded editable draft; `name` synced on `updateDraft` |
| `workflow_versions` | Unique `{ tenantId: 1, workflowId: 1, version: 1 }` | Insert-only immutable published snapshots |
| `runs` | Unique `{ tenantId: 1, idempotencyKey: 1 }`; `{ tenantId: 1, status: 1, createdAt: -1 }` | Tenant-scoped idempotent runs; `touchRun` heartbeat |
| `step_attempts` | Unique `{ runId: 1, stepId: 1, kind: 1, attempt: 1 }`; `{ tenantId: 1, runId: 1 }` | Idempotent execute/compensate attempt log |
| `step_states` | Unique `{ runId: 1, stepId: 1 }` | Current step status & label for resume/timeline |
| `audit_events` | `{ tenantId: 1, subjectId: 1, createdAt: -1 }` | Append-only lifecycle & worker audit trace |

## Repository Implementations

- `packages/data/src/repository.ts`: `WorkflowRepository` interface — every method requires `tenantId` (except `ping()` and `listStaleRuns()`, which returns tenant-tagged `RunDoc` records for the worker recovery sweep).
- `packages/data/src/memory.ts`: `InMemoryWorkflowRepository` — deep-clones documents via `structuredClone` to guarantee version immutability in unit tests and Docker-free local runs.
- `packages/data/src/mongo.ts`: `MongoWorkflowRepository`, `INDEX_SPECS`, `ensureIndexes`, and `connectWorkflowRepository` helper.
- `packages/data/src/seed.ts`: `seedDemoTenant()` creating `demo-tenant` and owner membership for `demo-user`.

## Testing

- `npm test -w @workflow/data`: runs `repository.test.ts`, `mongo.test.ts`, and `isolation.test.ts` (**23 tests**).
- Note: Live MongoDB index enforcement (`MongoServerError 11000`) is contract-tested via mocks and ready for Docker Compose verification.
