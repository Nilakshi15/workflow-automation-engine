import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWorkflowGraph, workflowDefinitionSchema, type WorkflowDefinition } from "./workflow.js";

const node = (id: string) => ({ id, type: "custom_task", config: {} });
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
