# Weekly Report — Week 2 (Build, Publish, Tenant Context & Recovery Hardening)

**Period:** 2026-11-17 to 2026-11-26
**Milestone Goal:** Complete visual node editing/configuration/validation, draft saving and immutable version publishing, membership-verified tenant context, and worker resilience (recovery, logging, deadlines).

## Summary of Team Progress

| Member | Owner | Week 2 Deliverables | Status |
|---|---|---|---|
| **Member 1 (Frontend)** | Nilakshi Patil (`Nilakshi15`) | Complete Week 2 workflow editor (`b17c3b6`): `NodeInspector` for all 5 step kinds, `WorkflowStepNode`, `ValidationPanel` + client validation, `/workflows` catalog & templates, draft save/publish flow; PR #8/#10 accessibility & `run-status.ts` tests | Implemented, Integrated & Tested |
| **Member 2 (Backend API)** | Moulya (`virtual`) | Aligned API contract with v1.1 (`655215b`), `@workflow/data` workspace sync (`7cfde48`), malformed JSON (`400`) & unknown route (`404`) tests (`54b2b22`), dev branch sync (`0c75032`) | Implemented, Integrated & Tested |
| **Member 3 (Orchestration)** | Ruthvik (`geethudinoyt`) | Restart recovery sweep (`recovery.ts`, `8bd1a76`), periodic sweep (`abd53ac`), `GET /api/runs/:id/events` (`5dc0089`), readiness probe (`9084f63`), structured JSON logger (`e457b52`), duplicate-delivery guard (`3346a8e`), HTTP timeout (`093dd91`), compensating-run recovery (`0f65420`), run deadline (`0ab96b8`), condition resume (`2096f52`), interrupted attempt cleanup (`cc6ae24`), graceful shutdown (`82f0cff`), version read routes (`b66fd7a`) | Implemented, Integrated & Tested |
| **Member 4 (Data & Tenancy)** | Originally assigned: Shriyash (no commits); implemented via `geethudinoyt` | Organizations/memberships repository + `seedDemoTenant` (`demo-tenant` / `demo-user`) + `authMode: "dev"` middleware (PR #6), `listStaleRuns` & audit events, 7-test tenant isolation suite (`isolation.test.ts`, `fe015b7`), `ping()` readiness probe | Implemented, Integrated & Tested |
| **Member 5 (Integration/DevOps)** | Priya (`pkpkpk182004`) | `PUT /api/workflows/:id` draft update & cross-tenant isolation tests (PR #13, `336d3ae`, merged `706e13b`); collaborative docs portal (`indocs`, PR #9) & `.github/pull_request_template.md` | Implemented, Integrated & Tested |

## Key Week 2 Review Criteria Verified

1. **Publish valid workflows:** `POST /api/workflows/:id/publish` validates full graph and freezes immutable snapshots in `workflow_versions` (plus `GET /api/workflows/:id/versions[/:version]`).
2. **Invalid graphs rejected (`422`):** Both `/validate` and `/publish` return contract §7 `invalid_workflow_graph` with per-node/edge issues.
3. **Cross-tenant reads/writes rejected (`404`):** Proven by `packages/data/src/isolation.test.ts` (7 tests) and `apps/api/src/server.test.ts`.
4. **Tenant membership auth (`authMode: "dev"`):** Returns `401` when identity headers are absent and `403 forbidden` for non-members.
5. **Canvas editing & validation:** Users can add, drag, connect, configure, and validate all 5 step kinds in `apps/web`.

## Week 2 Verification Outcome

- **Tested:** All workspace unit tests (data, shared, api, web, worker), `svelte-check`, and production builds passed after PRs #12 and #13 landed on `dev`.
- **Pending moving into Week 3:** Full Week 3 run timeline UI, cross-workflow idempotency race hardening, executable demo scenarios, and end-to-end integration tests.
