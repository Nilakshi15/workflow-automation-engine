# Web (Member 1 — Nilakshi)

Quickstart and map for the frontend owner. Full detail:
[`docs/modules/web.md`](../../docs/modules/web.md).

## Run just the frontend

```bash
npm install
npm run dev:api     # terminal 1 (API on :4000; in-memory fallback works without Docker)
npm run dev:web     # terminal 2 (SvelteKit on :5173)
```

Open http://localhost:5173. The demo tenant is seeded automatically
(`demo-tenant` / `demo-user`), so login/headers need no setup. The
worker only runs if Redis + Mongo are up (`docker compose up -d` then
`npm run dev:worker`); without it, started runs stay `pending` and the
UI keeps polling — that is correct behaviour, not a bug.

## Page map

| Route | File | What it does |
|---|---|---|
| `/` | `src/routes/+page.svelte` | Studio: palette, canvas, inspector, save/publish/run |
| `/workflows` | `src/routes/workflows/+page.svelte` | Workflow list, templates, create |
| `/workflows/[id]` | `src/routes/workflows/[id]/+page.svelte` | Open a workflow in the editor |
| `/runs` | `src/routes/runs/+page.svelte` | Run history with status/workflow filters |
| `/runs/[id]` | `src/routes/runs/[id]/+page.svelte` | Live run detail: 2s polling, step timeline, cancel |
| `/api/*` | `src/routes/api/[...path]/+server.ts` | Forwards to the Express API (`API_URL`) |

## Key files

- `src/lib/editor.svelte.ts` — editor state (nodes/edges, validate,
  save, publish, run). Validation issues highlight nodes by `nodeId`.
- `src/lib/api.ts` — the only fetch wrapper. Sends tenant/user headers,
  turns §7 error bodies into `ApiError`. Never `fetch` elsewhere.
- `src/lib/run-status.ts` — terminal statuses, polling decision,
  labels/tones, durations. **Used by runs pages; covered by tests.**
- `src/lib/components/` — `StepPalette`, `CanvasPanel`, `NodeInspector`
  (per-kind config), `Sidebar`, `TopBar`, `PageHeading`, `Toast`.

## Tests & checks (run before every PR)

```bash
npm run test -w @workflow/web   # vitest: run-status logic
npm run check                   # svelte-check, must be 0 errors
npm run build                   # production build
```

## Conventions that keep reviews fast

- One `Idempotency-Key` per Run click (`crypto.randomUUID()`).
- Save the draft before publishing (the server publishes what's saved).
- Poll run detail every 2s **until terminal** — use
  `shouldPollRun()` from `run-status.ts`, don't re-implement the set.
- Every interactive element needs a label; keep the skip-link and
  canvas `aria-label` intact when editing layout/canvas.
