# Deployment and Operations Notes

## Current delivery target

The supported Week 4 deployment target is a local Docker-backed development/demo environment. Docker
Compose starts MongoDB 8 (replica set `rs0`) and Redis 7; the API, worker, and SvelteKit web app run as
Node processes. This repository does not currently define a production cloud deployment, TLS ingress,
managed database, or production authentication provider. Treat the demo authentication mode and sample
credentials as development-only.

## Prerequisites

- Node.js 20+ and npm 10+
- Docker Desktop with the Linux engine running
- Git and a checkout of the repository

## First start

From the repository root:

```bash
cp .env.example .env              # PowerShell: Copy-Item .env.example .env
npm ci
docker compose up -d
docker compose ps                  # wait for mongodb to be healthy
```

Run each service in a separate terminal, also from the repository root:

```bash
npm run dev:api                    # http://localhost:4000
npm run dev:worker
npm run dev:web                    # http://localhost:5173
```

Open `http://localhost:5173` in a browser. The seeded local tenant is `demo-tenant`.

## Readiness and troubleshooting

- `docker compose ps` should show MongoDB healthy and Redis running.
- The API startup log should say it connected to MongoDB and is listening on port 4000.
- The worker should log `worker.ready` with the configured queue name.
- Vite prints the web URL after it is ready. Open that URL manually if the browser does not open automatically.
- If Docker reports that it cannot connect to `dockerDesktopLinuxEngine`, start Docker Desktop and wait until its engine is running, then retry `docker compose up -d`.
- If the API cannot connect to MongoDB, check Compose health and the `MONGODB_URI` in the root `.env`.
- If runs remain pending, confirm Redis is running, the worker is ready, and API/worker share `WORKFLOW_QUEUE_NAME` and `REDIS_URL`.

## Stop and preserve data

Stop the app terminals with Ctrl+C. To stop infrastructure while keeping named database volumes:

```bash
docker compose down
```

The `mongo-data` and `redis-data` named volumes persist. `docker compose down -v` removes those local
volumes and their data; use it only when you intentionally want a clean local demo database.

## CI and release checks

GitHub Actions runs `npm ci`, `npm run build`, `npm test`, and `npm run check` for pushes to configured
branches and pull requests targeting `main` or `dev`. Run the same commands before opening the final PR.
Repository branch protection and production hosting remain repository-owner tasks.
