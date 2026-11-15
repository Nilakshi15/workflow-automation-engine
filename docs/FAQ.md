# FAQ

Questions people actually ask about this project. The documentation
chatbot answers from these docs; each answer points at its source file.

## What is this project?

A multi-tenant workflow and saga engine. Users design workflows as
directed acyclic graphs (DAGs) on a visual canvas, publish them as
immutable versions, and run them in the background with retries,
exponential backoff, and reverse-order compensation when a step fails.
→ README.md

## How do I run the project locally?

Install with `npm install`, start MongoDB and Redis with
`docker compose up -d`, then run `npm run dev:api`, `npm run dev:worker`,
and `npm run dev:web` in separate terminals. The web app is on
http://localhost:5173 and the API on http://localhost:4000. → docs/SETUP.md

## How does a workflow execute, step by step?

The API creates a run record in MongoDB, then enqueues one
`{ runId, tenantId }` job. The worker loads the run and its immutable
published version, walks the DAG in topological order, and executes each
step through a registered handler. Every attempt is persisted; failures
retry up to 3 attempts with exponential backoff; condition branches mark
unchosen paths skipped; if a step fails terminally, already-succeeded
steps are compensated in reverse order. → docs/modules/worker.md

## What happens when a step fails?

The step is retried (attempts 1–3, waiting 1s then 2s, capped at 30s).
Every attempt is recorded with its error. If all attempts fail, the run
moves to `compensating`: succeeded steps are undone in reverse execution
order. If all compensations succeed the run ends `compensated`; if a
compensation fails, or there was nothing to compensate, it ends `failed`.
→ docs/modules/worker.md

## How do retries and backoff work?

`apps/worker/src/backoff.ts` is the single source of truth: delay after
attempt N is `min(30s, 1s × 2^(N−1))`, with 3 total attempts by default.
BullMQ job options must be set from the same policy so the queue schedule
matches. → docs/modules/worker.md

## What if the worker crashes or a job is delivered twice?

Execution is idempotent. Step states and attempts are persisted in
MongoDB, so a resumed job skips steps already `succeeded` or `skipped`
and never re-executes them. Each attempt is uniquely keyed by
`runId + stepId + kind + attempt`. → docs/modules/data.md

## How is tenant isolation enforced?

Every repository method takes `tenantId` first, every Mongo query is
tenant-scoped, and another tenant's resources return 404 so their
existence is not leaked. In dev auth mode the API also verifies the
`X-User-Id` is a member of the `X-Tenant-Id` tenant (403 otherwise).
→ docs/modules/data.md, docs/modules/api.md

## Which step kinds are supported?

`trigger`, `http_request`, `condition`, `wait`, and `custom_task`.
Node `type` is validated against this list in `packages/shared`; the
worker only runs registered handlers and never executes user code.
→ docs/modules/shared.md

## How do I start a run through the API?

Publish the workflow first, then
`POST /api/workflows/:id/runs` with an `Idempotency-Key` header.
You get 202 with the pending run; repeating the same key returns 200
with the original run and no duplicate. Poll `GET /api/runs/:id` for
the timeline. → docs/modules/api.md

## Where is the API contract?

API Contract v1.1 governs routes, request/response shapes, the single
error body, and status enums. `packages/shared` is the source of truth
for schemas and statuses. → docs/TECHNICAL.md, docs/modules/shared.md

## Who owns what?

Nilakshi — frontend; Moulya — backend API; Ruthvik (geethudinoyt) —
orchestration/worker (Member 3) and data & tenancy (Member 4); plus
integration/DevOps and shared-types reviewers. → docs/ARCHITECTURE.md

## How does documentation search and the AI assistant work?

The docs site (indocs) indexes every document with a field-weighted
BM25 algorithm (headings weigh most), phrase matching, and typo
tolerance; the assistant answers from those chunks with citations, or
refuses when nothing relevant exists. Docs refresh automatically from
GitHub every 90 seconds. Each document also carries a trust score and
the commit it came from. → docs/SEARCH_AND_AI.md

## Can AI coding agents query these docs?

Yes — `tools/indocs-mcp/server.mjs` is an MCP server exposing
`search_docs`, `ask_docs`, `get_document`, `list_repos`, and
`get_trust_score` over the same index. Add it with
`claude mcp add indocs -- node tools/indocs-mcp/server.mjs`.
→ docs/SEARCH_AND_AI.md

## How do I add documentation?

Edit the relevant file under `docs/` (module docs in `docs/modules/`),
keep main files as short indexes, regenerate the docs-portal index with
`node scripts/build-docs-index.mjs`, and note the change in `UPDATES.md`.
→ docs/SETUP.md
