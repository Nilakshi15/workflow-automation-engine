# Integration & DevOps Module (`packages/shared`, `packages/config`, Infra & Tests)

**Assigned Owner:** Priya (Member 5), with collaborative integration across the team
**Stack:** npm workspaces, TypeScript, Zod, Docker Compose, GitHub Actions, `tsx`, `node --test`

## Shared Packages

- `packages/shared` (`@workflow/shared`):
  - `STEP_KINDS`, `WORKFLOW_STATUSES`, `RUN_STATUSES`, `STEP_STATUSES`, `ATTEMPT_STATUSES`
  - `workflowDraftSchema` (zero-node drafts allowed per D3) and `workflowDefinitionSchema` (1–500 nodes, up to 2000 edges, optional `label`, `position`, `branch`)
  - `validateWorkflowGraph()` (duplicate node/edge IDs, missing node references, cycle detection)
  - `topologicalOrder()` (Kahn's algorithm used by both `apps/worker` and `apps/api`)
- `packages/config` (`@workflow/config`):
  - `tsconfig.base.json` shared compiler settings
  - `loadApiConfig()` and `loadWorkerConfig()` loading root `.env` and validating `MONGODB_URI`, `REDIS_URL`, `PORT`, `WORKER_CONCURRENCY`, `RECOVERY_SWEEP_INTERVAL_MS`, `RUN_DEADLINE_MS`, `RECOVERY_SWEEP_CONCURRENCY`, `WORKFLOW_QUEUE_NAME`.

## Infrastructure, CI & Quality Gates

- `docker-compose.yml`: MongoDB 8 (`rs0` single-node replica set with `mongo-init` initialization) and Redis 7 (`appendonly yes`).
- `.github/workflows/ci.yml`: Runs `npm ci`, `npm run build`, `npm test`, and `npm run check` on pushes and PRs to `main` and `dev`.
- `.github/pull_request_template.md`: Definition-of-done checklist (build, test, svelte-check, tenant scoping, `UPDATES.md`).
- `tests/e2e-integration.test.ts`: End-to-end HTTP + orchestrator test suite (3 scenarios: draft/validate/publish/run/audit, transient retry recovery, deliberate failure reverse-order compensation).
- `docs-site/`, `scripts/build-docs-index.mjs`, `scripts/evaluate-search.mjs`, `tools/indocs-mcp/server.mjs`, `.github/workflows/pages.yml`: Static documentation portal with BM25 search, secret scanner, and MCP retrieval server.
