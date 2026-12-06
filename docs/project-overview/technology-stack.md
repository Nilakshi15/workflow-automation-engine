# Technology Stack

The project preserves a focused, workspace-based TypeScript stack across all five modules.

| Layer | Technologies | Version / Notes | Purpose |
|---|---|---|---|
| **Frontend** | SvelteKit, Svelte, TypeScript, Tailwind CSS, Svelte Flow (`@xyflow/svelte`) | SvelteKit 2, Svelte 5 (`$state`/`$derived`), Tailwind CSS 4, `@xyflow/svelte` ^1.0.0, `@sveltejs/adapter-node` | Multi-page studio, DAG canvas, node inspector, run monitoring, live polling |
| **Backend API** | Node.js, Express, TypeScript, Zod | Node >=20 (tested on Node 22), Express 5.1, Zod 4.1.12 | REST endpoints, request/graph validation, tenant auth middleware, error normalization |
| **Orchestration** | BullMQ, ioredis, Node.js | BullMQ 5, ioredis 5 | Queue producer (API) and worker consumer, DAG execution, backoff, compensation, recovery |
| **Persistence** | MongoDB, In-Memory Store | MongoDB 8 (single-node replica set `rs0`), `mongodb` driver ^6.0.0 | Source-of-truth collections, tenant-first and unique indexes, dev/test memory fallback |
| **Shared Contracts** | TypeScript, Zod | `@workflow/shared`, `@workflow/config` | Single source of truth for graph schemas, status enums, topological sort, env loading |
| **Infrastructure** | npm workspaces, Docker Compose, GitHub Actions, `tsx`, `node --test` | npm workspaces (`packages/*`, `apps/*`), `tsx` ^4.20.0 | Monorepo builds, local Mongo/Redis containers, CI verification, unit & E2E tests |
| **Docs Tooling** | Node.js static portal (`docs-site/`) | Custom BM25 search (`scripts/build-docs-index.mjs`), MCP server (`tools/indocs-mcp/server.mjs`) | Searchable documentation site and golden-question retrieval evaluation |
