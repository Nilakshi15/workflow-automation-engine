import { z } from "zod";

/** Registered step kinds the palette can create. Handlers are registered in the worker (Week 3). */
export const STEP_KINDS = ["trigger", "http_request", "condition", "wait", "custom_task"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/**
 * Status enums from API Contract v1.1 Section 6. packages/shared is the
 * single source of truth: the worker state machines (apps/worker/src/state.ts)
 * and the persistence layer (packages/data) import these instead of
 * redeclaring them, so API, worker, database, and frontend cannot drift.
 */
export const RUN_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "compensating",
  "compensated",
  "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const STEP_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "compensated",
  "skipped",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** Attempt status (Section 6): narrower than step status on purpose. */
export const ATTEMPT_STATUSES = ["running", "succeeded", "failed"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const WORKFLOW_STATUSES = ["draft", "published"] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const workflowNodeSchema = z.object({
  id: z.string().min(1).max(100),
  // Contract Section 2: type is a step kind; it selects the worker handler.
  // Unknown kinds are a schema error (400), not a runtime surprise.
  type: z.enum(STEP_KINDS),
  /** Optional display name (D2); the run timeline needs it. */
  label: z.string().min(1).max(200).optional(),
  /** Optional canvas layout (D2), so saving a draft keeps step positions. */
  position: z.object({ x: z.number(), y: z.number() }).optional(),
  config: z.record(z.string(), z.unknown()).default({}),
});

export const workflowEdgeSchema = z.object({
  id: z.string().min(1).max(100),
  from: z.string().min(1).max(100),
  to: z.string().min(1).max(100),
  /** Optional routing for edges out of a `condition` node (contract 5.4). */
  branch: z.enum(["true", "false"]).optional(),
});

export const workflowDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(160),
  nodes: z.array(workflowNodeSchema).min(1).max(500),
  edges: z.array(workflowEdgeSchema).max(2000),
});

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;
export type WorkflowNode = z.infer<typeof workflowNodeSchema>;
export type WorkflowEdge = z.infer<typeof workflowEdgeSchema>;

/**
 * Draft schema (contract D3 / Section 10): a draft may have zero nodes and
 * may be graph-invalid while being edited; only the schema is enforced on
 * save. Publishing requires the full workflowDefinitionSchema plus
 * validateWorkflowGraph().
 */
export const workflowDraftSchema = workflowDefinitionSchema.extend({
  nodes: z.array(workflowNodeSchema).max(500),
});
export type WorkflowDraft = z.infer<typeof workflowDraftSchema>;

export type DefinitionIssue = {
  code: "duplicate_node_id" | "duplicate_edge_id" | "missing_node_reference" | "cycle";
  message: string;
  /** Optional pointers (contract D2) so the canvas can highlight offenders. */
  nodeId?: string;
  edgeId?: string;
};

/** Checks graph integrity and acyclicity before a definition can be saved or published. */
export function validateWorkflowGraph(definition: WorkflowDefinition): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  for (const node of definition.nodes) {
    if (nodeIds.has(node.id)) {
      issues.push({ code: "duplicate_node_id", message: `Node id '${node.id}' is duplicated.`, nodeId: node.id });
    }
    nodeIds.add(node.id);
  }

  const adjacency = new Map<string, string[]>();
  for (const nodeId of nodeIds) adjacency.set(nodeId, []);

  for (const edge of definition.edges) {
    if (edgeIds.has(edge.id)) {
      issues.push({ code: "duplicate_edge_id", message: `Edge id '${edge.id}' is duplicated.`, edgeId: edge.id });
    }
    edgeIds.add(edge.id);

    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      issues.push({
        code: "missing_node_reference",
        message: `Edge '${edge.id}' references a node that does not exist.`,
        edgeId: edge.id,
      });
      continue;
    }
    adjacency.get(edge.from)?.push(edge.to);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(nodeId: string): boolean {
    if (visiting.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const nextId of adjacency.get(nodeId) ?? []) {
      if (visit(nextId)) return true;
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
    return false;
  }

  if ([...nodeIds].some((nodeId) => visit(nodeId))) {
    issues.push({ code: "cycle", message: "Workflow graph contains a cycle; DAGs must be acyclic." });
  }

  return issues;
}

/**
 * Node ids in topological (execution) order (Kahn's algorithm).
 * Returns null when the graph has a cycle. Used by the worker's DAG
 * traversal and by the API to render run timelines in execution order.
 */
export function topologicalOrder(definition: WorkflowDefinition): string[] | null {
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of definition.nodes) {
    indegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of definition.edges) {
    if (!indegree.has(edge.from) || !indegree.has(edge.to)) continue;
    outgoing.get(edge.from)?.push(edge.to);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }
  const queue = definition.nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }
  return order.length === definition.nodes.length ? order : null;
}

/** Response bodies of POST /api/workflows/validate. */
export type ValidateWorkflowSuccess = { valid: true; nodeCount: number };
export type ValidateWorkflowFailure = { valid: false; issues: DefinitionIssue[] };
export type ValidateWorkflowResponse = ValidateWorkflowSuccess | ValidateWorkflowFailure;
