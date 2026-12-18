import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ATTEMPT_STATUSES,
  RUN_STATUSES,
  STEP_STATUSES,
  validateWorkflowGraph,
  workflowDefinitionSchema,
  workflowDraftSchema,
  type WorkflowDefinition,
} from "./workflow.js";

const node = (id: string) => ({ id, type: "custom_task" as const, config: {} });
const edge = (id: string, from: string, to: string) => ({ id, from, to });
const def = (nodes: string[], edges: Array<[string, string, string]>): WorkflowDefinition => ({
  name: "t",
  nodes: nodes.map(node),
  edges: edges.map(([i, f, t]) => edge(i, f, t)),
});

test("accepts a linear DAG", () => {
  assert.deepEqual(validateWorkflowGraph(def(["a", "b", "c"], [["e1", "a", "b"], ["e2", "b", "c"]])), []);
});

test("detects a cycle", () => {
  const issues = validateWorkflowGraph(def(["a", "b"], [["e1", "a", "b"], ["e2", "b", "a"]]));
  assert.deepEqual(issues.map((i) => i.code), ["cycle"]);
});

test("detects a self loop", () => {
  assert.deepEqual(validateWorkflowGraph(def(["a"], [["e1", "a", "a"]])).map((i) => i.code), ["cycle"]);
});

test("detects duplicate ids and missing references", () => {
  const codes = validateWorkflowGraph(def(["a", "a"], [["e1", "a", "zzz"], ["e1", "a", "a"]])).map((i) => i.code);
  assert.ok(codes.includes("duplicate_node_id"));
  assert.ok(codes.includes("duplicate_edge_id"));
  assert.ok(codes.includes("missing_node_reference"));
});

test("schema rejects empty workflows", () => {
  assert.equal(workflowDefinitionSchema.safeParse({ name: "x", nodes: [], edges: [] }).success, false);
});

test("node type must be a registered STEP_KIND (contract Section 2)", () => {
  assert.equal(
    workflowDefinitionSchema.safeParse({
      name: "x",
      nodes: [{ id: "a", type: "arbitrary_script", config: {} }],
      edges: [],
    }).success,
    false,
  );
  for (const type of ["trigger", "http_request", "condition", "wait", "custom_task"]) {
    assert.equal(
      workflowDefinitionSchema.safeParse({ name: "x", nodes: [{ id: "a", type, config: {} }], edges: [] }).success,
      true,
      type,
    );
  }
});

test("edges support optional condition branch; nodes support label/position (D2)", () => {
  const parsed = workflowDefinitionSchema.safeParse({
    name: "x",
    nodes: [
      { id: "c", type: "condition", label: "Paid?", position: { x: 1, y: 2 }, config: {} },
      { id: "a", type: "wait", config: {} },
    ],
    edges: [{ id: "e", from: "c", to: "a", branch: "true" }],
  });
  assert.equal(parsed.success, true);
  assert.equal(
    workflowDefinitionSchema.safeParse({
      name: "x",
      nodes: [{ id: "c", type: "condition", config: {} }],
      edges: [{ id: "e", from: "c", to: "c", branch: "yes" }],
    }).success,
    false,
  );
});

test("draft schema allows zero nodes, publish schema does not (D3)", () => {
  assert.equal(workflowDraftSchema.safeParse({ name: "x", nodes: [], edges: [] }).success, true);
  assert.equal(workflowDefinitionSchema.safeParse({ name: "x", nodes: [], edges: [] }).success, false);
});

test("status enums match API Contract Section 6 exactly", () => {
  assert.deepEqual([...RUN_STATUSES], ["pending", "running", "succeeded", "failed", "compensating", "compensated", "cancelled"]);
  assert.deepEqual([...STEP_STATUSES], ["pending", "running", "succeeded", "failed", "compensated", "skipped"]);
  assert.deepEqual([...ATTEMPT_STATUSES], ["running", "succeeded", "failed"]);
});
