import { InMemoryWorkflowRepository } from "@workflow/data";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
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

// ---------------------------------------------------------------------------
// Week 2/3 routes: workflow lifecycle, runs, timeline, tenant isolation.
// The default test app uses the in-memory repository + a captured enqueue.
// ---------------------------------------------------------------------------

const tenant = { "x-tenant-id": "tenant-a", "content-type": "application/json" };
const otherTenant = { "x-tenant-id": "tenant-b", "content-type": "application/json" };

const graph = {
  name: "Order fulfillment",
  nodes: [
    { id: "trigger", type: "trigger", label: "Order received", config: {} },
    { id: "charge", type: "custom_task", label: "Charge payment", config: {} },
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

  const cancel = await fetch(`${base}/api/runs/${firstRun.id}/cancel`, {
    method: "POST",
    headers: tenant,
  });
  assert.equal(cancel.status, 200);
  assert.equal(((await cancel.json()) as { run: { cancelRequested: boolean } }).run.cancelRequested, true);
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

  await new Promise((resolve) => testServer.once("listening", resolve));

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
    await new Promise<void>((resolve, reject) =>
      testServer.close((error) => (error ? reject(error) : resolve())),
    );
  }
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

// Additional API regression tests from Member 2.
test("invalid JSON body -> 400", async () => {
  const res = await fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid-json",
  });

  assert.equal(res.status, 400);
});

test("unknown API route -> 404", async () => {
  const res = await fetch(`${base}/api/unknown`);
  assert.equal(res.status, 404);
});
test("draft update: updates an existing workflow", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: tenant,
    body: JSON.stringify(graph),
  });

  assert.equal(created.status, 201);

  const { workflow } = (await created.json()) as {
    workflow: { id: string };
  };

  const updatedGraph = {
  ...graph,
  nodes: [
    graph.nodes[0],
    {
      ...graph.nodes[1],
      label: "Payment processed",
    },
  ],
};
  const updated = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT",
    headers: tenant,
    body: JSON.stringify(updatedGraph),
  });

  assert.equal(updated.status, 200);

 const body = (await updated.json()) as {
  workflow: { nodes: Array<{ id: string; label: string }> };
};

assert.equal(
  body.workflow.nodes.find((node) => node.id === "charge")?.label,
  "Payment processed",
);
});
test("draft update: rejects invalid workflow data", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: tenant,
    body: JSON.stringify(graph),
  });

  assert.equal(created.status, 201);

  const { workflow } = (await created.json()) as {
    workflow: { id: string };
  };

  const updated = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT",
    headers: tenant,
    body: JSON.stringify({
      name: "",
      nodes: [],
      edges: [],
    }),
  });

  assert.equal(updated.status, 400);

 const body = (await updated.json()) as { code: string };
assert.equal(body.code, "invalid_request");
});
test("draft update: prevents another tenant from updating a workflow", async () => {
  const created = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: tenant,
    body: JSON.stringify(graph),
  });

  assert.equal(created.status, 201);

  const { workflow } = (await created.json()) as {
    workflow: { id: string };
  };

  const updated = await fetch(`${base}/api/workflows/${workflow.id}`, {
    method: "PUT",
    headers: otherTenant,
    body: JSON.stringify({
      ...graph,
      name: "Unauthorized update",
    }),
  });

  assert.equal(updated.status, 404);

 const body = (await updated.json()) as { code: string };
assert.equal(body.code, "workflow_not_found");
});

test("cancellation rejects runs that have already succeeded", async () => {
  const { InMemoryWorkflowRepository } = await import("@workflow/data");
  const repo = new InMemoryWorkflowRepository();

  const testApp = createApp({
    repository: repo,
    enqueueRun: async () => {},
  });

  const testServer = testApp.listen(0);

  await new Promise<void>((resolve) => {
    testServer.once("listening", resolve);
  });

  const testBase = `http://127.0.0.1:${(testServer.address() as AddressInfo).port}`;

  try {
    // Create a workflow.
    const created = await fetch(`${testBase}/api/workflows`, {
      method: "POST",
      headers: tenant,
      body: JSON.stringify(graph),
    });

    assert.equal(created.status, 201);

    const { workflow } = (await created.json()) as {
      workflow: { id: string };
    };

    // Publish the workflow.
    const published = await fetch(
      `${testBase}/api/workflows/${workflow.id}/publish`,
      {
        method: "POST",
        headers: tenant,
      },
    );

    assert.equal(published.status, 201);

    // Create a run directly in the repository.
    const { run } = await repo.createRun("tenant-a", {
      workflowId: workflow.id,
      version: 1,
      idempotencyKey: "terminal-cancellation-test",
    });

    // Change its status to succeeded.
    await repo.updateRunStatus("tenant-a", run.id, "succeeded");

    // Attempt to cancel the completed run.
    const response = await fetch(
      `${testBase}/api/runs/${run.id}/cancel`,
      {
        method: "POST",
        headers: tenant,
      },
    );

    assert.equal(response.status, 409);
  } finally {
    await new Promise<void>((resolve, reject) => {
      testServer.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});
