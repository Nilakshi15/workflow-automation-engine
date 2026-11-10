# Team Plan: Workflow Automation Engine (Four-Week MVP)

## 1. Project overview and objectives

**Goal:** deliver a working multi-tenant workflow demo in 20 working days. In the demo, a user builds a
DAG on a canvas, publishes it, starts a run, watches steps execute, and sees a retry and a
compensation after a forced failure.

**Objectives**

1. Visual workflow builder with node/edge validation and cycle detection.
2. Draft saving and immutable published versions.
3. Background execution through a Redis/BullMQ queue with registered step handlers.
4. Persisted run and step-attempt state, with a live execution timeline.
5. Bounded retries with exponential backoff, and reverse-order compensation on failure.
6. Organization (tenant) data isolation, structured logs, and useful error messages.

## 2. Problem statement and proposed solution

**Problem.** Multi-step business processes (reserve stock, charge a payment, create a shipment) fail
partway. Ad-hoc code hides the step order, loses progress on restart, retries unsafely, and leaves
half-completed side effects behind. Shared platforms must also keep each customer's data separate.

**Solution.** Model the process as a validated DAG. Publish it as an immutable version. Execute it with
a queue-driven worker that persists every state transition and attempt in MongoDB, retries within
bounds, and compensates completed steps in reverse order when a run cannot finish. Scope every query by
organization.

## 3. Technologies and architecture

| Layer | Choice |
|---|---|
| Frontend | SvelteKit, Svelte 5, TypeScript, Tailwind CSS, Svelte Flow (`@xyflow/svelte`) |
| API | Node.js, Express, TypeScript, Zod, REST |
| Worker | Node.js, TypeScript, BullMQ, ioredis |
| Data / queue | MongoDB (source of truth, replica set), Redis |
| Tooling | npm workspaces monorepo, Docker Compose, Git/GitHub, `node --test` |

```text
Browser -> apps/web (SvelteKit) -> /api/* -> apps/api (Express) -> MongoDB
                                                    |                 ^
                                                    v                 |
                                               Redis / BullMQ -> apps/worker
packages/shared (graph contract)   packages/config (tsconfig base, env loading)
```

**Architecture rules**

- MongoDB is the source of truth; Redis only delivers work.
- At-least-once delivery, so step attempts are idempotent (key: `runId + stepId + attempt`).
- Only registered handlers execute. Workflows reference step kinds and never carry code.
- Published versions are immutable. Every workflow/run query includes the tenant.
- **Security decision:** do not run arbitrary workflow code in Node Worker Threads. Threads share a
  process security boundary and are not a safe sandbox for hostile scripts. Arbitrary code would need a
  separately designed, hardened isolation service, which is out of MVP scope.

## 4. Main features and expected functionality

- **Builder:** palette, drag, connect, delete, per-node configuration, client and server validation.
- **Lifecycle:** create workflow, save draft, validate, publish immutable version.
- **Execution:** start run (with idempotency key), queue dispatch, node-by-node execution, cancel.
- **Recovery:** retry limits with exponential backoff, compensation, worker-restart recovery,
  duplicate-job safety.
- **Observability:** run list with filters, step timeline with timestamps, audit events, structured
  logs.
- **Tenancy:** one organization model, simple membership role, tenant-scoped data and auth middleware.

### Starting point (already in the repository)

| Area | What exists at kickoff |
|---|---|
| Web | SvelteKit studio: topbar, step palette with search, Svelte Flow canvas, sample order workflow, add/connect/delete nodes, validate button and toast, `/api/*` forwarding route |
| API | Express app, health endpoints, `POST /api/workflows/validate`, env validation, endpoint tests |
| Worker | BullMQ consumer, `StepHandler` interface, registry that rejects unregistered kinds, tests |
| Shared | Graph Zod schemas, `validateWorkflowGraph`, step kinds, response types, tests |
| Infra | Docker Compose: MongoDB replica set and Redis |

Not yet built: persistence, tenants, auth, draft/publish, run execution, timeline, retries,
compensation, CI. That is the four-week work.

## 5. Five owners: responsibilities, tasks, deliverables

One owner per area; pair for reviews. Replace Member 1-5 with team names at kickoff. Everyone verifies
their own feature and makes a small, meaningful commit each working day. Member 5 coordinates
integration but is **not** the only tester and does not fix everyone else's modules.

| Owner | Focus | Week 1 | Week 2 | Week 3 | Week 4 |
|---|---|---|---|---|---|
| **Member 1 - Web UI** | SvelteKit canvas and run views | Own app shell/canvas; agree UI states | Node config panel, edit/connect/delete, client validation, drafts UI | Run controls, live status, execution timeline | Run history filters, polish, accessibility, demo flow |
| **Member 2 - API** | Express API and workflow lifecycle | API structure, request/response contracts | Workflow CRUD, draft save, publish immutable version | Start/cancel run endpoints, idempotency key | API integration, error messages, API notes |
| **Member 3 - Orchestration** | Queue, worker, saga state machine | Define states and handler contract | Queue dispatch, step execution, handlers (delay, HTTP mock) | Retry/backoff, compensation, deliberate-failure handler | Restart recovery, duplicate jobs, trace events |
| **Member 4 - Data & tenancy** | MongoDB models, membership, isolation | Tenant/data model and indexes | Tenant-scoped queries, auth middleware | Run/attempt persistence, audit events | Isolation review, seeded demo data |
| **Member 5 - Integration & delivery** | Contracts, local stack, review, release | Repo, branches, compose, shared types, board | Connect web/API/DB/queue | Failure-injection scenarios, integration fixes | CI, deployment notes, architecture diagram, demo, report |

### Member 1: Frontend (SvelteKit)

- Tasks: maintain app shell and navigation; node configuration panel (per step kind); draft save and
  publish UI; validation feedback with per-node highlighting; run controls; live status via polling;
  execution timeline (pending / running / succeeded / failed / compensated); loading, error, and
  responsive states; accessibility.
- Deliverable: users can create, edit, save, publish, run, and monitor a workflow from the browser.
- Own the tests for: store/state logic, component behavior, and the demo flow in the browser.

### Member 2: Backend API

- Tasks: API module structure; routes `workflows`, `versions`, `runs`; request validation with the
  shared Zod schemas; consistent error format; start/cancel run; idempotency-key handling; API notes.
- Deliverable: documented REST API that manages workflow lifecycle and run control.
- Own the tests for: every route (success, validation error, tenant mismatch).

### Member 3: Orchestration and execution engine

- Tasks: run/step state machine; `StepHandler` registry (delay, HTTP mock, deliberate failure);
  node-by-node DAG traversal in topological order; retry policy (max attempts, exponential backoff with
  cap); reverse-order compensation; idempotent attempts; recovery of unfinished runs after restart;
  timeline events.
- Deliverable: workflows execute reliably in the background, including retry and compensation.
- Own the tests for: state transitions, backoff timing, compensation order, duplicate delivery, restart.

### Member 4: Database and multi-tenancy

- Tasks: schemas for organization, membership, workflow, workflow version, run, step attempt, audit
  event; indexes (tenant-first compound indexes, unique version numbers, idempotency keys); tenant
  context middleware; tenant-scoped repository layer; seeded demo data.
- Deliverable: durable persistence with organization-level isolation.
- Own the tests for: cross-tenant read/write rejected, uniqueness constraints, immutable versions.

### Member 5: Integration, DevOps, testing, documentation

- Tasks: monorepo, scripts, Docker Compose, `.env.example`; shared contract ownership (change
  process below); GitHub repository, branch protection, PR template; CI (install, build, test,
  type-check); end-to-end and failure-injection scenarios; architecture diagram, setup guide, demo
  script, final report.
- Deliverable: a clean clone runs end to end and the demo is repeatable.
- Own the tests for: end-to-end happy path, failure scenarios, clean-clone setup.

## 6. How the modules integrate

| Seam | Contract | Owners |
|---|---|---|
| Web <-> API | REST paths and JSON shapes in `packages/shared`; web calls `/api/*` (forwarded by SvelteKit) | 1, 2 |
| API <-> Data | Repository functions that require a tenant argument; no raw collection access in routes | 2, 4 |
| API <-> Queue | A run is created in MongoDB, then one job `{ runId, tenantId }` is enqueued | 2, 3 |
| Worker <-> Data | Worker loads the run and the published version, writes attempts and state transitions | 3, 4 |
| Worker <-> Handlers | `StepHandler.execute / compensate` interface (`apps/worker/src/handlers.ts`) | 3 |
| Web <-> Timeline | Run and attempt documents returned by the API | 1, 2, 3 |

**Contract change process:** changes to `packages/shared` need a PR reviewed by the owners of both
sides of the seam. Rebuild the package after changes (`npm run build -w @workflow/shared`).

**Proposed Week 1 API paths (agree before parallel work):**

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/workflows/validate` | Validate a graph (exists) |
| POST / GET | `/api/workflows` | Create / list workflows |
| GET / PUT | `/api/workflows/:id` | Read / save draft |
| POST | `/api/workflows/:id/publish` | Create immutable version |
| POST | `/api/workflows/:id/runs` | Start a run (header `Idempotency-Key`) |
| GET | `/api/runs`, `/api/runs/:id` | List runs / run with attempts and events |
| POST | `/api/runs/:id/cancel` | Cancel a run |

**Status names:** run `pending | running | succeeded | failed | compensating | compensated | cancelled`;
step `pending | running | succeeded | failed | compensated | skipped`.

## 7. Four-week roadmap

### Week 1 - Contracts and skeleton

- Agree on graph JSON shape, status names, API paths, and branch/PR rules.
- Create the GitHub repository; set up `main` / `dev` and branch protection.
- Run web, API, worker, MongoDB replica set, and Redis locally on every machine.
- Create tenant, membership, workflow, and workflow-version schemas.
- Keep `/api/workflows/validate` as the graph validation contract.
- **Review:** all five can start the app; sample graph validates; one tenant-aware request path is
  agreed.

### Week 2 - Build and publish

- Complete node/edge editing, configuration, and cycle validation in the canvas.
- Save drafts and publish immutable versions.
- Add tenant context; ensure every workflow query is tenant-scoped.
- **Review:** a user can publish a valid workflow; invalid graphs and cross-tenant reads are rejected.

### Week 3 - Execute and recover

- Run creation, queue dispatch, worker execution, step-state persistence, run timeline.
- A small fixed set of safe handlers: delay, HTTP mock, deliberate failure.
- Retry limits with exponential backoff and one reverse-order compensation example.
- **Review:** demo one success, one retry, and one compensated failure.

### Week 4 - Stabilize and present

- Run filters, cancellation if time permits, structured logs, useful error messages.
- Verify tenant boundaries, worker restart behavior, duplicate job handling, and failure paths.
- Local deployment instructions, architecture diagram, demo script, final report.
- **Review:** clean-clone setup works and the demo can be repeated reliably.

## 8. MVP scope and priorities

### In the four-week target

- One organization model with tenant-scoped data and a simple membership role.
- Visual DAG editor with node validation and cycle detection.
- Immutable published workflow versions.
- MongoDB as the source of truth; Redis/BullMQ for background delivery.
- At-least-once delivery handled with idempotent step attempts.
- Fixed, registered step handlers; bounded retries and exponential backoff.
- One illustrative compensation workflow, execution timeline, and structured logs.

### Stretch goals only

- Arbitrary user-authored scripts, multi-language workers, production sandboxing.
- MongoDB Change Streams as an external trigger system.
- Dynamic per-tenant database pools, API key lifecycle, advanced quotas.
- 1,000+ concurrent pipeline benchmarks, Kubernetes/ECS autoscaling, production HA.
- Enterprise SSO/SCIM, compliance certification, broad integration catalog.

### Risks and guardrails

1. If MongoDB replica-set setup delays Week 1, begin UI and API work with local mock data and resolve
   the database setup by the first checkpoint.
2. If the full visual editor slips, use a small node palette and edges before conditional branches or
   layout polish.
3. If real compensation integrations slip, demonstrate compensation with a deterministic mock handler
   and label the external side effect as simulated.
4. Cut stretch work before cutting tenant isolation, durable run state, or the failure/retry demo.

## 9. GitHub collaboration workflow

Branches: `main` (stable, demo-ready), `dev` (integration), and one short-lived branch per feature:
`feat/<area>-<short-name>`. Merge feature branches into `dev` by pull request; merge `dev` into `main`
only after integrated testing. Nobody pushes unfinished work to `main`.

### One-time setup (Member 5)

```bash
# 1. Create an empty repository on GitHub (no README), then from the project folder:
cd workflow-automation-engine
git init -b main
git add .
git commit -m "chore: initial project scaffold"
git remote add origin https://github.com/<org>/workflow-automation-engine.git
git push -u origin main

# 2. Create the integration branch
git checkout -b dev
git push -u origin dev
```

On GitHub: **Settings > Collaborators** (add all five), then **Settings > Branches** add protection
rules for `main` and `dev`: require a pull request, require one approval, require status checks once CI
exists, and block force pushes. Set `dev` as the default branch so new PRs target it.

### Every member: first-time setup

```bash
git clone https://github.com/<org>/workflow-automation-engine.git
cd workflow-automation-engine
git checkout dev
cp .env.example .env            # never commit .env
npm install
docker compose up -d
```

### Daily workflow

```bash
git checkout dev && git pull origin dev           # start from the latest integration branch
git checkout -b feat/api-publish-versions         # one branch per feature

# ... work, then commit small and often
git add apps/api/src/workflows
git commit -m "feat(api): publish workflow versions"

git fetch origin && git rebase origin/dev         # (or: git merge origin/dev) before pushing
git push -u origin feat/api-publish-versions
```

Open the pull request into `dev`:

```bash
gh pr create --base dev --title "feat(api): publish workflow versions" \
  --body "What changed, how it was verified, screenshots for UI work"
# or use the "Compare & pull request" button on GitHub
```

Request one teammate review, resolve comments, then squash-merge. Delete the branch afterwards:

```bash
git checkout dev && git pull origin dev
git branch -d feat/api-publish-versions
```

### Releasing to `main` (Member 5, at each weekly checkpoint)

```bash
git checkout dev && git pull origin dev
npm install && npm run build && npm test          # integration check
gh pr create --base main --head dev --title "release: week N checkpoint"
```

After the PR merges, tag it: `git checkout main && git pull && git tag week-N && git push --tags`.

### Rules

- Commit messages: `feat(api): ...`, `fix(web): ...`, `docs: ...`, `refactor`, `chore`, `test`.
- Make a small, meaningful commit every working day.
- Pull the latest `dev` before starting work.
- Never commit secrets, `.env` files, or generated build output.
- Raise blockers in the team channel the same day; pair to clear cross-area blockers.
- **Definition of done:** code reviewed, locally verified, tenant context checked where relevant, tests
  added or updated, and the README or API notes updated when behavior changes.

## 10. Testing and final integration plan

| Level | What | Owner |
|---|---|---|
| Unit | Graph validation, state machine, backoff math, handlers, repositories | Each member, for their module |
| API | Every route: success, validation error, wrong tenant | Members 2, 4 |
| Integration | API + MongoDB + Redis + worker running together | Members 3, 4, with 5 |
| End to end | Browser: build, publish, run, watch timeline | Members 1, 5 |
| Failure injection | Forced step failure, retries exhausted, compensation order | Member 3, with 5 |
| Reliability | Duplicate job delivery, worker killed mid-run and restarted | Members 3, 5 |
| Tenant isolation | Tenant A cannot read or alter tenant B's workflows, versions, runs | Member 4, reviewed by 2 |

**Acceptance criteria for the final demo**

- A tenant cannot read or alter another tenant's workflows or runs.
- A published version remains unchanged when a new draft is edited.
- Repeated run requests with the same idempotency key do not duplicate a run.
- A worker restart does not silently mark unfinished work complete.
- A failed step retries according to policy; exhausted retries trigger compensation.
- Each step transition and attempt appears in the run history with a timestamp.

**Integration cadence:** integrate continuously. Merge to `dev` daily, run the stack from `dev` at the
end of every week, and hold a 30-minute checkpoint review against that week's **Review** line above.
In Week 4, freeze features in the first half, then fix bugs, rehearse the demo twice from a clean
clone, and finish the architecture diagram, demo script, and final report.
