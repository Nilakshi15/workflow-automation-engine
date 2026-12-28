# Weekly Report — Week 1 (Contracts, Core Engine & Persistence Skeleton)

**Period:** 2026-11-10 to 2026-11-16
**Milestone Goal:** Agree on shared graph schemas, API Contract v1.1, status enums, MongoDB data model, worker state machines/handlers, initial studio UI, and CI pipeline.

## Summary of Team Progress

| Member | Owner | Week 1 Deliverables | Status |
|---|---|---|---|
| **Member 1 (Frontend)** | Nilakshi Patil (`Nilakshi15`) | Initial repo starter (`c300c0a`), API Contract Draft v1.1 (`eccaadf`), API client & workflow serialization (`efe40de`), multi-page editor & run UI shell (`141bf30`), Week 1 integration PR #12 (`integration/week1-complete`) | Implemented, Integrated & Tested |
| **Member 2 (Backend API)** | Moulya (`virtual`) | Initial validation contract docs (`edb9f3d`, `5910fb2`), converged v1.1 API structure (`/api/workflows`, `/api/runs`, `/health/*`, §7 error format via PR #4) | Implemented & Integrated |
| **Member 3 (Orchestration)** | Ruthvik (`geethudinoyt`) | Run/step state machines (`state.ts`), bounded exponential backoff (`backoff.ts`), registered handlers (`handlers.ts`), run-level DAG orchestrator (`orchestrator.ts`) in PRs #1 & #3 | Implemented, Integrated & Tested |
| **Member 4 (Data & Tenancy)** | Originally assigned: Shriyash (no commits); implemented via `geethudinoyt`, fix by `Nilakshi15` | `docs/DATA_MODEL.md`, `@workflow/data` schemas, `WorkflowRepository`, `InMemoryWorkflowRepository`, `MongoWorkflowRepository`, `INDEX_SPECS`/`ensureIndexes`, `upsertStepAttempt` fix (`c2ad6e8`) | Implemented, Integrated & Tested |
| **Member 5 (Integration/DevOps)** | Priya (`pkpkpk182004`) | GitHub Actions CI workflow (`.github/workflows/ci.yml`, PR #5); designated reviewer/owner of `@workflow/shared` (baseline `c300c0a` by `Nilakshi15`; contract extensions in PRs #3–#4 by `geethudinoyt`) | Implemented, Integrated & Tested |

## Key PRs & Milestones Landed in Week 1

- **PR #1 (`feat/orchestration-state-and-handlers`):** State machines, 5 registered step handlers, bounded exponential backoff, and `docs/ORCHESTRATION.md` + `docs/DATA_MODEL.md`.
- **PR #2 (`feat/data-tenant-repository`):** Tenant-scoped `@workflow/data` package with memory and Mongo implementations and unique indexes.
- **PR #3 (`feat/worker-orchestration-engine`):** Run-level BullMQ jobs (`{ runId, tenantId }`), topological DAG walk, condition branching, retries, cancel, and reverse-order compensation.
- **PR #4 (`feat/api-workflow-runs`):** Full workflow/run REST endpoints and §7 error body.
- **PR #5 (`feature/integration-devops`):** GitHub Actions CI (`build`, `test`, `check`).
- **PR #12 (`integration/week1-complete`):** Consolidated Week 1 across all workspaces and fixed Mongo `upsertStepAttempt` `$set`/`$setOnInsert` conflict (`c2ad6e8`) + cancellation audit payload (`505f8a7`).

## Week 1 Verification Outcome

- **Tested:** Shared graph contract, state machines, backoff, handlers, orchestrator, repository, and API endpoints all passed unit tests; CI ran cleanly on `dev`.
- **Pending moving into Week 2:** Membership-checked tenant auth (`authMode: "dev"`), full node inspector/validation UI, and restart recovery wiring.
