import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWorkflowClient } from "../src/lib/validation.js";
import type { WorkflowDraft } from "@workflow/shared";

test("client validation: accepts valid linear DAG", () => {
  const draft: WorkflowDraft = {
    name: "Linear Pipeline",
    nodes: [
      { id: "trig", type: "trigger", label: "Trigger", config: { event: "manual" } },
      { id: "wait_1", type: "wait", label: "Wait Step", config: { durationMs: 1500 } },
      { id: "task_1", type: "custom_task", label: "Task", config: { taskName: "process" } },
    ],
    edges: [
      { id: "e1", from: "trig", to: "wait_1" },
      { id: "e2", from: "wait_1", to: "task_1" },
    ],
  };

  const res = validateWorkflowClient(draft, { isPublish: true });
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.nodeCount, 3);
});

test("client validation: allows empty and incomplete drafts when isPublish is false", () => {
  const emptyDraft: WorkflowDraft = {
    name: "Empty Working Draft",
    nodes: [],
    edges: [],
  };

  const res = validateWorkflowClient(emptyDraft, { isPublish: false });
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
});

test("client validation: rejects empty draft on publish", () => {
  const emptyDraft: WorkflowDraft = {
    name: "Empty Working Draft",
    nodes: [],
    edges: [],
  };

  const res = validateWorkflowClient(emptyDraft, { isPublish: true });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "missing_nodes"));
});

test("client validation: requires trigger step on publish", () => {
  const draft: WorkflowDraft = {
    name: "No Trigger",
    nodes: [
      { id: "step_1", type: "custom_task", label: "Do Task", config: { taskName: "task" } },
    ],
    edges: [],
  };

  const res = validateWorkflowClient(draft, { isPublish: true });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "missing_trigger"));
});

test("client validation: detects simple and multi-node cycles", () => {
  const cyclicDraft: WorkflowDraft = {
    name: "Cyclic",
    nodes: [
      { id: "t", type: "trigger", label: "Start", config: {} },
      { id: "a", type: "custom_task", label: "A", config: { taskName: "a" } },
      { id: "b", type: "custom_task", label: "B", config: { taskName: "b" } },
    ],
    edges: [
      { id: "e1", from: "t", to: "a" },
      { id: "e2", from: "a", to: "b" },
      { id: "e3", from: "b", to: "a" }, // Cycle: a -> b -> a
    ],
  };

  const res = validateWorkflowClient(cyclicDraft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "cycle"));
});

test("client validation: detects self-connections", () => {
  const selfLoopDraft: WorkflowDraft = {
    name: "Self Loop",
    nodes: [
      { id: "t", type: "trigger", label: "Start", config: {} },
      { id: "a", type: "custom_task", label: "A", config: { taskName: "a" } },
    ],
    edges: [
      { id: "e1", from: "t", to: "a" },
      { id: "e2", from: "a", to: "a" }, // Self-loop
    ],
  };

  const res = validateWorkflowClient(selfLoopDraft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "self_connection" && e.nodeId === "a"));
});

test("client validation: detects duplicate edges and missing references", () => {
  const draft: WorkflowDraft = {
    name: "Bad Edges",
    nodes: [
      { id: "t", type: "trigger", label: "Start", config: {} },
      { id: "a", type: "custom_task", label: "A", config: { taskName: "a" } },
    ],
    edges: [
      { id: "e1", from: "t", to: "a" },
      { id: "e2", from: "t", to: "a" }, // Duplicate pair
      { id: "e3", from: "a", to: "non_existent" }, // Missing target
    ],
  };

  const res = validateWorkflowClient(draft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "duplicate_edge"));
  assert.ok(res.errors.some((e) => e.code === "missing_node_reference"));
});

test("client validation: rejects connections targeting a trigger step", () => {
  const draft: WorkflowDraft = {
    name: "Targeting Trigger",
    nodes: [
      { id: "t1", type: "trigger", label: "Trigger 1", config: {} },
      { id: "a", type: "custom_task", label: "A", config: { taskName: "a" } },
      { id: "t2", type: "trigger", label: "Trigger 2", config: {} },
    ],
    edges: [
      { id: "e1", from: "t1", to: "a" },
      { id: "e2", from: "a", to: "t2" }, // Invalid target
    ],
  };

  const res = validateWorkflowClient(draft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "invalid_trigger_target" && e.nodeId === "t2"));
});

test("client validation: validates condition branch constraints", () => {
  const draft: WorkflowDraft = {
    name: "Condition Duplicate Branches",
    nodes: [
      { id: "t", type: "trigger", label: "Start", config: {} },
      { id: "cond", type: "condition", label: "Check", config: { result: true } },
      { id: "a", type: "custom_task", label: "A", config: { taskName: "a" } },
      { id: "b", type: "custom_task", label: "B", config: { taskName: "b" } },
    ],
    edges: [
      { id: "e1", from: "t", to: "cond" },
      { id: "e2", from: "cond", to: "a", branch: "true" },
      { id: "e3", from: "cond", to: "b", branch: "true" }, // Multiple "true" branches!
    ],
  };

  const res = validateWorkflowClient(draft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.code === "duplicate_branch" && e.nodeId === "cond"));
});

test("client validation: validates kind-specific configuration fields", () => {
  const draft: WorkflowDraft = {
    name: "Config Issues",
    nodes: [
      { id: "t", type: "trigger", label: "Start", config: {} },
      { id: "http_bad", type: "http_request", label: "HTTP", config: { url: "", mockStatus: 999 } },
      { id: "wait_bad", type: "wait", label: "Wait", config: { durationMs: 45000 } },
      { id: "task_bad", type: "custom_task", label: "Task", config: { taskName: "" } },
    ],
    edges: [
      { id: "e1", from: "t", to: "http_bad" },
      { id: "e2", from: "http_bad", to: "wait_bad" },
      { id: "e3", from: "wait_bad", to: "task_bad" },
    ],
  };

  const res = validateWorkflowClient(draft);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.nodeId === "http_bad" && e.code === "missing_configuration"));
  assert.ok(res.errors.some((e) => e.nodeId === "http_bad" && e.code === "invalid_configuration"));
  assert.ok(res.errors.some((e) => e.nodeId === "wait_bad" && e.code === "invalid_configuration"));
  assert.ok(res.errors.some((e) => e.nodeId === "task_bad" && e.code === "missing_configuration"));
});
