# Member 4 Progress Report — Data & Tenancy

### Member identity and responsibility

- **Original planning assignment:** Shriyash (Member 4 in the original Week 1 planning docs [`docs/API_CONTRACT.md`](../API_CONTRACT.md) and [`docs/TEAM_PLAN.md`](../TEAM_PLAN.md); did not contribute to project implementation)
- **Completed by:** **Nilakshi Patil** (`Nilakshi15`, integration, remaining assigned responsibilities, verification, and cloud MongoDB Atlas configuration), alongside foundational Week 1–2 `packages/data` commits authored collaboratively under `geethudinoyt` (Ruthvik, Member 3) and `virtual` (Moulya, Member 2)
- **Assigned role:** Database & Multi-Tenancy Developer (Member 4)
- **Main responsibilities:**
  - MongoDB data model design (`organizations`, `memberships`, `workflows`, `workflow_versions`, `runs`, `step_attempts`, `step_states`, `audit_events`).
  - Compound tenant-first indexes and uniqueness constraints (`ensureIndexes`).
  - Tenant-scoped `WorkflowRepository` interface with in-memory and MongoDB implementations.
  - Tenant membership verification (`authMode: "dev"`) and seeded demo tenant (`demo-tenant` / `demo-user`).
  - Tenant isolation tests and audit event persistence.

> **Attribution note:** In the initial planning docs (`docs/API_CONTRACT.md`, `docs/TEAM_PLAN.md`), Data & Tenancy (Member 4) was originally assigned to **Shriyash**. However, Shriyash did not contribute to the actual project implementation, and no commits authored by a `Shriyash` account appear in Git history. Foundational Week 1–2 `packages/data` and `docs/DATA_MODEL.md` commits were authored under `geethudinoyt` (Ruthvik, Member 3), with targeted fixes/tests contributed by `Nilakshi15` (`c2ad6e8`) and `virtual` (`a5acca8`). **Nilakshi Patil** completed the remaining assigned responsibilities, Week 4 integration/verification, and live cloud demo MongoDB Atlas setup (`workflow_engine`).

---

### Week 1 — Work completed

- **Tasks implemented:**
  - Designed the seven-collection MongoDB persistence architecture in `docs/DATA_MODEL.md` (`c24cd96`, 2026-11-12).
  - Implemented `@workflow/data` (`packages/data`) in PR #2 (`f9fe88a` / `528afc8`, 2026-11-12): Zod schemas (`schemas.ts`), TypeScript document types (`types.ts`), `WorkflowRepository` interface (`repository.ts`), `InMemoryWorkflowRepository` (`memory.ts`), `MongoWorkflowRepository` (`mongo.ts`), and `INDEX_SPECS` / `ensureIndexes`.
  - Extended `packages/data` for run-level execution (`step_states` collection, `kind: execute|compensate` attempts, `requestRunCancellation`, `connectWorkflowRepository` helper) in PR #3 (`71605cd` / `0930476`, 2026-11-13).
- **Features delivered:**
  - Tenant-scoped persistence layer where every query requires `tenantId` and cross-tenant access returns `null` / empty.
  - Immutable `workflow_versions` enforcement and deep-cloned `InMemoryWorkflowRepository` snapshots.
  - Unique indexes on `(tenantId, userId)`, `(tenantId, workflowId, version)`, `(tenantId, idempotencyKey)`, `(runId, stepId, kind, attempt)`, and `(runId, stepId)`.
- **Important files / modules:**
  - `docs/DATA_MODEL.md`
  - `packages/data/src/types.ts`, `schemas.ts`, `repository.ts`, `memory.ts`, `mongo.ts`, `index.ts`
  - `packages/data/src/repository.test.ts`, `mongo.test.ts`
- **Tests or validation performed:**
  - 10+ initial repository and index-contract tests passing in `@workflow/data`.
- **Relevant PRs and commits:**
  - PR #1 (`c24cd96`), PR #2 (`f9fe88a`, `528afc8`), PR #3 (`71605cd`, `0930476`).

---

### Week 2 — Work completed

- **Tasks implemented:**
  - Implemented organizations, memberships, and `seedDemoTenant` (`demo-tenant` / `demo-user`, role `owner`) in PR #6 (`cce5bee` / `503d9ee`, 2026-11-14) paired with API `authMode: "dev"` membership verification.
  - Fixed MongoDB `upsertStepAttempt` path conflict (`kind` duplicated in `$set` and `$setOnInsert`) (`c2ad6e8` by `Nilakshi15`, 2026-11-15, plus regression test in `mongo.test.ts`).
  - Added `listStaleRuns` and wired `recordAuditEvent` end-to-end (`8bd1a76`, 2026-11-15).
  - Added `WorkflowRepository.ping()` for real API readiness checks (`9084f63`, 2026-11-19).
  - Added dedicated 7-test tenant isolation suite (`packages/data/src/isolation.test.ts`, `fe015b7`, 2026-11-19).
- **Features delivered:**
  - Verified multi-tenant isolation across workflows, versions, runs, idempotency keys, step states, step attempts, audit events, and memberships.
  - Membership-backed dev authentication (`401` missing headers, `403` non-member, `200` member).
- **Important files / modules:**
  - `packages/data/src/seed.ts`
  - `packages/data/src/isolation.test.ts`
  - `packages/data/src/mongo.ts`, `memory.ts`, `mongo.test.ts`
- **Tests or validation performed:**
  - 7 tenant-isolation tests (`isolation.test.ts`) + `upsertStepAttempt` `$set`/`$setOnInsert` disjoint-key regression test (`mongo.test.ts`).
- **Relevant PRs and commits:**
  - PR #6 (`cce5bee` / `503d9ee`), `c2ad6e8`, `8bd1a76`, `9084f63`, `fe015b7`, `bfdd89e`.

---

### Week 3 — Work completed

- **Tasks implemented:**
  - Added `touchRun(tenantId, runId)` in both `InMemoryWorkflowRepository` and `MongoWorkflowRepository` (`b37d04d`, 2026-11-28) to refresh `updatedAt` without mutating run status during long-running executions.
  - Fixed `updateDraft` to sync workflow `name` in both memory and Mongo implementations (`9021be1` / `7b156a6`), with regression tests in `repository.test.ts` and `server.test.ts`.
  - Tightened `mongo.test.ts` assertion to verify the exact `{ tenantId: 1, idempotencyKey: 1 }` unique index (`a5acca8`, 2026-12-02).
- **Features delivered:**
  - Complete persistence contract supporting run heartbeats, draft name updates, concurrent idempotency enforcement, and audit traces.
- **Important files / modules:**
  - `packages/data/src/repository.ts`, `memory.ts`, `mongo.ts`, `schemas.ts`
  - `packages/data/src/repository.test.ts`, `mongo.test.ts`, `isolation.test.ts`
- **Tests or validation performed:**
  - `@workflow/data` test suite: **23/23 tests passing** (7 in `isolation.test.ts`, 4 in `mongo.test.ts`, 12 in `repository.test.ts`).
- **Relevant PRs and commits:**
  - `b37d04d` (PR #11), `a5acca8` (`feature/backend-api`), `7b156a6` (PR #11).

---

### Final contribution summary

- **Overall deliverables:**
  - `@workflow/data` package with Zod schemas, tenant-scoped `WorkflowRepository`, `InMemoryWorkflowRepository`, `MongoWorkflowRepository`, index specifications, demo tenant seeder, and isolation/contract test suites.
- **Important technical contributions:**
  - Strict tenant-first design preventing cross-tenant reads/writes or cross-tenant idempotency collisions.
  - Idempotent `(runId, stepId, kind, attempt)` attempt upsert and `(tenantId, idempotencyKey)` run creation handling MongoDB duplicate key (`11000`) races.
- **Dependencies on other members:**
  - Uses `@workflow/shared` graph schemas and status enums; consumed directly by `apps/api` and `apps/worker`.
- **Current completion status:**
  - **Implemented & Integrated:** Full repository contract implemented for both Memory and MongoDB and wired into API and worker.
  - **Tested:** 23/23 unit, isolation, and mock-Mongo contract tests pass.
  - **Verified in live cloud demo (`2026-12-28`):** Connected live to MongoDB Atlas M0 (`workflow_engine`), verified via `/health/ready`, persisted demo workflows/runs, and end-to-end execution of `Order Fulfillment Saga` (`849b18a7-d3ec-4359-aa42-90ea4d50e3fa`).
