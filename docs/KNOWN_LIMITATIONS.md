# Known Limitations

This document records verified MVP boundaries and operational constraints of the **Workflow Automation Engine** as of Week 4 consolidation.

1. **Simulated External Step Handlers:**
   - `http_request` and `custom_task` handlers in `apps/worker/src/handlers.ts` are deterministic simulations (`mockStatus`, `mockDelayMs`, `shouldFail`, `compensateShouldFail`) designed for repeatable retry and compensation demonstrations. They do not perform outbound network HTTP requests or mutate real external payment/inventory systems.
2. **Development Membership Auth (No Production JWT/SSO Yet):**
   - `AUTH_MODE=dev` verifies `X-Tenant-Id` and `X-User-Id` against the `memberships` collection, and `AUTH_MODE=header` trusts `X-Tenant-Id`. Production JWT verification, OAuth/SSO, password/session management, and API key rotation are out of MVP scope (`JWT_SECRET` was removed from active config until JWT auth is implemented).
3. **Automated CI Uses In-Memory Store (Live MongoDB/Redis Verified Manually & in Live Cloud Demo):**
   - All 186 automated tests in `npm test` run against `InMemoryWorkflowRepository` and in-process queue callbacks so GitHub Actions CI passes without Docker service containers. Live MongoDB 8 (`rs0`), Redis 7, BullMQ, Express API, Worker, and built SvelteKit server integration was verified locally using Docker Compose **and** in the live cloud demo against MongoDB Atlas M0 and Upstash Redis TLS, while CI itself remains offline/in-memory.
4. **No Delete Endpoints in MVP:**
   - Workflows, published versions, runs, and audit events cannot be deleted through the REST API (`workflow_versions` and `audit_events` are intentionally immutable/append-only).
5. **Offset-Based Cursor Pagination:**
   - `GET /api/runs` and `GET /api/runs/:id/events` implement `cursor` as a numeric offset string over sorted tenant results; high-churn concurrent inserts can shift offsets between pages.
6. **Client-Side Search & Date Filtering on `/runs`:**
   - Status (`status`) and workflow (`workflowId`) filters query `GET /api/runs` on the backend, while free-text search (run ID / workflow name) and date-range presets filter the loaded pages client-side (the UI surfaces an explanatory note and a **Load More Runs** button when `nextCursor` is present).
7. **Concurrent Draft Edits:**
   - `PUT /api/workflows/:id` uses last-write-wins replacement of the draft without optimistic locking (`ETag` / version conflict detection).
8. **Docker Application Images Not Built in Audit Run:**
   - `docker/api.Dockerfile`, `docker/worker.Dockerfile`, and `docker/web.Dockerfile` match the verified `npm run build` and `node ...` entrypoints, and `docker-compose.yml` was verified live with MongoDB 8 and Redis 7, while `docker build` image compilation of the three app Dockerfiles has not been executed yet.
9. **Local `.env` Drift Risk:**
   - Earlier checkouts may have a Week 1 `.env` missing newer optional variables (`AUTH_MODE`, `SEED_DEMO_DATA`, `RECOVERY_SWEEP_INTERVAL_MS`, `RUN_DEADLINE_MS`, `RECOVERY_SWEEP_CONCURRENCY`, `ORIGIN`). `packages/config` supplies safe defaults for missing keys, but syncing `.env` with `.env.example` is recommended.
10. **Free-Tier Cloud Hosting Constraints (`v1.0.0` Live Demo):**
    - On Render's Free Web Service tier, `apps/api` and `apps/worker` run together in one instance (512 MB RAM / 0.1 CPU) and sleep after 15 minutes of inactivity (~30–60s cold start on the next request). Upstash Redis Free enforces a 500,000 commands/month quota, suitable for demo workloads with idle sleep enabled.
