# Frontend Module (`apps/web`)

**Owner:** Nilakshi Patil (Member 1)
**Framework:** SvelteKit 2, Svelte 5 (`$state`, `$derived`), TypeScript, Tailwind CSS 4, Svelte Flow (`@xyflow/svelte`)

## Architecture & Routes

| Route | File | Purpose |
|---|---|---|
| `/` | `src/routes/+page.svelte` | Dashboard home: workflow/run metrics, catalog, recent executions, live `RunPanel`, create-from-template modal |
| `/workflows` | `src/routes/workflows/+page.svelte` | Workflows catalog with status/search filters, creation templates, quick run trigger |
| `/workflows/[id]` | `src/routes/workflows/[id]/+page.svelte` | Visual DAG Studio: `StepPalette`, `CanvasPanel`, `NodeInspector`, `ValidationPanel`, `RunPanel`, save/publish/run |
| `/runs` | `src/routes/runs/+page.svelte` | Run history with status filters (`all`, `pending`, `running`, `succeeded`, `failed`, `compensating`, `compensated`, `cancelled`), workflow ID filter, 2s polling, cancel modal |
| `/runs/[id]` | `src/routes/runs/[id]/+page.svelte` | Run detail & `ExecutionTimeline` (chronological stream + grouped step view), 2s polling, cancel & re-run |
| `/api/[...path]` | `src/routes/api/[...path]/+server.ts` | Server forwarder proxying `/api/*` to `API_URL` (`X-Tenant-Id`, `X-User-Id`, `Idempotency-Key`) |

## Key Libraries & Components

- `src/lib/api.ts`: Single `apiRequest` wrapper handling tenant/user headers, §7 `ApiError` parsing, and workflow/version/run/event API functions.
- `src/lib/editor.svelte.ts`: Reactive `WorkflowEditor` store converting Svelte Flow `source`/`target` to contract `from`/`to`, preserving `label`/`position`/`config`/`branch`, managing save/publish/run state, and driving 2s polling with stale-response sequence protection.
- `src/lib/run-status.ts`: Canonical frontend status helpers (`TERMINAL_RUN_STATUSES`, `isTerminalRun`, `shouldPollRun`, `statusLabel`, `statusTone`, `durationMs`, `formatDuration`).
- `src/lib/timeline.ts`: `buildExecutionTimeline`, status icons/labels, and shared date/duration formatters used across `/runs`, `/runs/[id]`, `RunPanel`, and `ExecutionTimeline`.
- `src/lib/validation.ts`: Client-side DAG checks (missing trigger, cycles, dangling/disconnected nodes) complementing server `422` validation.

## Testing

- `npm test -w @workflow/web`: runs `test/editor.test.ts`, `test/lifecycle.test.ts`, `test/validation.test.ts`, `test/week3-execution.test.ts`, and `src/lib/run-status.test.ts` (**52 tests**).
- `npm run check`: `svelte-kit sync && svelte-check` (**0 errors, 0 warnings**).
