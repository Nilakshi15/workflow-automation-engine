import {
  STEP_KINDS,
  type StepKind,
  type WorkflowDraft,
  type WorkflowNode,
  type WorkflowEdge,
} from "@workflow/shared";

export type ValidationSeverity = "error" | "warning";

export interface ClientValidationIssue {
  code: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
  severity: ValidationSeverity;
}

export interface ClientValidationResult {
  valid: boolean;
  hasErrors: boolean;
  hasWarnings: boolean;
  issues: ClientValidationIssue[];
  errors: ClientValidationIssue[];
  warnings: ClientValidationIssue[];
  nodeCount: number;
}

export interface ValidationOptions {
  /** If true, enforces strict requirements needed for publishing (e.g. non-empty nodes, trigger present). */
  isPublish?: boolean;
}

/**
 * Validates workflow graph structure and node configurations on the client.
 * Provides instant feedback before network calls, while backend validation remains authoritative.
 */
export function validateWorkflowClient(
  draft: WorkflowDraft,
  options: ValidationOptions = {},
): ClientValidationResult {
  const issues: ClientValidationIssue[] = [];
  const nodes = draft.nodes ?? [];
  const edges = draft.edges ?? [];
  const isPublish = options.isPublish ?? false;

  const validStepKinds = new Set<string>(STEP_KINDS);
  const nodeIds = new Set<string>();
  const duplicateNodeIds = new Set<string>();
  const nodeMap = new Map<string, WorkflowNode>();

  // 1. Structure: Required nodes for publish
  if (isPublish && nodes.length === 0) {
    issues.push({
      code: "missing_nodes",
      message: "Workflow must contain at least one step to publish.",
      severity: "error",
    });
  }

  // 2. Validate Nodes
  for (const node of nodes) {
    // Check ID
    if (!node.id || !node.id.trim()) {
      issues.push({
        code: "empty_node_id",
        message: "Step ID cannot be empty.",
        nodeId: node.id,
        severity: "error",
      });
    } else {
      if (nodeIds.has(node.id)) {
        duplicateNodeIds.add(node.id);
        issues.push({
          code: "duplicate_node_id",
          message: `Step ID '${node.id}' is duplicated. IDs must be unique.`,
          nodeId: node.id,
          severity: "error",
        });
      }
      nodeIds.add(node.id);
      nodeMap.set(node.id, node);
    }

    // Check Type / Kind
    if (!validStepKinds.has(node.type)) {
      issues.push({
        code: "invalid_node_type",
        message: `Step '${node.id}' has unregistered step kind '${node.type}'.`,
        nodeId: node.id,
        severity: "error",
      });
    }

    // Check Label
    if (!node.label || !node.label.trim()) {
      issues.push({
        code: "missing_node_label",
        message: `Step '${node.id}' requires a display label.`,
        nodeId: node.id,
        severity: "error",
      });
    } else if (node.label.length > 200) {
      issues.push({
        code: "invalid_node_label",
        message: `Step '${node.id}' label exceeds the 200 character limit.`,
        nodeId: node.id,
        severity: "error",
      });
    }

    // Kind-specific configuration validation
    const config = (node.config ?? {}) as Record<string, unknown>;

    switch (node.type as StepKind) {
      case "http_request": {
        const url = typeof config.url === "string" ? config.url.trim() : "";
        if (!url) {
          issues.push({
            code: "missing_configuration",
            message: `HTTP request step '${node.id}' requires a target URL.`,
            nodeId: node.id,
            severity: "error",
          });
        }
        if (config.mockStatus !== undefined) {
          const status = Number(config.mockStatus);
          if (!Number.isInteger(status) || status < 100 || status > 599) {
            issues.push({
              code: "invalid_configuration",
              message: `HTTP step '${node.id}' status code must be an integer between 100 and 599.`,
              nodeId: node.id,
              severity: "error",
            });
          }
        }
        break;
      }

      case "wait": {
        const duration = config.durationMs !== undefined ? Number(config.durationMs) : 0;
        if (!Number.isFinite(duration) || duration < 0) {
          issues.push({
            code: "invalid_configuration",
            message: `Wait step '${node.id}' duration must be a non-negative number.`,
            nodeId: node.id,
            severity: "error",
          });
        } else if (duration > 30000) {
          issues.push({
            code: "invalid_configuration",
            message: `Wait step '${node.id}' duration cannot exceed 30,000 ms (safety cap).`,
            nodeId: node.id,
            severity: "error",
          });
        }
        break;
      }

      case "custom_task": {
        const taskName = typeof config.taskName === "string" ? config.taskName.trim() : "";
        if (!taskName) {
          issues.push({
            code: "missing_configuration",
            message: `Custom task step '${node.id}' requires a task name.`,
            nodeId: node.id,
            severity: "error",
          });
        }
        break;
      }

      case "condition": {
        // Condition expressions are optional or default, but validate if present
        if (config.result !== undefined && typeof config.result !== "boolean") {
          issues.push({
            code: "invalid_configuration",
            message: `Condition step '${node.id}' result must be a boolean.`,
            nodeId: node.id,
            severity: "error",
          });
        }
        break;
      }

      case "trigger":
        // Trigger is valid entry point
        break;
    }
  }

  // 3. Trigger requirement for publish
  if (isPublish && nodes.length > 0) {
    const hasTrigger = nodes.some((n) => n.type === "trigger");
    if (!hasTrigger) {
      issues.push({
        code: "missing_trigger",
        message: "Workflow must have at least one 'Trigger' step to define where execution begins.",
        severity: "error",
      });
    }
  }

  // 4. Validate Edges
  const edgeIds = new Set<string>();
  const connectionPairs = new Set<string>();
  const adjacency = new Map<string, string[]>();
  const incomingCount = new Map<string, number>();

  for (const id of nodeIds) {
    adjacency.set(id, []);
    incomingCount.set(id, 0);
  }

  const conditionBranchCounts = new Map<string, { trueBranch: number; falseBranch: number }>();

  for (const edge of edges) {
    // Edge ID uniqueness
    if (edgeIds.has(edge.id)) {
      issues.push({
        code: "duplicate_edge_id",
        message: `Edge ID '${edge.id}' is duplicated.`,
        edgeId: edge.id,
        severity: "error",
      });
    }
    edgeIds.add(edge.id);

    // Self-connection check
    if (edge.from && edge.to && edge.from === edge.to) {
      issues.push({
        code: "self_connection",
        message: `Step '${edge.from}' connects to itself. Self-loops are not allowed.`,
        nodeId: edge.from,
        edgeId: edge.id,
        severity: "error",
      });
    }

    // Node reference checks
    const fromExists = nodeIds.has(edge.from);
    const toExists = nodeIds.has(edge.to);

    if (!fromExists || !toExists) {
      issues.push({
        code: "missing_node_reference",
        message: `Edge '${edge.id}' references a step that does not exist (${!fromExists ? edge.from : edge.to}).`,
        edgeId: edge.id,
        severity: "error",
      });
      continue;
    }

    // Duplicate connection check
    const pairKey = `${edge.from}->${edge.to}`;
    if (connectionPairs.has(pairKey)) {
      issues.push({
        code: "duplicate_edge",
        message: `Multiple connections exist between step '${edge.from}' and '${edge.to}'.`,
        edgeId: edge.id,
        severity: "error",
      });
    }
    connectionPairs.add(pairKey);

    // Prevent connecting INTO a trigger node
    const targetNode = nodeMap.get(edge.to);
    if (targetNode && targetNode.type === "trigger") {
      issues.push({
        code: "invalid_trigger_target",
        message: `Trigger step '${edge.to}' is an entry point and cannot receive incoming connections.`,
        nodeId: edge.to,
        edgeId: edge.id,
        severity: "error",
      });
    }

    // Condition branch tracking
    const sourceNode = nodeMap.get(edge.from);
    if (sourceNode && sourceNode.type === "condition") {
      let counts = conditionBranchCounts.get(edge.from);
      if (!counts) {
        counts = { trueBranch: 0, falseBranch: 0 };
        conditionBranchCounts.set(edge.from, counts);
      }
      if (edge.branch === "true") counts.trueBranch++;
      if (edge.branch === "false") counts.falseBranch++;
    }

    adjacency.get(edge.from)?.push(edge.to);
    incomingCount.set(edge.to, (incomingCount.get(edge.to) ?? 0) + 1);
  }

  // Check condition branch limits
  for (const [condId, counts] of conditionBranchCounts.entries()) {
    if (counts.trueBranch > 1) {
      issues.push({
        code: "duplicate_branch",
        message: `Condition step '${condId}' has multiple 'true' branch connections. Only one 'true' branch is allowed.`,
        nodeId: condId,
        severity: "error",
      });
    }
    if (counts.falseBranch > 1) {
      issues.push({
        code: "duplicate_branch",
        message: `Condition step '${condId}' has multiple 'false' branch connections. Only one 'false' branch is allowed.`,
        nodeId: condId,
        severity: "error",
      });
    }
  }

  // 5. Cycle Detection (DFS with cycle path tracking)
  const visiting = new Set<string>();
  const visited = new Set<string>();
  let hasCycle = false;
  const cycleNodes = new Set<string>();

  function dfs(curr: string, path: string[]): boolean {
    if (visiting.has(curr)) {
      const cycleStartIdx = path.indexOf(curr);
      if (cycleStartIdx !== -1) {
        for (let i = cycleStartIdx; i < path.length; i++) {
          cycleNodes.add(path[i]);
        }
      }
      cycleNodes.add(curr);
      return true;
    }
    if (visited.has(curr)) return false;

    visiting.add(curr);
    path.push(curr);

    const neighbors = adjacency.get(curr) ?? [];
    for (const next of neighbors) {
      if (dfs(next, path)) {
        return true;
      }
    }

    path.pop();
    visiting.delete(curr);
    visited.add(curr);
    return false;
  }

  for (const id of nodeIds) {
    if (!visited.has(id)) {
      if (dfs(id, [])) {
        hasCycle = true;
      }
    }
  }

  if (hasCycle) {
    issues.push({
      code: "cycle",
      message: "Workflow graph contains a cycle. Workflows must be Directed Acyclic Graphs (DAGs).",
      nodeId: cycleNodes.size > 0 ? Array.from(cycleNodes)[0] : undefined,
      severity: "error",
    });
  }

  // 6. Warnings for unreachable non-trigger steps (only in complete / publish checks)
  if (isPublish && nodes.length > 1) {
    for (const node of nodes) {
      if (node.type !== "trigger" && (incomingCount.get(node.id) ?? 0) === 0) {
        issues.push({
          code: "unreachable_step",
          message: `Step '${node.id}' has no incoming connections and will not execute from the trigger.`,
          nodeId: node.id,
          severity: "warning",
        });
      }
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return {
    valid: errors.length === 0,
    hasErrors: errors.length > 0,
    hasWarnings: warnings.length > 0,
    issues,
    errors,
    warnings,
    nodeCount: nodes.length,
  };
}
