# Daily Work Log — Member 3: Orchestration

Company rule: at least one meaningful commit per working day. "Meaningful"
means a real fix, feature, test, or doc that a reviewer can approve —
never an empty or whitespace commit. This file is the queue and the proof.

**Scope rule: this workstream is Member 3 —
Orchestration only.** Queue, worker, saga state machine, step handlers,
retry/backoff, compensation, recovery, duplicate-delivery safety, and
trace/timeline events. Member 4 (MongoDB models, tenancy, isolation,
seeded data), Member 2 (API), Member 1 (Web UI), and Member 5
(integration/CI) work is NOT ours — we only coordinate at the boundaries
(audit events + run states are the shared surfaces we hand to them).

## Routine (5 steps, ~30–60 min)

1. `git checkout dev && git pull` — start from the latest integration state.
2. Pick the top unchecked **Member 3** item from the backlog below (or a
   fresh orchestration bug you noticed — write it here first).
3. Branch `feat/orchestration-<thing>` or `feat/worker-<thing>`, implement,
   run `npm run build && npm test && npm run check`.
4. Commit with a conventional message, push, open/extend the PR.
5. Tick the item here and add the commit hash + one-line result.

## Member 3 deliverable & tests we own

- Deliverable: workflows execute reliably in the background — topological
  DAG execution, retries with capped exponential backoff, reverse-order
  compensation, idempotent attempts, restart recovery, duplicate-job
  safety, timeline/trace events.
- Own the tests for: state transitions, backoff timing, compensation
  order, duplicate delivery, restart recovery.

## Log

| Date | Commit | Work |
|---|---|---|
| 2026-11-17 | `5dc0089` | Run trace events endpoint (`GET /api/runs/:id/events`) — Member 3 trace events |
| 2026-11-19 | `abd53ac` | Periodic recovery sweep (`startPeriodicRecovery`, non-overlapping, `RECOVERY_SWEEP_INTERVAL_MS`) |
| 2026-11-20 | `e457b52` | Structured JSON worker logging (`logger.ts`) wired into orchestrator, recovery, and worker entrypoint |
| 2026-11-20 | `3346a8e` | Duplicate-delivery guard: per-run in-flight execution map in the orchestrator + 3× concurrent stress test |
| 2026-11-21 | `1920e38` | Compensation-order (4-step strict reverse) + backoff-cap (recorded sleeps) orchestrator tests |
| 2026-11-22 | `093dd91` | HTTP-mock timeout: simulated latency + per-attempt timeout in the `http_request` handler, retries treat timeouts as failed attempts |
| 2026-11-23 | `0f65420` | Compensating-run recovery regression: crashed mid-compensation runs resume undo (never re-execute), proven via orchestrator + recovery sweep |
| 2026-11-24 | `0ab96b8` | Per-run execution deadline (`RUN_DEADLINE_MS`, default 10 min): expiry at step/retry boundaries compensates and ends the run |
| 2026-11-25 | `2096f52` | Condition-branch resume regression: recovered runs restore the branch from the persisted attempt, never re-evaluate |
| 2026-11-25 | `cc6ae24` | Orphaned `running` attempts are closed as interrupted on resume (timeline honesty + `step.attempt_interrupted` trace event) |
| 2026-11-26 | `b3c5ecb` | Refreshed PR #11 onto the new `dev` after PRs #12/#13 merged: conflicts resolved for the newer worker, her fixes kept, full suite re-verified |
| 2026-11-26 | `82f0cff` | Graceful shutdown: SIGTERM aborts runs at step boundaries (`interrupted` outcome), leaving them resumable; Week 2 audit completed |
| 2026-11-26 | `b66fd7a` | Left-behind audit fixes: published-version read endpoints (`GET /workflows/:id/versions[/:version]`) + PR template |
| 2026-11-28 | `b37d04d` | Run heartbeat (`touchRun`): active long-running runs never look stale to the recovery sweep |
| 2026-11-28 | `6efb459` | Reviewed integrated audit changes; hardened recovered compensation ordering (topological tie-break) + tests for both integrated changes |
| 2026-11-30 | `7b69cb0`, `843253d` | Week 3 kickoff: executable demo scenarios (success / retry / compensated failure) with real handlers + `docs/WEEK3_DEMO.md`; API contract status table synced to Implemented |
| 2026-12-01 | `85a2580` | Unregistered step kind fails the run terminally (step failed + compensation) instead of stranding it in `running` |
| 2026-12-01 | `3e44252` | Bounded-concurrency recovery sweep (`RECOVERY_SWEEP_CONCURRENCY`, default 4) with stable result ordering |
| 2026-12-01 | `c51399f` | Recovery sweep metrics (`recovery.sweep_metrics`: total / byOutcome / durationMs) logged for startup + periodic sweeps |
| 2026-12-02 | `759716f` | Trace-events pagination (`limit`/`cursor`, max 500, `total` + `nextCursor`) on `GET /api/runs/:id/events` |
| 2026-12-03 | `34b8538` | One-command demo rehearsal (`npm run demo`) for the Week 3 checkpoint |
| 2026-12-04 | `7b156a6` | E2E integration suite ported + wired into `npm test`; draft-save name sync fixed (memory + Mongo) with regression test |
| 2026-12-06 | `6de61cf` | CI now runs for PRs into `integration/**` (PR #14 gets a signal); BullMQ job retention so Redis does not grow forever |
| 2026-12-06 | `748da38` | Week 4 Member 3 close-out: corrected stale `docs/ORCHESTRATION.md` sections + acceptance-verification matrix mapping every orchestration criterion to its proving test |
| 2026-12-06 | _this commit_ | Refreshed PR #11 onto `dev` after PR #16 merged the Week 1-3 reconciliation: conflicts resolved (both sides' tests kept), full suite re-verified (171 tests + demo) |

## Backlog — Member 3 only (real work, in order)

- [x] Worker: periodic recovery sweep — recovery previously ran only at
      worker startup; an interval sweep now catches runs stranded while
      the worker stays up (BullMQ job lost, Redis flush)
- [x] Worker: structured JSON logging with runId/tenantId/stepId context
      instead of free-text console logs, so traces are searchable
- [x] Worker: duplicate-delivery stress test — same job delivered 3×
      concurrently must still produce exactly one set of attempts
- [x] Orchestrator: compensation-order test with 4+ completed steps,
      proving strict reverse topological undo order
- [x] Orchestrator: backoff-cap test — delays must never exceed the
      configured cap even at high attempt counts
- [x] Handlers: HTTP-mock handler timeout test (slow upstream counts as a
      failed attempt and follows the retry policy)
- [x] Recovery: recovered `compensating` runs must resume compensation,
      not restart execution from step 1 (regression test + fix if needed)
- [x] Docs: keep `docs/ORCHESTRATION.md` in sync with every behaviour
      change above (state machine, recovery, trace events)
- [x] Worker: cap total run duration — a run whose steps keep retrying
      across many nodes can run indefinitely; add a per-run deadline
      that fails the run (with compensation) once exceeded
- [x] Orchestrator: condition-branch resume test — a run recovered
      after a condition step must restore the branch result from the
      persisted attempt, not re-evaluate the condition
- [x] Worker: graceful-shutdown test — SIGTERM during an in-flight run
      leaves the run resumable (not terminal, not duplicated)

## Out of scope for us (other members — do not pick up)

- Member 1 (Nilakshi): SvelteKit UI, canvas, run views, accessibility
- Member 2: Express API routes, contracts, idempotency-key endpoint work
- Member 4: MongoDB models/indexes, tenancy, isolation, seeded demo data
- Member 5: CI, Docker Compose, integration/release, docs portal
