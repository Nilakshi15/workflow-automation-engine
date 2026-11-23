import assert from "node:assert/strict";
import { test } from "node:test";

// Polyfill Svelte 5 runes for node test environment
if (typeof (globalThis as any).$state === "undefined") {
  (globalThis as any).$state = (v: any) => v;
}
if (typeof (globalThis as any).$derived === "undefined") {
  (globalThis as any).$derived = (v: any) => (typeof v === "function" ? v() : v);
}
if (typeof (globalThis as any).$effect === "undefined") {
  (globalThis as any).$effect = () => {};
}

import { WorkflowEditor } from "../src/lib/editor.svelte.js";
import { STEP_CATALOG } from "../src/lib/steps.js";
import { ApiError, type WorkflowDetail } from "../src/lib/api.js";

test("editor: initializes with sample order fulfillment workflow", () => {
  const editor = new WorkflowEditor();
  assert.equal(editor.name, "Order fulfillment");
  assert.equal(editor.status, "draft");
  assert.equal(editor.saveStatus, "saved");
  assert.equal(editor.nodes.length, 4);
  assert.equal(editor.edges.length, 3);
});

test("editor: resets state for a brand new workflow", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("New Test Workflow");

  assert.equal(editor.id, null);
  assert.equal(editor.name, "New Test Workflow");
  assert.equal(editor.status, "draft");
  assert.equal(editor.nodes.length, 0);
  assert.equal(editor.edges.length, 0);
  assert.equal(editor.saveStatus, "unsaved");
});

test("editor: adds steps with default configuration and selects newly created node", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  const triggerDef = STEP_CATALOG.find((s) => s.kind === "trigger")!;
  const httpDef = STEP_CATALOG.find((s) => s.kind === "http_request")!;

  editor.addStep(triggerDef);
  assert.equal(editor.nodes.length, 1);
  assert.equal(editor.nodes[0].data.kind, "trigger");
  assert.equal(editor.selectedNodeId, editor.nodes[0].id);
  assert.equal(editor.saveStatus, "unsaved");

  editor.addStep(httpDef);
  assert.equal(editor.nodes.length, 2);
  assert.equal(editor.nodes[1].data.kind, "http_request");
  assert.equal(editor.nodes[1].data.config?.method, "GET");
  assert.equal(editor.selectedNodeId, editor.nodes[1].id);
});

test("editor: updates node label, id, and configuration key", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  const customDef = STEP_CATALOG.find((s) => s.kind === "custom_task")!;
  editor.addStep(customDef);
  const nodeId = editor.nodes[0].id;

  // Edit label
  editor.updateNodeLabel(nodeId, "Reserve Inventory Step");
  assert.equal(editor.nodes[0].data.label, "Reserve Inventory Step");

  // Edit config
  editor.updateNodeConfig(nodeId, "taskName", "reserve_inventory_v2");
  editor.updateNodeConfig(nodeId, "shouldFail", true);
  assert.equal(editor.nodes[0].data.config?.taskName, "reserve_inventory_v2");
  assert.equal(editor.nodes[0].data.config?.shouldFail, true);

  // Edit node ID
  editor.updateNodeId(nodeId, "step_reserve");
  assert.equal(editor.nodes[0].id, "step_reserve");
  assert.equal(editor.selectedNodeId, "step_reserve");
});

test("editor: updating node ID updates connected edge endpoints", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  const [n1, n2] = editor.nodes;

  const connected = editor.connectNodes({ source: n1.id, target: n2.id });
  assert.equal(connected, true);
  assert.equal(editor.edges[0].source, n1.id);
  assert.equal(editor.edges[0].target, n2.id);

  // Rename source node
  editor.updateNodeId(n1.id, "entry_trigger");
  assert.equal(editor.edges[0].source, "entry_trigger");
  assert.equal(editor.edges[0].target, n2.id);
});

test("editor: rejects duplicate node ID changes", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  const [n1, n2] = editor.nodes;

  // Attempt to rename n2 to n1's ID
  editor.updateNodeId(n2.id, n1.id);
  assert.equal(n2.id !== n1.id, true);
  assert.ok(editor.errorMessage?.includes("already used"));
});

test("editor: deletes node and cascades deletion to connected edges", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  const [t, w, c] = editor.nodes;

  editor.connectNodes({ source: t.id, target: w.id });
  editor.connectNodes({ source: w.id, target: c.id });
  assert.equal(editor.edges.length, 2);

  // Select wait step and delete it
  editor.selectNode(w.id);
  editor.deleteNode(w.id);

  assert.equal(editor.nodes.length, 2);
  assert.equal(editor.nodes.some((n) => n.id === w.id), false);
  // Both connected edges should have been cleanly removed
  assert.equal(editor.edges.length, 0);
  assert.equal(editor.selectedNodeId, null);
  assert.equal(editor.saveStatus, "unsaved");
});

test("editor: connection rules prevent self-connections, duplicate edges, and targeting triggers", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  const [t, c] = editor.nodes;

  // 1. Self connection
  const selfConn = editor.connectNodes({ source: c.id, target: c.id });
  assert.equal(selfConn, false);
  assert.ok(editor.errorMessage?.includes("self"));

  // 2. Valid connection
  const validConn = editor.connectNodes({ source: t.id, target: c.id });
  assert.equal(validConn, true);
  assert.equal(editor.edges.length, 1);

  // 3. Duplicate connection
  const dupConn = editor.connectNodes({ source: t.id, target: c.id });
  assert.equal(dupConn, false);
  assert.ok(editor.errorMessage?.includes("already exists"));

  // 4. Connecting into a trigger step
  const targetTrig = editor.connectNodes({ source: c.id, target: t.id });
  assert.equal(targetTrig, false);
  assert.ok(editor.errorMessage?.includes("Trigger steps are entry points"));
});

test("editor: condition nodes enforce branching rules (true/false) and limit to two branches", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "condition")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  const [trig, cond, a, b, extra] = editor.nodes;

  editor.connectNodes({ source: trig.id, target: cond.id });

  // First branch out of condition -> true
  const b1 = editor.connectNodes({ source: cond.id, target: a.id });
  assert.equal(b1, true);
  assert.equal(editor.edges.find((e) => e.target === a.id)?.data?.branch, "true");

  // Second branch out of condition -> false
  const b2 = editor.connectNodes({ source: cond.id, target: b.id });
  assert.equal(b2, true);
  assert.equal(editor.edges.find((e) => e.target === b.id)?.data?.branch, "false");

  // Third branch out of condition -> rejected!
  const b3 = editor.connectNodes({ source: cond.id, target: extra.id });
  assert.equal(b3, false);
  assert.ok(
    editor.errorMessage?.includes("already has both true and false branches") ||
      editor.errorMessage?.includes("two outgoing branches"),
  );
});

test("editor: reconnects an existing edge to a new target", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "custom_task")!);
  const [t, w, c] = editor.nodes;

  editor.connectNodes({ source: t.id, target: w.id });
  const oldEdge = editor.edges[0];

  // Reconnect target from w to c
  const reconnected = editor.reconnectEdge(oldEdge, { source: t.id, target: c.id });
  assert.equal(reconnected, true);
  assert.equal(editor.edges.length, 1);
  assert.equal(editor.edges[0].source, t.id);
  assert.equal(editor.edges[0].target, c.id);
});

test("editor: client-side validation highlights error nodes and clearValidation resets them", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow();

  // Create an invalid HTTP step (missing URL)
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "http_request")!);
  const httpNode = editor.nodes[1];
  editor.updateNodeConfig(httpNode.id, "url", ""); // empty URL

  const res = editor.validateClient(false);
  assert.equal(res.valid, false);
  assert.equal(editor.nodes[1].data.hasError, true);
  assert.ok(editor.nodes[1].data.errorMessage?.includes("requires a target URL"));

  editor.clearValidation();
  assert.equal(editor.clientValidation, null);
  assert.equal(editor.nodes[1].data.hasError, false);
  assert.equal(editor.nodes[1].data.errorMessage, undefined);
});

test("editor: loads saved workflow detail correctly", () => {
  const editor = new WorkflowEditor();
  const mockDetail: WorkflowDetail = {
    id: "wf-12345",
    name: "Persisted Order Workflow",
    status: "published",
    latestVersion: 2,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    nodes: [
      { id: "step_start", type: "trigger", label: "Webhook Start", position: { x: 50, y: 100 }, config: { event: "webhook" } },
      { id: "step_process", type: "custom_task", label: "Process Order", position: { x: 300, y: 100 }, config: { taskName: "process" } },
    ],
    edges: [
      { id: "e-start-process", from: "step_start", to: "step_process" },
    ],
  };

  editor.loadWorkflow(mockDetail);

  assert.equal(editor.id, "wf-12345");
  assert.equal(editor.name, "Persisted Order Workflow");
  assert.equal(editor.status, "published");
  assert.equal(editor.latestVersion, 2);
  assert.equal(editor.nodes.length, 2);
  assert.equal(editor.nodes[0].id, "step_start");
  assert.equal(editor.nodes[0].position.x, 50);
  assert.equal(editor.edges.length, 1);
  assert.equal(editor.edges[0].source, "step_start");
  assert.equal(editor.edges[0].target, "step_process");
  assert.equal(editor.saveStatus, "saved");
});

test("editor: toDraft and toDefinition serialize canvas positions and configs", () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Serialized Workflow");

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.nodes[0].position = { x: 123.4, y: 456.7 };
  editor.updateNodeConfig(editor.nodes[0].id, "event", "manual");

  const draft = editor.toDraft();
  assert.equal(draft.name, "Serialized Workflow");
  assert.equal(draft.nodes[0].position?.x, 123);
  assert.equal(draft.nodes[0].position?.y, 457);
  assert.equal(draft.nodes[0].config.event, "manual");
});
