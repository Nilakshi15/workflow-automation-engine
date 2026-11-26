# Integration Log

How parallel team work is brought together without disturbing anyone's
branches. Newest first. The goal: one efficient `dev` that everyone can
build on, with every integration decision written down.

## 2026-11-15 — Restart recovery + audit trail wired end-to-end (Members 3 & 4)

Branch: `feat/orchestration-recovery-audit`

- **Recovery sweep**: `listStaleRuns` in `@workflow/data` (memory + Mongo) and `apps/worker/src/recovery.ts` — on worker startup, runs stranded in pending/running/compensating (lost job, crash, Redis flush) are resumed via the idempotent `executeRun`; audited as `run.recovery_requested`.
- **Audit trail wired**: API records `workflow.published`, `run.started`, `run.cancel_requested`; orchestrator records `run.execution_started`/`run.execution_resumed`, `run.succeeded`, `run.compensated`, `run.failed`, `run.cancelled` — all best-effort.

## 2026-11-15 — Member 1 (frontend) completion, stacked on this integration

Branch: `feat/member1-frontend-complete` (base: `integrate/nika-frontend`)

| Member 1 task (TEAM_PLAN) | Status after this branch |
|---|---|
| App shell + navigation | Done (Nilakshi's UI) |
| Node config panel per step kind | Done (`NodeInspector`) |
| Draft save + publish UI | Done |
| Validation per-node highlighting | Done (issues by `nodeId`) |
| Run controls + cancel | Done |
| Live polling 2s until terminal | Hardened: shared `src/lib/run-status.ts` (`shouldPollRun`) used by run detail |
| Execution timeline | Done |
| Loading/error/empty + run history filters | Done |
| Accessibility | Added: skip-to-content link, `<main>` landmark, labelled canvas region |
| Member 1-owned tests | Added: test suite `src/lib/run-status.test.ts` (7 tests: terminal set, polling, labels/tones, durations); `npm run test -w @workflow/web` |

## 2026-11-14 — Nilakshi's frontend (`feature/frontend-developer`) into `dev`

**Owner of the work:** Nilakshi (frontend). **Integration by:** Team on `integration/week1-complete`.

### What her branch brought

- Reworked workflow editor: `NodeInspector` (per-node config), step palette/steps with default configs, canvas and toast improvements.
- New pages: dashboard home, workflows list/detail, runs list, and a run monitoring/detail page.
- API client (`api.ts`) built against API Contract v1.1: tenant header, `Idempotency-Key`, §7 `ApiError` handling, workflow serialization with `label`/`position`/node `config`.
- `docs/API_CONTRACT.md` (her copy of the contract draft).
- Fix for step attempt upsert path conflict in `packages/data/src/mongo.ts`.

### Conflicts and how they were resolved

Only 4 files had changed on both sides since the common ancestor:

| File | Resolution |
|---|---|
| `apps/web/src/lib/api.ts` | Merged: typed API client with tenant headers, error translation, plus backwards-compatible aliases (`saveWorkflow`, `startRun`, `TENANT_HEADERS`, `TERMINAL_RUN_STATUSES`) |
| `apps/web/src/lib/editor.svelte.ts` | Merged: Svelte 5 state machine with node/edge manipulation, topological DAG sort, condition branching, validation highlighting, and compatibility methods (`saveDraft`, `publish`, `startWorkflowRun`, `workflowId`, `schedulePoll`) |
| `apps/web/src/lib/components/PageHeading.svelte` | Merged: dual-mode support for reactive `editor` prop or legacy discrete action props |
| `apps/web/src/routes/+page.svelte` | Merged: Dashboard home view with metrics, workflows catalog table, recent executions table, and modal templates; studio editor at `/workflows/[id]` |
