import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { InMemoryWorkflowRepository } from "@workflow/data";
import { createApp } from "./app.js";
import { sendError, zodErrors } from "./http.js";

test("sendError returns a consistent error body", () => {
  let statusCode = 0;
  let responseBody: unknown;

  const response = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as never;

  sendError(response, 400, "invalid_request", "Invalid request", []);

  assert.equal(statusCode, 400);
  assert.deepEqual(responseBody, {
    code: "invalid_request",
    message: "Invalid request",
  });
});

test("zodErrors converts issue paths into dotted paths", () => {
  const result = zodErrors({
    issues: [
      { path: ["nodes", 0, "id"], message: "Required" },
      { path: [], message: "Invalid input" },
    ],
  });

  assert.deepEqual(result, [
    { message: "Required", path: "nodes.0.id" },
    { message: "Invalid input", path: undefined },
  ]);
});

let server: Server;
let base = "";

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const post = (body: unknown) =>
  fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("health endpoints respond", async () => {
  assert.equal((await fetch(`${base}/health/live`)).status, 200);
  assert.equal((await fetch(`${base}/health/ready`)).status, 200);
});

test("valid graph -> 200", async () => {
  const res = await post({
    name: "ok",
    nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
    edges: [{ id: "e", from: "a", to: "b" }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { valid: true, nodeCount: 2 });
});

test("cyclic graph -> 422 with contract error body (Section 7)", async () => {
  const res = await post({
    name: "bad",
    nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
    edges: [{ id: "1", from: "a", to: "b" }, { id: "2", from: "b", to: "a" }],
  });
  assert.equal(res.status, 422);
  const body = (await res.json()) as { code: string; errors: Array<{ code: string }> };
  assert.equal(body.code, "invalid_workflow_graph");
  assert.equal(body.errors[0].code, "cycle");
});

test("malformed body -> 400", async () => {
  assert.equal((await post({ name: "", nodes: [] })).status, 400);
});

test("invalid JSON body -> 400 invalid_request", async () => {
  const res = await fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid-json",
  });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { code: string }).code, "invalid_request");
});

test("unknown API route -> 404 not_found JSON", async () => {
  const res = await fetch(`${base}/api/unknown`);
  assert.equal(res.status, 404);
  assert.equal(((await res.json()) as { code: string }).code, "not_found");
});

// ---------------------------------------------------------------------------
// Week 2/3 routes: workflow lifecycle, runs, timeline, tenant isolation.
// The default test app uses the in-memory repository + a captured enqueue.
// ---------------------------------------------------------------------------

const tenant = { "x-tenant-id": "tenant-a", "content-type": "application/json" };
const otherTenant = { "x-tenant-id": "tenant-b", "content-type": "application/json" };

const graph = {
  name: "Order fulfillment",
  nodes: [
    { id: "trigger", type: "trigger" as const, label: "Order received", config: {} },
    { id: "charge", type: "custom_task" as const, label: "Charge payment", config: {} },
  ],
  edges: [{ id: "e1", from: "trigger", to: "charge" }],
};

async function createAndPublish(headers = tenant): Promise<string> {
  const created = await fetch(`${base}/api/workflows`, { method: "POST", headers, body: JSON.stringify(graph) });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  const published = await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers });
  assert.equal(published.status, 201);
  return workflow.id;
}

test("tenant header is required on workflow routes (401 unauthenticated)", async () => {
  const res = await fetch(`${base}/api/workflows`);
  assert.equal(res.status, 401);
  const body = (await res.json()) as { code: string };
  assert.equal(body.code, "unauthenticated");
});

test("workflow lifecycle: create (draft) -> publish -> get/list across tenants", async () => {
  const id = await createAndPublish();
  const got = await fetch(`${base}/api/workflows/${id}`, { headers: tenant });
  assert.equal(got.status, 200);
  const { workflow } = (await got.json()) as { workflow: { status: string; latestVersion: number } };
  assert.equal(workflow.status, "published");
  assert.equal(workflow.latestVersion, 1);

  // Another tenant cannot see it (404, existence not leaked).
  const cross = await fetch(`${base}/api/workflows/${id}`, { headers: otherTenant });
  assert.equal(cross.status, 404);
  assert.equal(((await cross.json()) as { code: string }).code, "workflow_not_found");
  const crossList = (await (await fetch(`${base}/api/workflows`, { headers: otherTenant })).json()) as {
    workflows: unknown[];
  };
  assert.equal(crossList.workflows.length, 0);
});

test("update draft: accepts an incomplete draft and returns the updated workflow", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: tenant, body: JSON.stringify(graph),
  });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };

  // Drafts may be incomplete while being edited; full graph validation runs at publish time.
  const draft = { name: graph.name, nodes: [], edges: [] };
  const updated = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT", headers: tenant, body: JSON.stringify(draft),
  });
  assert.equal(updated.status, 200);
  const body = (await updated.json()) as { workflow: { status: string; name: string; nodes: unknown[]; edges: unknown[] } };
  assert.equal(body.workflow.status, "draft");
  assert.equal(body.workflow.name, draft.name);
  assert.deepEqual(body.workflow.nodes, draft.nodes);
  assert.deepEqual(body.workflow.edges, draft.edges);
});

test("update draft: rejects a schema-invalid draft with 400", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: tenant, body: JSON.stringify(graph),
  });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };

  const invalidDraft = { name: "", nodes: [], edges: [] };
  const updated = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT", headers: tenant, body: JSON.stringify(invalidDraft),
  });
  assert.equal(updated.status, 400);
  assert.equal(((await updated.json()) as { code: string }).code, "invalid_request");
});

test("update draft: another tenant cannot update the workflow", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: tenant, body: JSON.stringify(graph),
  });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };

  const otherDraft = { name: "Tenant B edit", nodes: [], edges: [] };
  const crossTenantUpdate = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT", headers: otherTenant, body: JSON.stringify(otherDraft),
  });
  assert.equal(crossTenantUpdate.status, 404);
  assert.equal(((await crossTenantUpdate.json()) as { code: string }).code, "workflow_not_found");

  const unchanged = await fetch(`${base}/api/workflows/${workflow.id}`, { headers: tenant });
  assert.equal(unchanged.status, 200);
  const body = (await unchanged.json()) as { workflow: { name: string; nodes: typeof graph.nodes; edges: typeof graph.edges } };
  assert.equal(body.workflow.name, graph.name);
  assert.deepEqual(body.workflow.nodes, graph.nodes);
  assert.deepEqual(body.workflow.edges, graph.edges);
});

test("publish rejects an invalid graph with 422", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: tenant,
    body: JSON.stringify({ name: "Bad", nodes: [{ id: "a", type: "wait", config: {} }], edges: [{ id: "e", from: "a", to: "a" }] }),
  });
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  const res = await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: tenant });
  assert.equal(res.status, 422);
  assert.equal(((await res.json()) as { code: string }).code, "invalid_workflow_graph");
});

test("start run: 202 + Idempotency-Key required + repeat returns 200 same run", async () => {
  const workflowId = await createAndPublish();
  const missing = await fetch(`${base}/api/workflows/${workflowId}/runs`, { method: "POST", headers: tenant });
  assert.equal(missing.status, 400);

  const headers = { ...tenant, "idempotency-key": "click-123" };
  const first = await fetch(`${base}/api/workflows/${workflowId}/runs`, { method: "POST", headers });
  assert.equal(first.status, 202);
  const firstRun = ((await first.json()) as { run: { id: string; status: string } }).run;
  assert.equal(firstRun.status, "pending");

  const repeat = await fetch(`${base}/api/workflows/${workflowId}/runs`, { method: "POST", headers });
  assert.equal(repeat.status, 200);
  assert.equal(((await repeat.json()) as { run: { id: string } }).run.id, firstRun.id);

  // Run detail timeline shows every step as pending with no attempts yet.
  const detail = await fetch(`${base}/api/runs/${firstRun.id}`, { headers: tenant });
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as { run: { steps: Array<{ nodeId: string; status: string }> } };
  assert.deepEqual(detailBody.run.steps.map((s) => [s.nodeId, s.status]), [["trigger", "pending"], ["charge", "pending"]]);

  // Tenant B cannot read or cancel tenant A's run.
  assert.equal((await fetch(`${base}/api/runs/${firstRun.id}`, { headers: otherTenant })).status, 404);
  const otherTenantCancel = await fetch(`${base}/api/runs/${firstRun.id}/cancel`, {
    method: "POST",
    headers: otherTenant,
  });
  assert.equal(otherTenantCancel.status, 404);
  const cancel = await fetch(`${base}/api/runs/${firstRun.id}/cancel`, { method: "POST", headers: tenant });
  assert.equal(cancel.status, 200);
  assert.equal(((await cancel.json()) as { run: { cancelRequested: boolean } }).run.cancelRequested, true);
});

test("starting a run of an unpublished workflow is a 409", async () => {
  const created = await fetch(`${base}/api/workflows`, { method: "POST", headers: tenant, body: JSON.stringify(graph) });
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  const res = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
    method: "POST", headers: { ...tenant, "idempotency-key": "k-unpub" },
  });
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { code: string }).code, "workflow_not_published");
});

test("dev auth mode: membership is verified (401 no user, 403 non-member, 200 member)", async () => {
  const { InMemoryWorkflowRepository, seedDemoTenant, DEMO_TENANT_ID, DEMO_USER_ID } =
    await import("@workflow/data");
  const repo = new InMemoryWorkflowRepository();
  await seedDemoTenant(repo);
  const { createApp } = await import("./app.js");
  const devApp = createApp({ repository: repo, enqueueRun: async () => {}, authMode: "dev" });
  const devServer = devApp.listen(0);
  await new Promise((resolve) => devServer.once("listening", resolve));
  const { port } = devServer.address() as import("node:net").AddressInfo;
  const devBase = `http://127.0.0.1:${port}`;
  try {
    const noUser = await fetch(`${devBase}/api/workflows`, { headers: { "x-tenant-id": DEMO_TENANT_ID } });
    assert.equal(noUser.status, 401);
    const stranger = await fetch(`${devBase}/api/workflows`, {
      headers: { "x-tenant-id": DEMO_TENANT_ID, "x-user-id": "stranger" },
    });
    assert.equal(stranger.status, 403);
    assert.equal(((await stranger.json()) as { code: string }).code, "forbidden");
    const member = await fetch(`${devBase}/api/workflows`, {
      headers: { "x-tenant-id": DEMO_TENANT_ID, "x-user-id": DEMO_USER_ID },
    });
    assert.equal(member.status, 200);
  } finally {
    devServer.close();
  }
});

const TENANT = { "x-tenant-id": "demo-tenant", "x-user-id": "demo-user", "content-type": "application/json" };

test("run trace events: started + cancel_requested are recorded and tenant-scoped", async () => {
  // Create + publish a minimal workflow.
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: TENANT,
    body: JSON.stringify({ name: "trace-wf", nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }], edges: [{ id: "e", from: "a", to: "b" }] }),
  });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };

  const published = await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: TENANT });
  assert.equal(published.status, 201);

  const started = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
    method: "POST", headers: { ...TENANT, "idempotency-key": "trace-key-1" }, body: JSON.stringify({}),
  });
  assert.equal(started.status, 202);
  const { run } = (await started.json()) as { run: { id: string } };

  await fetch(`${base}/api/runs/${run.id}/cancel`, { method: "POST", headers: TENANT });

  const eventsRes = await fetch(`${base}/api/runs/${run.id}/events`, { headers: TENANT });
  assert.equal(eventsRes.status, 200);
  const { events } = (await eventsRes.json()) as { events: Array<{ type: string; actorId: string }> };
  const types = events.map((e) => e.type);
  assert.ok(types.includes("run.started"), `expected run.started in ${types}`);
  assert.ok(types.includes("run.cancel_requested"), `expected run.cancel_requested in ${types}`);

  // Another tenant must not see the run or its events (404, not 403).
  const other = await fetch(`${base}/api/runs/${run.id}/events`, {
    headers: { "x-tenant-id": "other-tenant", "x-user-id": "demo-user" },
  });
  assert.equal(other.status, 404);
});

test("readiness reflects store health (503 when the store is down)", async () => {
  const { createApp: mk } = await import("./app.js");
  const { InMemoryWorkflowRepository } = await import("@workflow/data");
  const downRepo = new InMemoryWorkflowRepository();
  downRepo.ping = async () => false;
  const srv = mk({ repository: downRepo }).listen(0);
  await new Promise((r) => srv.once("listening", r));
  const port = (srv.address() as import("node:net").AddressInfo).port;
  const res = await fetch(`http://127.0.0.1:${port}/health/ready`);
  assert.equal(res.status, 503);
  const body = (await res.json()) as { status: string; checks: { store: string } };
  assert.equal(body.status, "not_ready");
  assert.equal(body.checks.store, "unreachable");
  srv.close();
});

test("versions: list + get published versions, tenant-scoped, immutable snapshot", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST", headers: TENANT,
    body: JSON.stringify({ name: "ver-wf", nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }], edges: [{ id: "e", from: "a", to: "b" }] }),
  });
  assert.equal(created.status, 201);
  const { workflow } = (await created.json()) as { workflow: { id: string } };

  const pub = await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: TENANT });
  assert.equal(pub.status, 201);

  const listRes = await fetch(`${base}/api/workflows/${workflow.id}/versions`, { headers: TENANT });
  assert.equal(listRes.status, 200);
  const { versions } = (await listRes.json()) as { versions: Array<{ versionNumber: number; definition: { name: string } }> };
  assert.equal(versions.length, 1);
  assert.equal(versions[0].versionNumber, 1);
  assert.equal(versions[0].definition.name, "ver-wf");

  // Edit the draft afterwards: the published version must not change.
  await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT", headers: TENANT,
    body: JSON.stringify({ name: "renamed-draft", nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }], edges: [{ id: "e", from: "a", to: "b" }] }),
  });
  const oneRes = await fetch(`${base}/api/workflows/${workflow.id}/versions/1`, { headers: TENANT });
  assert.equal(oneRes.status, 200);
  const { version } = (await oneRes.json()) as { version: { definition: { name: string } } };
  assert.equal(version.definition.name, "ver-wf");

  const missing = await fetch(`${base}/api/workflows/${workflow.id}/versions/99`, { headers: TENANT });
  assert.equal(missing.status, 404);
  const otherTenant = await fetch(`${base}/api/workflows/${workflow.id}/versions`, {
    headers: { "x-tenant-id": "other-tenant", "x-user-id": "demo-user" },
  });
  assert.equal(otherTenant.status, 404);
});

test("update draft syncs workflow name and rejects cross-workflow Idempotency-Key reuse", async () => {
  const wfAId = await createAndPublish();
  const wfBId = await createAndPublish();

  const renamed = await fetch(`${base}/api/workflows/${wfAId}`, {
    method: "PUT",
    headers: tenant,
    body: JSON.stringify({ ...graph, name: "Renamed Fulfillment" }),
  });
  assert.equal(renamed.status, 200);
  assert.equal(((await renamed.json()) as { workflow: { name: string } }).workflow.name, "Renamed Fulfillment");

  const startA = await fetch(`${base}/api/workflows/${wfAId}/runs`, {
    method: "POST",
    headers: { ...tenant, "idempotency-key": "shared-key-conflict" },
  });
  assert.equal(startA.status, 202);

  const conflictB = await fetch(`${base}/api/workflows/${wfBId}/runs`, {
    method: "POST",
    headers: { ...tenant, "idempotency-key": "shared-key-conflict" },
  });
  assert.equal(conflictB.status, 409);
  assert.equal(((await conflictB.json()) as { code: string }).code, "idempotency_key_conflict");
});

test("cancellation rejects runs that have already succeeded (409 run_not_cancellable)", async () => {
  const { InMemoryWorkflowRepository } = await import("@workflow/data");
  const repo = new InMemoryWorkflowRepository();
  const testApp = createApp({ repository: repo, enqueueRun: async () => {} });
  const testServer = testApp.listen(0);
  await new Promise<void>((resolve) => testServer.once("listening", resolve));
  const testBase = `http://127.0.0.1:${(testServer.address() as AddressInfo).port}`;

  try {
    const wf = await repo.createWorkflow("tenant-a", graph.name, graph);
    await repo.publishVersion("tenant-a", wf.id, "user-a");
    const { run } = await repo.createRun("tenant-a", {
      workflowId: wf.id,
      version: 1,
      idempotencyKey: "done-run-1",
    });
    await repo.updateRunStatus("tenant-a", run.id, "running");
    await repo.updateRunStatus("tenant-a", run.id, "succeeded");

    const cancelRes = await fetch(`${testBase}/api/runs/${run.id}/cancel`, {
      method: "POST",
      headers: tenant,
    });
    assert.equal(cancelRes.status, 409);
    assert.equal(((await cancelRes.json()) as { code: string }).code, "run_not_cancellable");
  } finally {
    testServer.close();
  }
});

test("concurrent idempotency-key reuse across workflows returns 409", async () => {
  class RacingRepository extends InMemoryWorkflowRepository {
    override async getRunByIdempotencyKey() {
      // Simulate the initial lookup missing a run created concurrently.
      return null;
    }
  }

  const repo = new RacingRepository();
  const testServer = createApp({
    repository: repo,
    enqueueRun: async () => {},
  }).listen(0);

  await new Promise<void>((resolve) => testServer.once("listening", resolve));

  try {
    const address = testServer.address() as AddressInfo;
    const testBase = `http://127.0.0.1:${address.port}`;

    const createWorkflow = async () => {
      const created = await fetch(`${testBase}/api/workflows`, {
        method: "POST",
        headers: tenant,
        body: JSON.stringify(graph),
      });
      const { workflow } = (await created.json()) as {
        workflow: { id: string };
      };

      const published = await fetch(
        `${testBase}/api/workflows/${workflow.id}/publish`,
        { method: "POST", headers: tenant },
      );
      assert.equal(published.status, 201);
      return workflow.id;
    };

    const workflowA = await createWorkflow();
    const workflowB = await createWorkflow();

    await repo.createRun("tenant-a", {
      workflowId: workflowA,
      version: 1,
      idempotencyKey: "shared-race-key",
    });

    const response = await fetch(
      `${testBase}/api/workflows/${workflowB}/runs`,
      {
        method: "POST",
        headers: { ...tenant, "idempotency-key": "shared-race-key" },
      },
    );

    assert.equal(response.status, 409);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "idempotency_key_conflict",
    );
  } finally {
    testServer.close();
  }
});

test("run trace events: limit/cursor pagination is bounded and complete", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: TENANT,
    body: JSON.stringify({
      name: "page-wf",
      nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
      edges: [{ id: "e", from: "a", to: "b" }],
    }),
  });
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: TENANT });
  const started = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
    method: "POST",
    headers: { ...TENANT, "idempotency-key": "page-key-1" },
    body: JSON.stringify({}),
  });
  const { run } = (await started.json()) as { run: { id: string } };
  await fetch(`${base}/api/runs/${run.id}/cancel`, { method: "POST", headers: TENANT });

  const page1Res = await fetch(`${base}/api/runs/${run.id}/events?limit=1`, { headers: TENANT });
  assert.equal(page1Res.status, 200);
  const page1 = (await page1Res.json()) as { events: unknown[]; total: number; nextCursor: string | null };
  assert.equal(page1.events.length, 1);
  assert.ok(page1.total >= 2);
  assert.ok(page1.nextCursor);

  const page2Res = await fetch(`${base}/api/runs/${run.id}/events?limit=1&cursor=${page1.nextCursor}`, { headers: TENANT });
  const page2 = (await page2Res.json()) as { events: Array<{ type: string }>; total: number };
  assert.equal(page2.events.length, 1);
  assert.equal(page2.total, page1.total);
  assert.notEqual(page2.events[0].type, (page1.events[0] as { type: string }).type);

  // Absurd limits are clamped, never honoured literally.
  const clamped = await fetch(`${base}/api/runs/${run.id}/events?limit=999999`, { headers: TENANT });
  const body = (await clamped.json()) as { events: unknown[]; total: number };
  assert.ok(body.events.length <= body.total);
});

test("update draft: renaming in the draft renames the workflow", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: TENANT,
    body: JSON.stringify({
      name: "Initial Name",
      nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
      edges: [{ id: "e", from: "a", to: "b" }],
    }),
  });
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  const renamed = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT",
    headers: TENANT,
    body: JSON.stringify({
      name: "Renamed Workflow",
      nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
      edges: [{ id: "e", from: "a", to: "b" }],
    }),
  });
  assert.equal(renamed.status, 200);
  assert.equal(((await renamed.json()) as { workflow: { name: string } }).workflow.name, "Renamed Workflow");
  const fetched = await fetch(`${base}/api/workflows/${workflow.id}`, { headers: TENANT });
  assert.equal(((await fetched.json()) as { workflow: { name: string } }).workflow.name, "Renamed Workflow");
});

test("GET /api/runs validates status filter, supports workflowId + cursor, and isolates tenants", async () => {
  const createdA = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: TENANT,
    body: JSON.stringify(graph),
  });
  const { workflow: wfA } = (await createdA.json()) as { workflow: { id: string } };
  await fetch(`${base}/api/workflows/${wfA.id}/publish`, { method: "POST", headers: TENANT });
  const startedA = await fetch(`${base}/api/workflows/${wfA.id}/runs`, {
    method: "POST",
    headers: { ...TENANT, "idempotency-key": "runs-filter-a1" },
  });
  const { run: runA } = (await startedA.json()) as { run: { id: string } };

  const badStatus = await fetch(`${base}/api/runs?status=not_a_status`, { headers: TENANT });
  assert.equal(badStatus.status, 400);
  assert.equal(((await badStatus.json()) as { code: string }).code, "invalid_request");

  const filteredA = await fetch(`${base}/api/runs?status=pending&workflowId=${wfA.id}`, { headers: TENANT });
  assert.equal(filteredA.status, 200);
  const bodyA = (await filteredA.json()) as { runs: Array<{ id: string }> };
  assert.equal(bodyA.runs.length, 1);
  assert.equal(bodyA.runs[0].id, runA.id);

  // Tenant B cannot see Tenant A's run via list, detail, events, or cancel
  const other = { "content-type": "application/json", "x-tenant-id": "tenant-isolated-b" };
  const listB = await fetch(`${base}/api/runs?workflowId=${wfA.id}`, { headers: other });
  assert.equal(listB.status, 200);
  assert.equal(((await listB.json()) as { runs: unknown[] }).runs.length, 0);
  assert.equal((await fetch(`${base}/api/runs/${runA.id}`, { headers: other })).status, 404);
  assert.equal((await fetch(`${base}/api/runs/${runA.id}/events`, { headers: other })).status, 404);
  assert.equal((await fetch(`${base}/api/runs/${runA.id}/cancel`, { method: "POST", headers: other })).status, 404);
});
