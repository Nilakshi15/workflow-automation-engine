# Integration Log

How parallel team work is brought together without disturbing anyone's
branches. Newest first. The goal: one efficient `dev` that everyone can
build on, with every integration decision written down.

## 2026-11-14 — Nilakshi's frontend (`feature/frontend-developer`) into `dev`

**Owner of the work:** Nilakshi (frontend). **Integration by:** Ruthvik
(geethudinoyt), at the team's request, on `integrate/nika-frontend`.
Her original branch was not modified.

### What her branch brought

- Reworked workflow editor: `NodeInspector` (per-node config), step
  palette/steps with default configs, canvas and toast improvements.
- New pages: dashboard home, workflows list/detail, runs list, and a run
  monitoring/detail page.
- API client (`api.ts`) built against API Contract v1.1: tenant header,
  `Idempotency-Key`, §7 `ApiError` handling, workflow serialization with
  `label`/`position`/node `config`.
- `docs/API_CONTRACT.md` (her copy of the contract draft).

### Conflicts and how they were resolved

Only 4 files had changed on both sides since the common ancestor:

| File | Resolution |
|---|---|
| `apps/web/src/lib/api.ts` | Kept hers; applied 2 backend-compat fixes (below) |
| `apps/web/src/lib/editor.svelte.ts` | Kept hers (superset: save/publish/run + node config state) |
| `apps/web/src/lib/components/PageHeading.svelte` | Kept hers |
| `apps/web/src/routes/+page.svelte` | Kept hers (dashboard home; editor lives under `/workflows/[id]`) |

`RunPanel.svelte` (from PR #7) was removed: her runs list/detail pages
supersede the minimal inline timeline panel. All backend/API/worker/data
code is unchanged by this integration.

### Backend-compatibility fixes applied during the merge

1. `DEFAULT_TENANT_ID`: `"tenant-a"` → `"demo-tenant"` — the tenant the
   API seeds and membership-checks in `AUTH_MODE=dev`.
2. `apiRequest` now also sends `X-User-Id: demo-user` — dev auth returns
   401/403 without a verified user header.

### Verification

- `npm run check`: svelte-check 0 errors/warnings.
- `npm run build`: all workspaces pass.
- `npm test`: 58/58 pass.
- Her branch alone was also verified to build/check clean before merging.

### Communications

- PR into `dev` requests Nilakshi's review of her own UI's integration
  (credit and final say stay with her) and notes the 2 tenant fixes.
- pkpkpk182004's PR #5 (CI) reviewed with an approving comment and
  merged; the first CI run on `dev` passed (build/test/check). This
  integration PR is mergeable/clean on top of that state.
- Moulya's docs-only branches (`feature/backend-api`,
  `feat/api-validation-contract`) are superseded by the implemented API
  and `docs/API_CONTRACT.md`; no action taken on his branches — a polite
  note in the integration PR asks him to confirm they can be closed.

### Follow-ups after this lands

- Live end-to-end run with Docker Compose (Mongo + Redis + worker + web).
- Nilakshi confirms the integrated UI behaviour; any UI fixes go on her
  next feature branch off the new `dev`.

## Member 1 (frontend) completion — stacked on this integration

Branch `feat/member1-frontend-complete` (PR to be opened against this
branch so Nilakshi reviews everything in one place):

| Member 1 task (TEAM_PLAN) | Status after this branch |
|---|---|
| App shell + navigation | Already done (Nilakshi's UI, PR #8) |
| Node config panel per step kind | Already done (`NodeInspector`) |
| Draft save + publish UI | Already done |
| Validation per-node highlighting | Already done (issues by `nodeId`) |
| Run controls + cancel | Already done |
| Live polling 2s until terminal | Hardened: shared `src/lib/run-status.ts` (`shouldPollRun`) now used by run detail |
| Execution timeline | Already done |
| Loading/error/empty + run history filters | Already done |
| Accessibility | Added: skip-to-content link, `<main>` landmark, labelled canvas region |
| Member 1-owned tests | **Added**: vitest suite `src/lib/run-status.test.ts` (7 tests: terminal set, polling, labels/tones, durations); `npm run test -w @workflow/web` |

Owner quickstart lives in `apps/web/README.md` (page map, key files,
checks). Nothing on Nilakshi's own branch was modified.
