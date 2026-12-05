# Technical Conventions

Rules every module follows, from API Contract v1.1 and `docs/TEAM_PLAN.md`.
Module-specific detail lives in [modules/](modules/).

## Run and step statuses (contract §6)

Defined **once** in `packages/shared` and imported everywhere — never
redeclared. Run: `pending, running, succeeded, failed, compensating,
compensated, cancelled`. Step: `pending, running, succeeded, failed,
compensated, skipped`. Attempt: `running, succeeded, failed`.

## API conventions and error format

- Browser calls relative `/api/...`; SvelteKit forwards to the API.
- IDs are opaque strings named `id` (Mongo `_id` never leaks).
- Timestamps are ISO 8601 UTC; field names are camelCase; codes are
  lowercase `snake_case`.
- Success bodies return the resource wrapped by name (`{ "workflow": ... }`).
- Every non-2xx response uses one body (§7): `{ code, message, errors? }`.
- Other tenants' resources return **404, not 403**, so existence is not
  leaked (the one 403 is "authenticated but not a member of this tenant").
- `POST /api/workflows/:id/runs` requires an `Idempotency-Key` header.
- Frontend polls `GET /api/runs/:id` every 2 seconds until a terminal
  status (`succeeded, failed, compensated, cancelled`).

## Data rules

- MongoDB is the source of truth; Redis/BullMQ only delivers jobs.
- Every repository method takes `tenantId` first; routes/handlers never
  build raw Mongo queries (see [modules/data.md](modules/data.md)).
- Published versions are immutable; retries are bounded (3 attempts,
  exponential backoff 1s → 2s capped at 30s, in `apps/worker/src/backoff.ts`).
- If a type or schema in `packages/shared` changes, rebuild it:
  `npm run build -w @workflow/shared`.

## Collaboration

- Branches: `main` (stable) ← `dev` (integration) ← `feat/<area>-<name>`.
- Small conventional commits (`feat`, `fix`, `docs`, ...); PR into `dev`
  with one teammate review; run `npm run build`, `npm test`,
  `npm run check` before pushing.
- Document changes in [../UPDATES.md](../UPDATES.md) with every PR, and
  update the relevant `docs/modules/*.md` file when behaviour changes.
