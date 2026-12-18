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
import {
  getWorkflowVersion,
  listRunEvents,
  listRuns,
  listWorkflowVersions,
  type RunSummary,
} from "../src/lib/api.js";
import {
  buildListRunsParams,
  createDefaultRunFilters,
  filterRunsClient,
} from "../src/lib/run-filters.js";
import { buildExecutionTimeline } from "../src/lib/timeline.js";

function mockJsonResponse(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

test("week4 api: listWorkflowVersions, getWorkflowVersion, and listRunEvents parse responses and send tenant headers", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; tenant: string | null; user: string | null }> = [];

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({
      url,
      tenant: headers.get("X-Tenant-Id"),
      user: headers.get("X-User-Id"),
    });

    if (url === "/api/workflows/wf-1/versions") {
      return mockJsonResponse(200, {
        versions: [
          {
            id: "ver-1",
            workflowId: "wf-1",
            versionNumber: 1,
            createdAt: "2026-12-06T10:00:00.000Z",
            definition: { name: "Order Saga", nodes: [], edges: [] },
          },
        ],
      });
    }

    if (url === "/api/workflows/wf-1/versions/1") {
      return mockJsonResponse(200, {
        version: {
          id: "ver-1",
          workflowId: "wf-1",
          versionNumber: 1,
          createdAt: "2026-12-06T10:00:00.000Z",
          definition: { name: "Order Saga", nodes: [], edges: [] },
        },
      });
    }

    if (url === "/api/runs/run-1/events?limit=50&cursor=10") {
      return mockJsonResponse(200, {
        events: [
          {
            id: "evt-1",
            type: "run.compensated",
            actorId: "worker",
            subjectId: "run-1",
            createdAt: "2026-12-06T10:01:00.000Z",
            payload: { compensatedSteps: ["reserve"] },
          },
        ],
        total: 11,
        nextCursor: null,
      });
    }

    return mockJsonResponse(404, { code: "not_found", message: "Not found" });
  };

  try {
    const versions = await listWorkflowVersions("wf-1");
    assert.equal(versions.length, 1);
    assert.equal(versions[0].versionNumber, 1);

    const version = await getWorkflowVersion("wf-1", 1);
    assert.equal(version.id, "ver-1");

    const trace = await listRunEvents("run-1", { limit: 50, cursor: "10" });
    assert.equal(trace.events.length, 1);
    assert.equal(trace.events[0].type, "run.compensated");
    assert.equal(trace.total, 11);

    for (const req of requests) {
      assert.equal(req.tenant, "demo-tenant");
      assert.equal(req.user, "demo-user");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("week4 demo journey: create -> edit -> validate -> save -> publish -> run -> filter run history", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Week 4 Demo Saga");

  const triggerDef = STEP_CATALOG.find((s) => s.kind === "trigger")!;
  const httpDef = STEP_CATALOG.find((s) => s.kind === "http_request")!;
  const taskDef = STEP_CATALOG.find((s) => s.kind === "custom_task")!;
  const waitDef = STEP_CATALOG.find((s) => s.kind === "wait")!;

  editor.addStep(triggerDef);
  editor.addStep(httpDef);
  editor.addStep(taskDef);
  editor.addStep(waitDef);
  assert.equal(editor.nodes.length, 4);

  const [trig, charge, failStep, extraWait] = editor.nodes;
  editor.updateNodeLabel(charge.id, "Charge Card");
  editor.updateNodeConfig(charge.id, "url", "https://payments.demo/charge");
  editor.updateNodeLabel(failStep.id, "Confirm Shipment");
  editor.updateNodeConfig(failStep.id, "shouldFail", true);
  editor.deleteNode(extraWait.id);
  assert.equal(editor.nodes.length, 3);

  assert.equal(editor.connectNodes({ source: trig.id, target: charge.id }), true);
  assert.equal(editor.connectNodes({ source: charge.id, target: failStep.id }), true);

  const originalFetch = globalThis.fetch;
  const persistedRuns: RunSummary[] = [];

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url === "/api/workflows/validate" && method === "POST") {
      return mockJsonResponse(200, { valid: true, nodeCount: 3 });
    }
    if (url === "/api/workflows" && method === "POST") {
      const body = JSON.parse(String(init?.body));
      return mockJsonResponse(201, {
        workflow: {
          id: "wf-demo-4",
          name: body.name,
          status: "draft",
          latestVersion: null,
          nodes: body.nodes,
          edges: body.edges,
          createdAt: "2026-12-06T12:00:00.000Z",
          updatedAt: "2026-12-06T12:00:00.000Z",
        },
      });
    }
    if (url === "/api/workflows/wf-demo-4/publish" && method === "POST") {
      return mockJsonResponse(201, {
        workflow: {
          id: "wf-demo-4",
          name: "Week 4 Demo Saga",
          status: "published",
          latestVersion: 1,
          nodes: [],
          edges: [],
          createdAt: "2026-12-06T12:00:00.000Z",
          updatedAt: "2026-12-06T12:00:05.000Z",
        },
        version: {
          id: "ver-demo-1",
          workflowId: "wf-demo-4",
          versionNumber: 1,
          createdAt: "2026-12-06T12:00:05.000Z",
        },
      });
    }
    if (url === "/api/workflows/wf-demo-4/runs" && method === "POST") {
      const summary: RunSummary = {
        id: "run-demo-4",
        workflowId: "wf-demo-4",
        versionNumber: 1,
        status: "pending",
        cancelRequested: false,
        createdAt: "2026-12-06T12:00:10.000Z",
        startedAt: null,
        finishedAt: null,
      };
      persistedRuns.push({
        ...summary,
        status: "compensated",
        startedAt: "2026-12-06T12:00:11.000Z",
        finishedAt: "2026-12-06T12:00:18.000Z",
      });
      return mockJsonResponse(202, { run: summary });
    }
    if (url === "/api/runs/run-demo-4") {
      return mockJsonResponse(200, {
        run: {
          id: "run-demo-4",
          workflowId: "wf-demo-4",
          versionNumber: 1,
          status: "compensated",
          cancelRequested: false,
          createdAt: "2026-12-06T12:00:10.000Z",
          startedAt: "2026-12-06T12:00:11.000Z",
          finishedAt: "2026-12-06T12:00:18.000Z",
          error: { message: "Custom task failed (deliberate failure)." },
          steps: [
            {
              nodeId: trig.id,
              label: "Trigger",
              kind: "trigger",
              status: "succeeded",
              attempts: [
                {
                  attempt: 1,
                  kind: "execute",
                  status: "succeeded",
                  startedAt: "2026-12-06T12:00:11.000Z",
                  finishedAt: "2026-12-06T12:00:11.100Z",
                  error: null,
                },
              ],
            },
            {
              nodeId: charge.id,
              label: "Charge Card",
              kind: "http_request",
              status: "compensated",
              attempts: [
                {
                  attempt: 1,
                  kind: "execute",
                  status: "succeeded",
                  startedAt: "2026-12-06T12:00:11.200Z",
                  finishedAt: "2026-12-06T12:00:11.500Z",
                  error: null,
                },
                {
                  attempt: 1,
                  kind: "compensate",
                  status: "succeeded",
                  startedAt: "2026-12-06T12:00:17.000Z",
                  finishedAt: "2026-12-06T12:00:17.200Z",
                  error: null,
                },
              ],
            },
            {
              nodeId: failStep.id,
              label: "Confirm Shipment",
              kind: "custom_task",
              status: "failed",
              attempts: [
                {
                  attempt: 1,
                  kind: "execute",
                  status: "failed",
                  startedAt: "2026-12-06T12:00:12.000Z",
                  finishedAt: "2026-12-06T12:00:12.100Z",
                  error: { message: "Custom task failed (deliberate failure)." },
                },
                {
                  attempt: 2,
                  kind: "execute",
                  status: "failed",
                  startedAt: "2026-12-06T12:00:14.000Z",
                  finishedAt: "2026-12-06T12:00:14.100Z",
                  error: { message: "Custom task failed (deliberate failure)." },
                },
              ],
            },
          ],
        },
      });
    }
    if (url.startsWith("/api/runs?")) {
      return mockJsonResponse(200, { runs: persistedRuns, nextCursor: null });
    }

    return mockJsonResponse(404, { code: "not_found", message: `Unexpected URL: ${url}` });
  };

  try {
    const valid = await editor.validate();
    assert.equal(valid, true);

    const published = await editor.publish();
    assert.equal(published?.versionNumber, 1);

    const runId = await editor.startWorkflowRun();
    assert.equal(runId, "run-demo-4");
    assert.equal(editor.run?.status, "compensated");

    const timeline = buildExecutionTimeline(editor.run!);
    assert.equal(timeline.some((t) => t.isRetry), true);
    assert.equal(timeline.some((t) => t.isCompensation), true);

    const filters = {
      ...createDefaultRunFilters(),
      status: "compensated" as const,
      workflowId: "wf-demo-4",
      search: "Week 4 Demo",
    };
    const history = await listRuns(buildListRunsParams(filters));
    const filtered = filterRunsClient(
      history.runs,
      filters,
      new Map([["wf-demo-4", "Week 4 Demo Saga"]]),
    );
    assert.deepEqual(
      filtered.map((r) => r.id),
      ["run-demo-4"],
    );
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});
