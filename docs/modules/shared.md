# Shared Contract (`packages/shared`)

The graph contract used by web, API, and worker. Owner: Priya (shared
types), reviewed by both sides of each seam.

## Contents

- `STEP_KINDS`: `trigger | http_request | condition | wait | custom_task`
  — `node.type` is validated against this enum; it selects the worker handler.
- Status enums (contract §6): `RUN_STATUSES`, `STEP_STATUSES`,
  `ATTEMPT_STATUSES`, `WORKFLOW_STATUSES` — single source of truth.
- `workflowDefinitionSchema` (full contract: 1–500 nodes, ≤2000 edges,
  ids 1–100 chars, optional node `label`/`position`, optional edge
  `branch: 'true' | 'false'` for condition routing).
- `workflowDraftSchema` (D3): drafts may have zero nodes; publishing
  requires the full definition schema plus graph validation.
- `validateWorkflowGraph()`: duplicate node/edge IDs, missing node
  references, and cycle detection; issues carry optional `nodeId`/`edgeId`.
- `topologicalOrder()`: execution order used by the worker and by the
  API's run timeline.

## Rules

- Changing anything here is a contract change: PR needs review from the
  owners of both sides of the affected seam.
- Rebuild after changes: `npm run build -w @workflow/shared`.

## Step kinds

`STEP_KINDS` is the closed list a workflow node `type` may use —
`trigger`, `http_request`, `condition`, `wait`, `custom_task`. The
worker maps each kind to a registered handler; unregistered kinds fail
validation. Status enums for runs, steps, and attempts also live here
as the single source of truth.
