# Setup

Everything needed to run the project from a clean clone.

## Prerequisites

- Node.js 20 or newer (developed and tested on Node 22)
- npm 10 or newer
- Docker with Docker Compose (for MongoDB 8 replica set and Redis 7)
- Git

## Install

```bash
git clone https://github.com/Nilakshi15/workflow-automation-engine.git
cd workflow-automation-engine
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
npm install                   # installs all workspaces and builds shared packages
npm run infra:up              # starts MongoDB (replica set rs0) and Redis
```

The MongoDB replica-set initializer can take a few seconds on first start. `docker compose ps` should show both `mongodb` and `redis` as `healthy`.

## Seed Demo Data

When `AUTH_MODE=dev` and `SEED_DEMO_DATA=true` (the defaults), starting `apps/api` automatically seeds `demo-tenant`, `demo-user`, 4 sample workflows, and 3 historical runs idempotently. You can also run the standalone seeder anytime:

```bash
npm run seed
```

## Environment Variables

All services read the repository-root `.env`. Never commit `.env`. See [`docs/ENVIRONMENT_VARIABLES.md`](ENVIRONMENT_VARIABLES.md) for the full variable reference.

## Run

Each in its own terminal, from the repository root:

```bash
npm run dev:api       # Express API on http://localhost:4000
npm run dev:worker    # BullMQ worker (needs Redis + MongoDB)
npm run dev:web       # SvelteKit dev server on http://localhost:5173
```

Docker helpers: `npm run infra:up`, `npm run infra:down`, `docker compose logs -f mongodb redis`.

## Verify

```bash
npm run build         # compiles every workspace
npm test              # all workspace suites + tests/e2e-integration.test.ts
npm run check         # svelte-check (type-checks the web app)
npm run demo          # builds and runs demo, recovery, and orchestrator suites
```

See [`docs/TESTING.md`](TESTING.md) and [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) for testing and production deployment details.

## Documentation Website

The docs portal in `docs-site/` is published with GitHub Pages (see `.github/workflows/pages.yml`). Locally, regenerate the search/chat index after editing docs and preview the folder:

```bash
node scripts/build-docs-index.mjs
npx serve docs-site   # or any static file server
```
