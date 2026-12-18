/**
 * Week 3 demo scenarios, executable (Member 3).
 *
 * The Week 3 review asks to demo one success, one retry, and one
 * compensated failure. These tests run exactly those three scenarios
 * through the real handler registry (wait / http_request / deliberate
 * failure) so the demo can never silently break:
 *
 *  1. Success — trigger -> wait -> http_request(200) succeeds.
 *  2. Retry — a step that fails once then succeeds finishes the run.
 *  3. Compensated failure — the deliberate-failure step exhausts its
 *     retries and the already-completed HTTP step is compensated.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkflowDefinition } from "@workflow/shared";
import { InMemoryWorkflowRepository, type WorkflowRepository } from "@workflow/data";
import { executeRun } from "./orchestrator.js";
import { handlers as realHandlers, type HandlerRegistry } from "./handlers.js";

const TENANT = "tenant-a";
const noSleep = async () => {};

async function createRun(repo: WorkflowRepository, definition: WorkflowDefinition, key: string): Promise<string> {
  const workflow = await repo.createWorkflow(TENANT, definition.name, definition);
  await repo.publishVersion(TENANT, workflow.id, "user-1");
  const { run } = await repo.createRun(TENANT, { workflowId: workflow.id, version: 1, idempotencyKey: key });
  return run.id;
}

test("demo 1 (success): wait + HTTP mock run succeeds end to end", async () => {
  const repo = new InMemoryWorkflowRepository();
  const def: WorkflowDefinition = {
    name: "Demo success",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "pause", type: "wait", config: { durationMs: 5 } },
      { id: "call", type: "http_request", config: { url: "https://example.test/pay", mockStatus: 200 } },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "pause" },
      { id: "e2", from: "pause", to: "call" },
    ],
  };
  const runId = await createRun(repo, def, "demo-1");
  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry: realHandlers, sleep: noSleep });
  assert.equal(outcome, "succeeded");
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.deepEqual([...states.values()], ["succeeded", "succeeded", "succeeded"]);
});

test("demo 2 (retry): a step failing once then succeeding finishes the run", async () => {
  const repo = new InMemoryWorkflowRepository();
  const def: WorkflowDefinition = {
    name: "Demo retry",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "flaky", type: "custom_task", config: {} },
    ],
    edges: [{ id: "e1", from: "trigger", to: "flaky" }],
  };
  const runId = await createRun(repo, def, "demo-2");
  let calls = 0;
  const registry: HandlerRegistry = {
    ...realHandlers,
    custom_task: {
      execute: async () => {
        calls++;
        if (calls === 1) throw new Error("transient downstream error");
        return { output: { completed: true } };
      },
    },
  };
  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(outcome, "succeeded");
  assert.equal(calls, 2);
  const attempts = (await repo.listStepAttempts(TENANT, runId)).filter((a) => a.stepId === "flaky");
  assert.deepEqual(attempts.map((a) => a.status), ["failed", "succeeded"]);
});

test("demo 3 (compensated failure): deliberate failure retries out, prior HTTP step is compensated", async () => {
  const repo = new InMemoryWorkflowRepository();
  const def: WorkflowDefinition = {
    name: "Demo compensation",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "call", type: "http_request", config: { url: "https://example.test/charge", mockStatus: 200 } },
      { id: "boom", type: "custom_task", config: { shouldFail: true } },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "call" },
      { id: "e2", from: "call", to: "boom" },
    ],
  };
  const runId = await createRun(repo, def, "demo-3");
  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT, registry: realHandlers, sleep: noSleep,
    retryPolicy: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 2 },
  });
  assert.equal(outcome, "compensated");
  const attempts = await repo.listStepAttempts(TENANT, runId);
  assert.equal(attempts.filter((a) => a.stepId === "boom" && a.kind === "execute").length, 2); // retried, then exhausted
  const comp = attempts.filter((a) => a.kind === "compensate");
  assert.equal(comp.length, 1);
  assert.equal(comp[0].stepId, "call"); // the HTTP side effect was undone
  assert.equal(comp[0].status, "succeeded");
  assert.equal((await repo.getRun(TENANT, runId))?.status, "compensated");
});
