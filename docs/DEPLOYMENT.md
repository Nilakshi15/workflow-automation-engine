# Deployment and Operations Guide

This guide covers the **live free-tier cloud deployment (`v1.0.0`)**, the **local Docker-backed demo/development environment**, and **provider-neutral container builds** (`docker/*.Dockerfile`).

> **Deployment Status (`v1.0.0`):** Deployed and verified end-to-end by **Nilakshi Patil** on free-tier cloud services (Vercel + Render + MongoDB Atlas M0 + Upstash Redis TLS) with no secrets committed. Because the demo uses `AUTH_MODE=dev` and `SEED_DEMO_DATA=true`, treat `demo-tenant` / `demo-user` as development/demo-only.

---

## 0. Live Cloud Demo Deployment (Free Tier)

| Component | Platform & Configuration |
|---|---|
| **Frontend (`apps/web`)** | **Vercel** (Hobby Free Tier) — [https://workflow-automation-engine-snowy.vercel.app](https://workflow-automation-engine-snowy.vercel.app) • Root Directory: `apps/web` • Node: `22.x` • Adapter: `@sveltejs/adapter-vercel` |
| **Install Command (Vercel)** | `cd ../.. && npm ci --ignore-scripts` *(avoids root `postinstall` skipping `@workflow/config` / `@workflow/data` deps when scoped to `apps/web`)* |
| **Build Command (Vercel)** | `cd ../.. && npm run build -w @workflow/shared -w @workflow/web` |
| **Backend API + Worker** | **Render** (Free Web Service, `main`, Virginia US East) — [https://workflow-automation-engine-tpw5.onrender.com](https://workflow-automation-engine-tpw5.onrender.com) • Health Check: `/health/live` |
| **Build Command (Render)** | `npm ci --include=dev --ignore-scripts && npm run build -w @workflow/config -w @workflow/shared -w @workflow/data -w @workflow/api -w @workflow/worker` *(`--include=dev` ensures `@types/node` and `typescript` are installed when `NODE_ENV=production`)* |
| **Start Command (Render)** | `bash -c "node apps/api/dist/server.js & node apps/worker/dist/main.js & wait -n"` |
| **Database** | **MongoDB Atlas** (M0 Free, AWS `US_EAST_1`), database `workflow_engine`, user `workflow_app` (`readWrite` on `workflow_engine`) |
| **Queue** | **Upstash Redis** (Free tier, `us-east-1`), TLS `rediss://` endpoint for BullMQ queue `workflow-runs` |

### Cloud Demo Environment Variables (Placeholders Only)

**Vercel (`apps/web`):**
- `API_URL=https://workflow-automation-engine-tpw5.onrender.com`

**Render (`apps/api` + `apps/worker`):**
- `NODE_ENV=production`
- `AUTH_MODE=dev`
- `SEED_DEMO_DATA=true`
- `WORKFLOW_QUEUE_NAME=workflow-runs`
- `WORKER_CONCURRENCY=2`
- `MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/workflow_engine?retryWrites=true&w=majority`
- `REDIS_URL=rediss://default:<password>@<endpoint>.upstash.io:6379`

*(Never commit real credentials, tokens, or `.env` files. Leave `PORT` unset on Render so the platform injects it automatically.)*

### Verified Live Demo Checks (`2026-12-28`)

- `GET /health/live` -> `200 OK` (`{"status":"ok"}`)
- `GET /health/ready` -> `200 OK` (`{"status":"ready","checks":{"store":"ok"}}`)
- Render logs confirm `Connected to MongoDB; workflow repository ready.`, `Workflow API listening on port 10000`, and `worker.ready` (`queue: "workflow-runs"`) with zero post-deploy `WRONGPASS` or `ECONNRESET` errors
- `GET /api/workflows` and `GET /api/runs?limit=10` via the public Vercel `/api/*` proxy -> `200 OK`
- End-to-end execution of `Order Fulfillment Saga` (`v1`, run `849b18a7-d3ec-4359-aa42-90ea4d50e3fa`) via Vercel proxy -> `202 Accepted` (`783 ms`), direct BullMQ worker pickup (`78 ms`), all 4 steps `succeeded` (`401 ms`)

### Cloud Troubleshooting & Free-Tier Notes

- **Vercel `Cannot find module 'dotenv'` / `'mongodb'`:** Caused by root `postinstall` running during an `apps/web`-scoped install. Fix via Install Command `cd ../.. && npm ci --ignore-scripts` and Build Command `cd ../.. && npm run build -w @workflow/shared -w @workflow/web`.
- **Render `Cannot find name 'node:test'` / `Property 'unref' does not exist on type 'number'`:** Caused by `NODE_ENV=production` omitting `devDependencies` (`@types/node`). Fix with `npm ci --include=dev --ignore-scripts`.
- **Upstash Redis `ECONNRESET` or `WRONGPASS`:** Upstash requires TLS **`rediss://`** (double `s`, not `redis://`) and the exact primary `ioredis` URL (`rediss://default:<password>@<host>:6379`).
- **Free-tier limitations:** Render Free Web Services sleep after 15 minutes of inactivity (~30–60s cold start) and share 512 MB RAM between API and Worker; Upstash Redis Free allows 500,000 commands/month.

---

## 1. Prerequisites

- **Node.js 20+** (CI and builds verified on **Node 22**) and **npm 10+**
- **Docker Desktop** with the Linux engine running (for MongoDB 8 and Redis 7)
- **Git** and a local clone of the repository

---

## 2. Local Docker-Backed Demo & Development Startup

From the repository root in Windows PowerShell (or bash):

```powershell
Copy-Item .env.example .env      # bash: cp .env.example .env
npm ci
docker compose up -d             # or: npm run infra:up
docker compose ps                # wait until mongodb and redis show (healthy)
```

Start each Node service in a **separate terminal** from the repository root:

```powershell
# Terminal 1 — Express API (auto-seeds demo-tenant when AUTH_MODE=dev & SEED_DEMO_DATA=true)
npm run dev:api                  # http://localhost:4000

# Terminal 2 — BullMQ Worker (requires MongoDB + Redis)
npm run dev:worker

# Terminal 3 — SvelteKit Web Studio
npm run dev:web                  # http://localhost:5173
```

Open `http://localhost:5173` in a browser. The default seeded tenant is `demo-tenant` (user `demo-user`).

### Stop Infrastructure While Preserving Data

Stop the three Node terminals with `Ctrl+C`. To stop MongoDB and Redis while keeping named volumes (`mongo-data`, `redis-data`):

```powershell
docker compose down
```

> **Caution:** `docker compose down -v` deletes the `mongo-data` and `redis-data` volumes and all stored workflows and runs. Use `-v` only when intentionally resetting local demo data.

### Local Readiness & Troubleshooting

- `docker compose ps` should show `mongodb` and `redis` as `healthy` (and `mongo-init` completed once to initiate replica set `rs0`).
- API startup logs `Connected to MongoDB; workflow repository ready.` and `Workflow API listening on port 4000`.
- Worker startup logs JSON `{"event":"worker.ready","queue":"workflow-runs",...}`.
- If Docker fails to connect to `dockerDesktopLinuxEngine`, start Docker Desktop, wait for the engine to finish initializing, and retry `docker compose up -d`.
- If the API falls back to `InMemoryWorkflowRepository`, verify `docker compose ps` and `MONGODB_URI` in the root `.env`.
- If runs remain `pending`, confirm Redis is healthy, `apps/worker` is running, and both API and worker use the same `REDIS_URL` and `WORKFLOW_QUEUE_NAME`.

---

## 3. Production Build & Startup (Node.js)

```powershell
npm ci
npm run build

# Optional: idempotently seed demo-tenant workflows and sample runs
npm run seed
```

Start the built artifacts (`apps/api/dist/server.js`, `apps/worker/dist/main.js`, `apps/web/build/index.js`):

```bash
NODE_ENV=production node apps/api/dist/server.js
NODE_ENV=production node apps/worker/dist/main.js
NODE_ENV=production PORT=3000 ORIGIN=https://app.example.com API_URL=http://api.internal:4000 node apps/web/build/index.js
```

> **Note on `apps/web`:** SvelteKit's `@sveltejs/adapter-node` server proxies `/api/*` requests server-side to `API_URL`, so browsers do not need direct cross-origin access to `apps/api`. Set `ORIGIN` to the public URL of the web app so SvelteKit origin/CSRF checks succeed behind a reverse proxy. If a client calls `apps/api` directly from a different origin, set `CORS_ORIGIN` on `apps/api`.

---

## 4. Container Builds (Provider-Neutral Dockerfiles)

Three multi-workspace Dockerfiles are provided under `docker/`:

- `docker/api.Dockerfile` — builds `@workflow/config`, `@workflow/shared`, `@workflow/data`, `@workflow/api` and runs `node apps/api/dist/server.js` (exposes `4000`).
- `docker/worker.Dockerfile` — builds `@workflow/config`, `@workflow/shared`, `@workflow/data`, `@workflow/worker` and runs `node apps/worker/dist/main.js`.
- `docker/web.Dockerfile` — builds `@workflow/config`, `@workflow/shared`, `@workflow/web` and runs `node apps/web/build/index.js` (exposes `3000`).

Example image builds (from repository root):

```bash
docker build -f docker/api.Dockerfile -t workflow-api:latest .
docker build -f docker/worker.Dockerfile -t workflow-worker:latest .
docker build -f docker/web.Dockerfile -t workflow-web:latest .
```

*(Note: `.dockerignore` excludes `node_modules`, `.env`, `.git`, build artifacts, and `week4-review-inputs`.)*

---

## 5. Health Checks & Graceful Shutdown

- **API Liveness:** `GET /health/live` -> `200 { "status": "ok" }`
- **API Readiness:** `GET /health/ready` -> `200 { "status": "ready", "checks": { "store": "ok" } }` when MongoDB answers `ping`, or `503` when unreachable.
- **Graceful Shutdown:** Both `apps/api` and `apps/worker` handle `SIGINT` and `SIGTERM`:
  - `apps/api` closes the HTTP server, BullMQ queue, Redis connection, and MongoDB client.
  - `apps/worker` aborts its `AbortController` (halting active runs cleanly at step boundaries so recovery resumes them), stops periodic recovery, drains BullMQ, and closes MongoDB and Redis.

---

## 6. CI & Production Readiness Checklist

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm run build`, `npm test`, and `npm run check` on Node 22. Before deploying to staging or production:

1. **Managed MongoDB & Redis:** Provision MongoDB 8 (replica set) and Redis 7 (AOF persistence) and supply `MONGODB_URI` and `REDIS_URL` via your platform secrets manager (never commit `.env`).
2. **Authentication Layer:** `AUTH_MODE=dev` is for local development/demo only; `AUTH_MODE=header` must only sit behind a trusted authenticating reverse proxy that overwrites `X-Tenant-Id` (or be replaced with JWT/OIDC verification).
3. **Disable Demo Seeding:** Set `SEED_DEMO_DATA=false` in production so `demo-tenant` sample workflows are not created automatically.
4. **TLS & Reverse Proxy:** Terminate HTTPS at your load balancer/reverse proxy and configure `ORIGIN`, `API_URL`, and `CORS_ORIGIN` (if needed).
5. **Branch Protection:** Configure GitHub branch protection and required status checks on `main` and `dev`.
