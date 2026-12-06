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

function mockFetchResponse(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  }));
}

test("lifecycle: incomplete drafts can be saved per workflowDraftSchema", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Zero Node Draft");

  let capturedPath = "";
  let capturedBody: any = null;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedPath = String(input);
    capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
    return mockFetchResponse(201, {
      workflow: {
        id: "wf-empty-1",
        name: capturedBody.name,
        status: "draft",
        latestVersion: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        nodes: capturedBody.nodes,
        edges: capturedBody.edges,
      },
    });
  };

  try {
    const saved = await editor.saveDraft();
    assert.equal(saved, true);
    assert.equal(editor.saveStatus, "saved");
    assert.equal(editor.id, "wf-empty-1");
    assert.equal(capturedPath, "/api/workflows");
    assert.equal(capturedBody?.nodes?.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("lifecycle: updates existing draft via PUT when id is already set", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Existing Draft");
  editor.id = "wf-existing-99";

  let capturedMethod = "";
  let capturedPath = "";
  let capturedBody: any = null;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedMethod = init?.method ?? "GET";
    capturedPath = String(input);
    capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
    return mockFetchResponse(200, {
      workflow: {
        id: "wf-existing-99",
        name: capturedBody.name,
        status: "draft",
        latestVersion: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        nodes: capturedBody.nodes,
        edges: capturedBody.edges,
      },
    });
  };

  try {
    editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
    const saved = await editor.saveDraft();
    assert.equal(saved, true);
    assert.equal(capturedMethod, "PUT");
    assert.equal(capturedPath, "/api/workflows/wf-existing-99");
    assert.equal(capturedBody?.nodes?.length, 1);
    assert.equal(editor.saveStatus, "saved");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("lifecycle: mutation sequence protection preserves unsaved status when edits happen during save", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Race Condition Test");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    // User performs an edit while save is in flight
    editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    return mockFetchResponse(201, {
      workflow: {
        id: "wf-race-1",
        name: body.name,
        status: "draft",
        latestVersion: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        nodes: body.nodes,
        edges: body.edges,
      },
    });
  };

  try {
    const saved = await editor.saveDraft();
    assert.equal(saved, true);
    // Editor was mutated during the network round-trip, so status MUST remain unsaved
    assert.equal(editor.saveStatus, "unsaved");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("lifecycle: handles API failure and never displays saved on rejection", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Failing Draft");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    return mockFetchResponse(500, {
      code: "internal_error",
      message: "Database connection failed",
      errors: [],
    });
  };

  try {
    const saved = await editor.saveDraft();
    assert.equal(saved, false);
    assert.equal(editor.saveStatus, "error");
    assert.equal(editor.errorMessage, "Database connection failed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("lifecycle: publish blocks if client-side validation fails", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Invalid Workflow");

  // Empty workflow cannot publish
  const res = await editor.publish();
  assert.equal(res, null);
  assert.ok(editor.errorMessage?.includes("at least one step"));
});

test("lifecycle: publish saves draft and publishes version on success", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Valid Pipeline");

  // Create valid workflow: Trigger -> Wait
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  const [trig, wait] = editor.nodes;
  editor.connectNodes({ source: trig.id, target: wait.id });

  let saveCalled = false;
  let publishCalled = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";

    if (method === "POST" && path === "/api/workflows") {
      saveCalled = true;
      const body = JSON.parse(String(init?.body));
      return mockFetchResponse(201, {
        workflow: {
          id: "wf-pub-1",
          name: body.name,
          status: "draft",
          latestVersion: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          nodes: body.nodes,
          edges: body.edges,
        },
      });
    }

    if (method === "POST" && path === "/api/workflows/wf-pub-1/publish") {
      publishCalled = true;
      return mockFetchResponse(201, {
        workflow: {
          id: "wf-pub-1",
          name: "Valid Pipeline",
          status: "published",
          latestVersion: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          nodes: [],
          edges: [],
        },
        version: {
          id: "ver-1",
          workflowId: "wf-pub-1",
          versionNumber: 1,
          createdAt: new Date().toISOString(),
        },
      });
    }

    return mockFetchResponse(404, { message: "Not found" });
  };

  try {
    const result = await editor.publish();
    assert.equal(saveCalled, true);
    assert.equal(publishCalled, true);
    assert.equal(result?.versionNumber, 1);
    assert.equal(editor.status, "published");
    assert.equal(editor.latestVersion, 1);
    assert.equal(editor.saveStatus, "saved");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("lifecycle: publish displays backend 422 graph validation errors", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Backend Rejected");

  editor.addStep(STEP_CATALOG.find((s) => s.kind === "trigger")!);
  editor.addStep(STEP_CATALOG.find((s) => s.kind === "wait")!);
  editor.connectNodes({ source: editor.nodes[0].id, target: editor.nodes[1].id });
  editor.id = "wf-rejected-1";

  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";

    if (method === "PUT" && path === "/api/workflows/wf-rejected-1") {
      return mockFetchResponse(200, {
        workflow: {
          id: "wf-rejected-1",
          name: "Backend Rejected",
          status: "draft",
          latestVersion: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          nodes: [],
          edges: [],
        },
      });
    }

    if (method === "POST" && path === "/api/workflows/wf-rejected-1/publish") {
      return mockFetchResponse(422, {
        code: "invalid_workflow_graph",
        message: "Workflow graph is invalid.",
        errors: [
          {
            code: "cycle",
            message: "Workflow graph contains a cycle.",
            nodeId: editor.nodes[1].id,
          },
        ],
      });
    }

    return mockFetchResponse(404, { message: "Not found" });
  };

  try {
    const res = await editor.publish();
    assert.equal(res, null);
    assert.equal(editor.validation?.valid, false);
    assert.equal(editor.validation?.issues.length, 1);
    assert.equal(editor.validation?.issues[0].code, "cycle");
    assert.equal(editor.nodes[1].data.hasError, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
