# Setup

Everything needed to run the project from a clean clone.

## Prerequisites

- Node.js 20 or newer (developed and tested on Node 22)
- npm 10 or newer
- Docker with Docker Compose (for MongoDB and Redis)
- Git

## Install

```bash
git clone https://github.com/Nilakshi15/workflow-automation-engine.git
cd workflow-automation-engine
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
npm install                   # installs all workspaces and builds shared packages
docker compose up -d          # MongoDB (replica set rs0) and Redis
```

The MongoDB replica-set initializer can take a few seconds on first
start. `docker compose ps` should show `mongodb` as healthy.

## Environment variables

All services read the repository-root `.env`. Never commit `.env`.

| Variable | Default | Used by | Purpose |
|---|---|---|---|
| `NODE_ENV` | `development` | all | `development`, `test`, or `production` |
| `PORT` | `4000` | api | API listen port |
| `MONGODB_URI` | `mongodb://localhost:27017/workflow_engine?replicaSet=rs0` | api, worker | MongoDB connection |
| `REDIS_URL` | `redis://localhost:6379` | api, worker | Redis connection |
| `WORKER_CONCURRENCY` | `4` | worker | Jobs processed in parallel |
| `WORKFLOW_QUEUE_NAME` | `workflow-runs` | worker, api | BullMQ queue name |
| `RECOVERY_SWEEP_INTERVAL_MS` | `60000` | worker | Periodic stale-run recovery sweep interval |
| `RUN_DEADLINE_MS` | `600000` | worker | Max wall-clock duration per run before compensation |
| `RECOVERY_SWEEP_CONCURRENCY` | `4` | worker | Bounded parallel recovery workers |
| `AUTH_MODE` | `dev` | api | `dev` = membership-checked `X-Tenant-Id`/`X-User-Id` headers (seeded `demo-tenant`/`demo-user`); `header` = trusted tenant header only |
| `API_URL` | `http://localhost:4000` | web | Where the web server forwards `/api/*` |

## Run

Each in its own terminal, from the repository root:

```bash
npm run dev:api       # Express API on http://localhost:4000
npm run dev:worker    # BullMQ worker (needs Redis + MongoDB)
npm run dev:web       # SvelteKit dev server on http://localhost:5173
```

Docker helpers: `npm run infra:up`, `npm run infra:down`,
`docker compose logs -f mongodb redis`.

## Verify

```bash
npm run build         # compiles every workspace
npm test              # all unit tests
npm run check         # svelte-check (type-checks the web app)
```

## Documentation website

The docs portal in `docs-site/` is published with GitHub Pages (see
`.github/workflows/pages.yml`). Repository admins enable it once under
**Settings → Pages → Source: GitHub Actions**. Locally, regenerate the
search/chat index after editing docs and preview the folder:

```bash
node scripts/build-docs-index.mjs
npx serve docs-site   # or any static file server
```
