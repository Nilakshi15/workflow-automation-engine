# Web (`apps/web`)

SvelteKit 2 + Svelte 5 frontend. Owner: Nilakshi (Member 1).

## What exists

- Workflow studio: step palette with search, Svelte Flow canvas
  (add/drag/connect/delete), per-node configuration, and validation
  feedback via `POST /api/workflows/validate`.
- Workflow lifecycle from the UI: save draft, publish immutable version,
  inspect published versions (`PageHeading`), start a run, filter run
  history (`src/lib/run-filters.ts`, `/runs`), and monitor runs with
  live 2s polling, execution timeline, and audit trace events (`/runs/[id]`).
- Responsive navigation drawer, focus-visible styles, ARIA landmarks, and
  keyboard accessibility across the studio and run views.
- `/api/*` is forwarded to the Express API by a SvelteKit server route
  (`API_URL`, default `http://localhost:4000`) — single origin, no CORS.

## Client rules (contract §§1, 8)

- One fetch wrapper sends `X-Tenant-Id` (and `X-User-Id` in dev auth),
  parses the §7 error body into `ApiError`, and treats network failure
  as `api_unavailable`.
- Save the draft before publishing (the server publishes what is saved).
- Generate one `Idempotency-Key` (`crypto.randomUUID()`) per Run click
  and reuse it if that click is retried.
- Poll `GET /api/runs/:id` every 2 seconds while non-terminal.
- The web boundary converts Svelte Flow `source/target` to the
  contract's `from/to`; node `label` and `position` are sent so drafts
  keep names and layout (D2).

## Checks

`npm run check` (svelte-check) must report 0 errors/warnings before a PR.

## Polling run status

After starting a run, the frontend polls `GET /api/runs/:id` every
2 seconds while the run is non-terminal and stops at `succeeded`,
`failed`, `compensated`, or `cancelled`. The run detail page renders
the step timeline in topological (execution) order with every attempt.
