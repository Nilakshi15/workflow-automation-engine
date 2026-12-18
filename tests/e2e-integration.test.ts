import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import {
  DEMO_TENANT_ID,
  DEMO_USER_ID,
  InMemoryWorkflowRepository,
  seedDemoTenant,
} from "../packages/data/dist/index.js";
import { createApp } from "../apps/api/dist/app.js";
import { executeRun } from "../apps/worker/dist/orchestrator.js";
import { handlers as defaultHandlers, type HandlerRegistry } from "../apps/worker/dist/handlers.js";

let repo: InMemoryWorkflowRepository;
let server: Server;
let base = "";
let pendingJobs: Promise<unknown>[] = [];
let customRegistry: HandlerRegistry | undefined;

const headersA = {
  "content-type": "application/json",
  "x-tenant-id": DEMO_TENANT_ID,
  "x-user-id": DEMO_USER_ID,
};

const headersB = {
  "content-type": "application/json",
  "x-tenant-id": "tenant-b",
  "x-user-id": "user-b",
};

before(async () => {
  repo = new InMemoryWorkflowRepository();
  await seedDemoTenant(repo);
  await repo.createOrganization("Tenant B", "tenant-b");
  await repo.createMembership("tenant-b", "user-b", "owner");

  const app = createApp({
    repository: repo,
    authMode: "dev",
    enqueueRun: async ({ runId, tenantId }) => {
      const p = executeRun({
        repository: repo,
        runId,
        tenantId,
        registry: customRegistry,
        sleep: async () => {},
      });
      pendingJobs.push(p);
    },
  });

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await Promise.allSettled(pendingJobs);
  server.close();
});

async function drainJobs() {
  const jobs = [...pendingJobs];
  pendingJobs = [];
  await Promise.all(jobs);
}

test("E2E: draft -> validate -> publish (immutable) -> successful run -> timeline & audit events", async () => {
  // 1. Create empty draft (D3)
  const createRes = await fetch(`${base}/api/workflows`, {
    method: "POST",
    headers: headersA,
    body: JSON.stringify({ name: "Initial Draft", nodes: [], edges: [] }),
  });
  assert.equal(createRes.status, 201);
  const { workflow: created } = (await createRes.json()) as { workflow: { id: string; status: string } };
  assert.equal(created.status, "draft");

  // 2. Update draft with real DAG + layout + rename
  const graph = {
    name: "Order Fulfillment E2E",
    nodes: [
      { id: "trigger", type: "trigger", label: "Order Received", position: { x: 80, y: 120 }, config: {} },
      { id: "reserve", type: "custom_task", label: "Reserve Inventory", position: { x: 300, y: 120 }, config: { taskName: "reserve", compensationAction: "release_inventory" } },
      { id: "http_notify", type: "http_request", label: "Notify Warehouse", position: { x: 520, y: 120 }, config: { method: "POST", url: "https://example.test/notify", mockStatus: 200 } },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "reserve" },
      { id: "e2", from: "reserve", to: "http_notify" },
    ],
  };

  const validateRes = await fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(graph),
  });
  assert.equal(validateRes.status, 200);
  assert.deepEqual(await validateRes.json(), { valid: true, nodeCount: 3 });

  const updateRes = await fetch(`${base}/api/workflows/${created.id}`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify(graph),
  });
  assert.equal(updateRes.status, 200);
  const { workflow: updated } = (await updateRes.json()) as { workflow: { name: string } };
  assert.equal(updated.name, "Order Fulfillment E2E");

  // 3. Publish v1, then edit draft and confirm v1 stays immutable
  const pubRes = await fetch(`${base}/api/workflows/${created.id}/publish`, {
    method: "POST",
    headers: headersA,
  });
  assert.equal(pubRes.status, 201);

  await fetch(`${base}/api/workflows/${created.id}`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify({ ...graph, name: "Draft v2 Edited" }),
  });

  const v1Res = await fetch(`${base}/api/workflows/${created.id}/versions/1`, { headers: headersA });
  assert.equal(v1Res.status, 200);
  const { version } = (await v1Res.json()) as { version: { definition: { name: string } } };
  assert.equal(version.definition.name, "Order Fulfillment E2E");

  // 4. Start run with Idempotency-Key + repeat returns 200 same run
  const startRes = await fetch(`${base}/api/workflows/${created.id}/runs`, {
    method: "POST",
    headers: { ...headersA, "idempotency-key": "e2e-success-1" },
  });
  assert.equal(startRes.status, 202);
  const { run: startedRun } = (await startRes.json()) as { run: { id: string } };

  const repeatRes = await fetch(`${base}/api/workflows/${created.id}/runs`, {
    method: "POST",
    headers: { ...headersA, "idempotency-key": "e2e-success-1" },
  });
  assert.equal(repeatRes.status, 200);
  assert.equal(((await repeatRes.json()) as { run: { id: string } }).run.id, startedRun.id);

  await drainJobs();

  // 5. Verify run detail timeline & audit events
  const detailRes = await fetch(`${base}/api/runs/${startedRun.id}`, { headers: headersA });
  assert.equal(detailRes.status, 200);
  const { run } = (await detailRes.json()) as {
    run: {
      status: string;
      startedAt: string | null;
      finishedAt: string | null;
      steps: Array<{ nodeId: string; label: string; status: string; attempts: Array<{ kind: string; status: string; attempt: number }> }>;
    };
  };
  assert.equal(run.status, "succeeded");
  assert.ok(run.startedAt);
  assert.ok(run.finishedAt);
  assert.deepEqual(
    run.steps.map((s) => [s.nodeId, s.status, s.attempts.length]),
    [
      ["trigger", "succeeded", 1],
      ["reserve", "succeeded", 1],
      ["http_notify", "succeeded", 1],
    ],
  );

  const eventsRes = await fetch(`${base}/api/runs/${startedRun.id}/events`, { headers: headersA });
  assert.equal(eventsRes.status, 200);
  const { events } = (await eventsRes.json()) as { events: Array<{ type: string }> };
  assert.ok(events.some((e) => e.type === "run.started"));
  assert.ok(events.some((e) => e.type === "run.execution_started"));
  assert.ok(events.some((e) => e.type === "run.succeeded"));

  // 6. Cross-tenant isolation: tenant B cannot read workflow, version, run, or events
  assert.equal((await fetch(`${base}/api/workflows/${created.id}`, { headers: headersB })).status, 404);
  assert.equal((await fetch(`${base}/api/workflows/${created.id}/versions/1`, { headers: headersB })).status, 404);
  assert.equal((await fetch(`${base}/api/runs/${startedRun.id}`, { headers: headersB })).status, 404);
  assert.equal((await fetch(`${base}/api/runs/${startedRun.id}/events`, { headers: headersB })).status, 404);
});

test("E2E: transient failure retries with bounded attempts and succeeds", async () => {
  let callCount = 0;
  customRegistry = {
    ...defaultHandlers,
    custom_task: {
      execute: async () => {
        callCount++;
        if (callCount < 3) throw new Error(`Transient error #${callCount}`);
        return { output: { ok: true } };
      },
      compensate: async () => ({ output: { undone: true } }),
    },
  };

  try {
    const wfRes = await fetch(`${base}/api/workflows`, {
      method: "POST",
      headers: headersA,
      body: JSON.stringify({
        name: "Transient Retry E2E",
        nodes: [
          { id: "start", type: "trigger", label: "Start", config: {} },
          { id: "flaky", type: "custom_task", label: "Flaky Step", config: { taskName: "flaky" } },
        ],
        edges: [{ id: "e1", from: "start", to: "flaky" }],
      }),
    });
    const { workflow } = (await wfRes.json()) as { workflow: { id: string } };
    await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: headersA });

    const runRes = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
      method: "POST",
      headers: { ...headersA, "idempotency-key": "e2e-retry-1" },
    });
    const { run: createdRun } = (await runRes.json()) as { run: { id: string } };
    await drainJobs();

    const detail = (await (await fetch(`${base}/api/runs/${createdRun.id}`, { headers: headersA })).json()) as {
      run: {
        status: string;
        steps: Array<{
          nodeId: string;
          status: string;
          attempts: Array<{ attempt: number; kind: string; status: string; error: { message: string } | null }>;
        }>;
      };
    };

    assert.equal(detail.run.status, "succeeded");
    const flakyStep = detail.run.steps.find((s) => s.nodeId === "flaky")!;
    assert.equal(flakyStep.status, "succeeded");
    assert.deepEqual(
      flakyStep.attempts.map((a) => [a.attempt, a.kind, a.status]),
      [
        [1, "execute", "failed"],
        [2, "execute", "failed"],
        [3, "execute", "succeeded"],
      ],
    );
  } finally {
    customRegistry = undefined;
  }
});

test("E2E: deliberate failure exhausts retries and triggers reverse-order compensation", async () => {
  const compOrder: string[] = [];
  customRegistry = {
    ...defaultHandlers,
    custom_task: {
      execute: defaultHandlers.custom_task!.execute,
      compensate: async (ctx) => {
        compOrder.push(ctx.stepId);
        return defaultHandlers.custom_task!.compensate!(ctx);
      },
    },
  };

  try {
    const wfRes = await fetch(`${base}/api/workflows`, {
      method: "POST",
      headers: headersA,
      body: JSON.stringify({
        name: "Compensation E2E",
        nodes: [
          { id: "trigger", type: "trigger", label: "Order Received", config: {} },
          { id: "reserve", type: "custom_task", label: "Reserve Inventory", config: { taskName: "reserve", compensationAction: "release_stock" } },
          { id: "charge", type: "custom_task", label: "Charge Payment", config: { taskName: "charge", compensationAction: "refund_payment" } },
          { id: "ship", type: "custom_task", label: "Create Shipment", config: { taskName: "ship", shouldFail: true, failureMessage: "Carrier API unavailable" } },
        ],
        edges: [
          { id: "e1", from: "trigger", to: "reserve" },
          { id: "e2", from: "reserve", to: "charge" },
          { id: "e3", from: "charge", to: "ship" },
        ],
      }),
    });
    const { workflow } = (await wfRes.json()) as { workflow: { id: string } };
    await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: headersA });

    const runRes = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
      method: "POST",
      headers: { ...headersA, "idempotency-key": "e2e-comp-1" },
    });
    const { run: createdRun } = (await runRes.json()) as { run: { id: string } };
    await drainJobs();

    assert.deepEqual(compOrder, ["charge", "reserve"]);

    const detail = (await (await fetch(`${base}/api/runs/${createdRun.id}`, { headers: headersA })).json()) as {
      run: {
        status: string;
        finishedAt: string | null;
        error: { message: string } | null;
        steps: Array<{
          nodeId: string;
          status: string;
          attempts: Array<{ attempt: number; kind: string; status: string }>;
        }>;
      };
    };

    assert.equal(detail.run.status, "compensated");
    assert.ok(detail.run.finishedAt);
    assert.equal(detail.run.error?.message, "Carrier API unavailable");

    const byId = new Map(detail.run.steps.map((s) => [s.nodeId, s]));
    assert.equal(byId.get("reserve")?.status, "compensated");
    assert.equal(byId.get("charge")?.status, "compensated");
    assert.equal(byId.get("ship")?.status, "failed");
    assert.equal(byId.get("ship")?.attempts.filter((a) => a.kind === "execute").length, 3);
    assert.deepEqual(
      byId.get("charge")?.attempts.map((a) => [a.kind, a.status]),
      [
        ["execute", "succeeded"],
        ["compensate", "succeeded"],
      ],
    );

    const eventsRes = await fetch(`${base}/api/runs/${createdRun.id}/events`, { headers: headersA });
    const { events } = (await eventsRes.json()) as { events: Array<{ type: string }> };
    assert.ok(events.some((e) => e.type === "run.compensated"));
  } finally {
    customRegistry = undefined;
  }
});

test("E2E: cooperative cancellation stops a multi-step run at the next boundary", async () => {
  let releaseFirstStep!: () => void;
  const firstStepEntered = new Promise<void>((resolve) => {
    customRegistry = {
      ...defaultHandlers,
      custom_task: {
        execute: async (ctx) => {
          if (ctx.stepId === "step_one") {
            resolve();
            await new Promise<void>((done) => {
              releaseFirstStep = done;
            });
          }
          return { output: { ok: true } };
        },
      },
    };
  });

  try {
    const wfRes = await fetch(`${base}/api/workflows`, {
      method: "POST",
      headers: headersA,
      body: JSON.stringify({
        name: "Cancellation E2E",
        nodes: [
          { id: "trigger", type: "trigger", label: "Start", config: {} },
          { id: "step_one", type: "custom_task", label: "Step One", config: { taskName: "one" } },
          { id: "step_two", type: "custom_task", label: "Step Two", config: { taskName: "two" } },
        ],
        edges: [
          { id: "e1", from: "trigger", to: "step_one" },
          { id: "e2", from: "step_one", to: "step_two" },
        ],
      }),
    });
    const { workflow } = (await wfRes.json()) as { workflow: { id: string } };
    await fetch(`${base}/api/workflows/${workflow.id}/publish`, { method: "POST", headers: headersA });

    const runRes = await fetch(`${base}/api/workflows/${workflow.id}/runs`, {
      method: "POST",
      headers: { ...headersA, "idempotency-key": "e2e-cancel-1" },
    });
    assert.equal(runRes.status, 202);
    const { run: createdRun } = (await runRes.json()) as { run: { id: string } };

    await firstStepEntered;
    const cancelRes = await fetch(`${base}/api/runs/${createdRun.id}/cancel`, {
      method: "POST",
      headers: headersA,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(((await cancelRes.json()) as { run: { cancelRequested: boolean } }).run.cancelRequested, true);

    releaseFirstStep();
    await drainJobs();

    const detail = (await (await fetch(`${base}/api/runs/${createdRun.id}`, { headers: headersA })).json()) as {
      run: {
        status: string;
        cancelRequested: boolean;
        steps: Array<{ nodeId: string; status: string }>;
      };
    };
    assert.equal(detail.run.status, "cancelled");
    assert.equal(detail.run.cancelRequested, true);
    const byId = new Map(detail.run.steps.map((s) => [s.nodeId, s.status]));
    assert.equal(byId.get("step_one"), "succeeded");
    assert.equal(byId.get("step_two"), "pending");

    const eventsRes = await fetch(`${base}/api/runs/${createdRun.id}/events`, { headers: headersA });
    const { events } = (await eventsRes.json()) as { events: Array<{ type: string }> };
    assert.ok(events.some((e) => e.type === "run.cancel_requested"));
    assert.ok(events.some((e) => e.type === "run.cancelled"));
  } finally {
    customRegistry = undefined;
  }
});
