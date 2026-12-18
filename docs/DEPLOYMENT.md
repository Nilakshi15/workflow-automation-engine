# Deployment and Operations Guide

This guide covers both the **supported Week 4 local Docker-backed demo/development deployment** and **provider-neutral staging/production builds** (`docker/*.Dockerfile` and Node.js production start scripts).

> **Honest Delivery Status:** The supported Week 4 target is a local Docker-backed environment (MongoDB 8 replica set `rs0` and Redis 7 in Docker Compose; API, Worker, and SvelteKit Web running as Node processes). This repository does not include Terraform/Kubernetes cloud manifests, TLS termination, managed secrets integration, or production OIDC/JWT authentication. Treat `AUTH_MODE=dev` and seeded `demo-tenant` credentials as development/demo-only.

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
