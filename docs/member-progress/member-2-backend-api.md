# Member 2 Progress Report — Backend API

### Member identity and responsibility

- **Actual member name:** Moulya (`virtual <moulyakm1002@gmail.com>`)
- **Assigned role:** Backend API Developer (Member 2)
- **Main responsibilities:**
  - Express 5 REST API structure and routing (`apps/api`).
  - Request validation using `@workflow/shared` Zod schemas and consistent API Contract §7 error responses.
  - Workflow CRUD, draft saving, immutable publishing, and version endpoints.
  - Idempotent run creation (`Idempotency-Key`), run history pagination/filtering, run detail timeline assembly, and run cancellation endpoints.
  - API unit and HTTP integration tests (`apps/api/src/server.test.ts`).

---

### Week 1 — Work completed

- **Tasks implemented:**
  - Documented the initial workflow validation API contract (`edb9f3d`, 2026-11-10) and defined backend API contracts (`5910fb2`, 2026-11-12) on `feat/api-validation-contract` and `feature/backend-api`.
  - Coordinated API Contract v1.1 convergence with Member 1 and Member 3 (PR #4 `feat/api-workflow-runs`, `8ccc0b6` / `b00e39c`, committed by `geethudinoyt` implementing the agreed v1.1 endpoints onto `dev`).
- **Features delivered:**
  - Validation contract (`POST /api/workflows/validate`), health endpoints (`/health/live`, `/health/ready`), and §7 error body specification (`sendError`, `zodErrors`).
- **Important files / modules:**
  - `docs/API_CONTRACT.md`
  - `apps/api/src/app.ts`
  - `apps/api/src/http.ts`
- **Tests or validation performed:**
  - Baseline validation and health endpoint tests verified during Week 1 integration.
- **Relevant PRs and commits:**
  - `edb9f3d` (2026-11-10): `docs: document workflow validation API`
  - `5910fb2` (2026-11-12): `docs: define backend API contracts`
  - `8ccc0b6` / `b00e39c` (2026-11-13, PR #4): `feat(api): workflow and run endpoints per API Contract v1.1`

---

### Week 2 — Work completed

- **Tasks implemented:**
  - Aligned backend API contract documentation with v1.1 (`655215b`, 2026-11-15).
  - Added `@workflow/data` workspace dependency alignment in `apps/api` (`7cfde48`, 2026-11-18).
  - Added API test coverage for malformed JSON bodies and unknown routes (`54b2b22`, 2026-11-21).
  - Merged latest `dev` implementation into `feature/backend-api` (`0c75032`, 2026-11-24).
  - Integrated with PR #6 (`503d9ee`, `authMode: "dev"` membership middleware) and PR #13 (`336d3ae`, draft update & tenant isolation tests).
- **Features delivered:**
  - Verified handling of `400 invalid_request` on malformed JSON, `404 not_found` on unknown `/api/*` routes, draft save & publish validation (`422 invalid_workflow_graph`), and tenant-scoped workflow CRUD.
- **Important files / modules:**
  - `apps/api/package.json`
  - `apps/api/src/app.ts`
  - `apps/api/src/workflows/routes.ts`
  - `apps/api/src/server.test.ts`
- **Tests or validation performed:**
  - HTTP tests covering invalid JSON (`400`), unknown routes (`404`), workflow create/get/list/update/publish, and cross-tenant isolation (`404`).
- **Relevant PRs and commits:**
  - `655215b` (2026-11-15): `docs: align backend API contract with v1.1`
  - `7cfde48` (2026-11-18): `chore(api): add shared data package dependency`
  - `54b2b22` (2026-11-21): `test(api): cover invalid JSON and unknown routes`
  - `0c75032` (2026-11-24): `merge: integrate latest dev implementation`

---

### Week 3 — Work completed

- **Tasks implemented:**
  - Completed Week 3 backend run integration (`83810f5`, 2026-11-27): cross-workflow idempotency checks, draft workflow name sync, and cancellation rejection on already-succeeded runs (`409 run_not_cancellable`).
  - Added unit tests for `sendError` and `zodErrors` API error response helpers (`c88feec`, 2026-11-28).
  - Fixed concurrent race condition for cross-workflow `Idempotency-Key` reuse (`eb0fcda`, 2026-11-29): checks `run.workflowId !== workflow.id` after `repo.createRun(...)` and returns `409 idempotency_key_conflict` with a `RacingRepository` test.
  - Tightened `MongoWorkflowRepository` run idempotency unique index assertion (`a5acca8`, 2026-12-02) in `packages/data/src/mongo.test.ts`.
  - Contributed run history filter client methods and UI polish (`e848bec`, 2026-12-02) on `feature/backend-api` (reconciled with Nilakshi's `/runs` UI).
- **Features delivered:**
  - Race-safe `Idempotency-Key` enforcement across workflows (`409 idempotency_key_conflict`).
  - Run start (`202` created / `200` replay / `409` unpublished), run history (`GET /api/runs` with `status`, `workflowId`, `limit`, `cursor`), run detail timeline (`GET /api/runs/:id` in topological order), and cancellation (`POST /api/runs/:id/cancel` returning `409 run_not_cancellable` on terminal runs).
  - Additionally integrated from PR #11 (`759716f`, `b66fd7a`): version read endpoints (`GET /api/workflows/:id/versions[/:version]`) and paginated `GET /api/runs/:id/events`.
- **Important files / modules:**
  - `apps/api/src/workflows/routes.ts`
  - `apps/api/src/http.ts`
  - `apps/api/src/server.test.ts`
  - `packages/data/src/mongo.test.ts`
- **Tests or validation performed:**
  - `npm test -w @workflow/api`: **24/24 tests passing** (including `sendError`, `zodErrors`, validation, lifecycle, draft rename, concurrent idempotency race, cancellation 409, version reads, and trace event pagination).
- **Relevant PRs and commits:**
  - `83810f5` (2026-11-27): `fix: complete week 3 backend run integration`
  - `c88feec` (2026-11-28): `test: cover API error response helpers`
  - `eb0fcda` (2026-11-29): `fix: reject cross-workflow idempotency conflicts`
  - `a5acca8` (2026-12-02): `test: verify exact run idempotency index`
  - `e848bec` (2026-12-02): `feat(web): add run history filters and UI polish`

---

### Final contribution summary

- **Overall deliverables:**
  - Production-structured Express 5 API implementing every Week 1–3 workflow, version, and run endpoint with consistent §7 error responses and comprehensive HTTP/unit test coverage.
- **Important technical contributions:**
  - Concurrent `Idempotency-Key` conflict guard (`409 idempotency_key_conflict`) verified under simulated racing repository calls.
  - Strict API error helper coverage (`sendError`, `zodErrors`) and malformed-input resilience.
- **Dependencies on other members:**
  - Uses `@workflow/shared` schemas and `topologicalOrder()`, `@workflow/data` `WorkflowRepository`, `@workflow/config` environment validation, and enqueues `{ runId, tenantId }` jobs for `apps/worker`.
- **Current completion status:**
  - **Implemented & Integrated:** All Week 1–3 endpoints and error contracts are implemented and reconciled in `apps/api`.
  - **Tested:** 24/24 `@workflow/api` tests pass against `InMemoryWorkflowRepository` (note: inside restricted sandboxes, loopback HTTP tests require network/port binding permission; live Redis/Mongo enqueue path is validated structurally and via startup fallback, pending Docker Compose E2E).
  - **Pending (Week 4):** JWT authentication replacing `AUTH_MODE=dev` (`X-Tenant-Id` / `X-User-Id`) when moving beyond MVP dev mode.
