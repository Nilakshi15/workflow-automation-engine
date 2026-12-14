# Environment Variables Reference

In local development, `packages/config` (`loadApiConfig()`, `loadWorkerConfig()`) and `apps/web/svelte.config.js` read from the repository-root `.env` file. Copy `.env.example` to `.env` before starting services; never commit `.env`.

| Variable | Default | Validated By | Used By | Description |
|---|---|---|---|---|
| `NODE_ENV` | `development` | `packages/config` | All | `development`, `test`, or `production` |
| `PORT` | `4000` (API) / `3000` (Web prod) | `packages/config` | `apps/api`, `apps/web` | HTTP listen port (`1..65535`) |
| `MONGODB_URI` | `mongodb://localhost:27017/workflow_engine?replicaSet=rs0` | `packages/config` | `apps/api`, `apps/worker`, `seed-cli` | MongoDB connection URI (database defaults to `workflow_engine`) |
| `REDIS_URL` | `redis://localhost:6379` | `packages/config` | `apps/api`, `apps/worker` | Redis connection URL for BullMQ |
| `WORKFLOW_QUEUE_NAME` | `workflow-runs` | `packages/config` | `apps/api`, `apps/worker` | BullMQ queue name shared by API producer and worker consumer |
| `AUTH_MODE` | `dev` | `packages/config` | `apps/api` | `dev` = verifies `X-Tenant-Id` + `X-User-Id` membership; `header` = trusts `X-Tenant-Id` |
| `SEED_DEMO_DATA` | `true` | `packages/config` | `apps/api` | When `AUTH_MODE=dev`, `"true"` seeds `demo-tenant` + demo workflows/runs idempotently; `"false"` seeds tenant/membership only |
| `CORS_ORIGIN` | _(unset)_ | `packages/config` | `apps/api` | Optional comma-separated allowed origins (or `*`) when calling the API directly cross-origin |
| `WORKER_CONCURRENCY` | `4` | `packages/config` | `apps/worker` | Number of concurrent run jobs per worker process (`1..64`) |
| `RECOVERY_SWEEP_INTERVAL_MS` | `60000` | `packages/config` | `apps/worker` | Interval between periodic stale-run recovery sweeps (`1000..3600000`) |
| `RUN_DEADLINE_MS` | `600000` | `packages/config` | `apps/worker` | Maximum wall-clock duration per run before compensation triggers (`1000..86400000`) |
| `RECOVERY_SWEEP_CONCURRENCY` | `4` | `packages/config` | `apps/worker` | Bounded parallel workers used during a recovery sweep (`1..32`) |
| `API_URL` | `http://localhost:4000` | SvelteKit runtime | `apps/web` | Upstream Express API URL used by the `/api/*` proxy route |
| `ORIGIN` | `http://localhost:3000` | SvelteKit adapter-node | `apps/web` | Public origin URL for production SvelteKit Node server |
