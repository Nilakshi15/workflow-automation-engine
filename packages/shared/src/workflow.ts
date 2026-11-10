import { z } from "zod";

/** Registered step kinds the palette can create. Handlers are registered in the worker (Week 3). */
export const STEP_KINDS = ["trigger", "http_request", "condition", "wait", "custom_task"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const workflowNodeSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(100),
  config: z.record(z.string(), z.unknown()).default({}),
});

export const workflowEdgeSchema = z.object({
  id: z.string().min(1).max(100),
  from: z.string().min(1).max(100),
  to: z.string().min(1).max(100),
});

export const workflowDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(160),
  nodes: z.array(workflowNodeSchema).min(1).max(500),
  edges: z.array(workflowEdgeSchema).max(2000),
});

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;

export type DefinitionIssue = {
  code: "duplicate_node_id" | "duplicate_edge_id" | "missing_node_reference" | "cycle";
  message: string;
};

/** Checks graph integrity and acyclicity before a definition can be saved or published. */
export function validateWorkflowGraph(definition: WorkflowDefinition): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  for (const node of definition.nodes) {
    if (nodeIds.has(node.id)) {
      issues.push({ code: "duplicate_node_id", message: `Node id '${node.id}' is duplicated.` });
    }
    nodeIds.add(node.id);
  }

  const adjacency = new Map<string, string[]>();
  for (const nodeId of nodeIds) adjacency.set(nodeId, []);

  for (const edge of definition.edges) {
    if (edgeIds.has(edge.id)) {
      issues.push({ code: "duplicate_edge_id", message: `Edge id '${edge.id}' is duplicated.` });
    }
    edgeIds.add(edge.id);

    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      issues.push({
        code: "missing_node_reference",
        message: `Edge '${edge.id}' references a node that does not exist.`,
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

/** Response bodies of POST /api/workflows/validate. */
export type ValidateWorkflowSuccess = { valid: true; nodeCount: number };
export type ValidateWorkflowFailure = { valid: false; issues: DefinitionIssue[] };
export type ValidateWorkflowResponse = ValidateWorkflowSuccess | ValidateWorkflowFailure;
