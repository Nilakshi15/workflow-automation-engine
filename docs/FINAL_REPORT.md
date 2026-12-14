# Final Project Report — Workflow Automation Engine

## Executive summary

The four-week MVP delivers a multi-tenant workflow automation demo. A user can author a DAG in the web
studio, validate and save drafts, publish immutable versions, start runs, and inspect execution history.
The API and worker use MongoDB for persisted state and Redis/BullMQ for asynchronous job delivery.
The worker supports registered handlers, bounded retries, compensation, cancellation, and recovery
behavior covered by automated tests.

## Delivered capabilities

- SvelteKit workflow dashboard, editor, per-step configuration, workflow list, and execution views.
- Express API for tenant-scoped workflow lifecycle, publishing, run creation/retrieval/cancellation,
  and event history.
- Shared schemas and validation for workflow graphs and API contracts.
- MongoDB persistence and tenant-scoped repository operations; Redis/BullMQ worker queue.
- Worker orchestration with registered handlers, idempotent step attempts, bounded retries, reverse
  compensation, cancellation, recovery sweeps, and structured events.
- Docker Compose local infrastructure, GitHub Actions CI, setup and architecture documentation, and
  executable integration/demo tests.

## Verification evidence

- The CI workflow runs install, build, tests, and Svelte checks on pull requests and configured pushes.
- The local Week 4 checkout passed `npm run check` (0 errors, 0 warnings) and `npm run build`.
- The local test output showed 59 worker tests and 3 E2E integration tests passing with no failures.
- The documentation search index regenerated for 215 documents/3,276 chunks; the golden-query evaluation
  passed its quality threshold at recall@5 = 0.85 (17/20 expected documents retrieved in the top five).
- The live local stack was started with MongoDB healthy and Redis running; API and worker startup logs
  reported ready; the web app loaded in Chrome.
- The Order Fulfillment Saga (Demo) was validated, published as v1, and executed successfully. The UI
  showed a succeeded run and recorded timeline events.
- A live failure-injection run was performed on published v3. It retried and failed the payment step,
  then the simulated inventory compensation also failed (`Custom task compensation failed
  (simulated)`). This confirms the failure/retry path and compensation-failure reporting, but it does
  not demonstrate a successful rollback. Automated tests cover successful reverse-order compensation.

## Limitations and follow-up

- This is an MVP/demo, not a production deployment. Production hosting, TLS, secret management,
  monitoring/alerting, backup/restore, and production identity integration require separate setup.
- UI failure injection is for simulation; no real inventory, payment, or shipping provider is called.
- The repository owner should confirm branch protection and release/merge policy before a production
  release.
- Repeat the live failure walkthrough with **Simulate Compensation Failure** off on **Reserve inventory**
  and confirm the run ends `compensated`; record that run in the review demo.

## Handoff

See [`DEPLOYMENT.md`](DEPLOYMENT.md) to start and stop the local stack, [`WEEK4_DEMO.md`](WEEK4_DEMO.md)
for the reviewer walkthrough, and [`ARCHITECTURE.md`](ARCHITECTURE.md) for component relationships.
