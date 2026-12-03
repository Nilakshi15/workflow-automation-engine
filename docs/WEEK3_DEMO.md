# Week 3 Demo — Execute and Recover

The Week 3 review asks for three live scenarios: **one success, one
retry, one compensated failure**. Each scenario below is also an
executable test (`apps/worker/src/demo.test.ts`, real handlers), so
the demo is rehearsed by CI on every run:

```bash
npm run demo   # builds, then runs the demo + recovery + orchestrator suites
```

## Scenario 1 — Success

Workflow: `trigger → wait (5ms) → http_request (mock 200)`.
Expected: run `succeeded`; every step `succeeded` with one attempt each;
trace shows `run.execution_started` → `run.succeeded`.

## Scenario 2 — Retry then success

Workflow: `trigger → custom_task` that fails on attempt 1
("transient downstream error") and succeeds on attempt 2.
Expected: attempts for the step are `[failed, succeeded]`; run
`succeeded`. Retry waits follow capped exponential backoff
(1s, 2s, then capped — see the backoff-cap test).

## Scenario 3 — Compensated failure

Workflow: `trigger → http_request (charge, mock 200) → custom_task
(shouldFail)`. The failing step retries to its limit (2 attempts),
then the completed HTTP step is compensated (its mock side effect is
cancelled) in reverse order.
Expected: run `compensated`; one succeeded `compensate` attempt for
the HTTP step; trace shows `run.compensated`.

## Also worth showing (already test-proven)

- **Cancel mid-run** — cancellation at a step boundary ends the run
  `cancelled`; a cancel during the *final* step is honoured too.
- **Worker killed mid-run** — restart (or the 60s periodic sweep)
  resumes exactly where it stopped; no step re-executes, interrupted
  attempts are closed honestly in the timeline.
- **Duplicate job delivery** — the same job 3× concurrently executes
  each step exactly once.

All scenarios run against the demo tenant headers
(`demo-tenant` / `demo-user`) when driven through the UI or API.
