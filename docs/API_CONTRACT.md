# Backend API Contract

## Workflow Validation API

- Method: POST
- Endpoint: /api/workflows/validate
- Content-Type: application/json

### Request body

    {
      "name": "My First Workflow",
      "nodes": [
        {"id": "node1", "type": "trigger", "config": {}},
        {"id": "node2", "type": "wait", "config": {}}
      ],
      "edges": [
        {"id": "edge1", "from": "node1", "to": "node2"}
      ]
    }

### Validation rules

- Name: 1–160 characters after trimming.
- Nodes: 1–500.
- Edges: maximum 2,000.
- Node IDs and types: 1–100 characters.
- Edge IDs and references: 1–100 characters.
- Duplicate node IDs and edge IDs are rejected.
- Edges must reference existing nodes.
- Cycles are rejected.

### Success response (HTTP 200)

    {"valid": true, "nodeCount": 2}

### Invalid request (HTTP 400)

    {"error": "invalid_workflow_definition", "details": []}

### Invalid graph (HTTP 422)

    {"valid": false, "issues": []}

## Implementation files

- apps/api/src/workflows/routes.ts
- packages/shared/src/workflow.ts

## Step kinds

The shared package declares trigger, http_request, condition, wait, and custom_task. The current schema accepts any non-empty string for node type.

## Future development

Workflow creation, retrieval, updating, publishing, and run-management routes are planned but not documented as implemented.
