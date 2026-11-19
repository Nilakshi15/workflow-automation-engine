/**
 * Tenant-isolation review (Member 4, Week 4).
 *
 * The data layer's core promise: a tenant can never read, list, mutate,
 * publish, run, or cancel another tenant's resources — every attempt
 * behaves as if the resource does not exist (null / empty / rejected).
 * This suite proves that for every tenant-scoped repository method,
 * against the in-memory implementation (the Mongo implementation keys
 * every query by tenantId the same way; see mongo.test.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InMemoryWorkflowRepository } from "./memory.js";

const A = "tenant-a";
const B = "tenant-b";

const definition = {
  name: "isolation-wf",
  nodes: [
    { id: "start", type: "trigger" as const, config: {} },
    { id: "work", type: "custom_task" as const, config: {} },
  ],
  edges: [{ id: "e1", from: "start", to: "work" }],
};

async function seed() {
  const repo = new InMemoryWorkflowRepository();
  const workflow = await repo.createWorkflow(A, definition.name, definition);
  await repo.publishVersion(A, workflow.id, "user-a");
  const { run } = await repo.createRun(A, {
    workflowId: workflow.id,
    version: 1,
    idempotencyKey: "iso-key-1",
  });
  await repo.recordStepStatus(A, run.id, "work", "custom_task", "running");
  await repo.recordAuditEvent(A, { actorId: "user-a", type: "run.started", subjectId: run.id });
  return { repo, workflowId: workflow.id, runId: run.id };
}

describe("tenant isolation", () => {
  it("hides another tenant's workflow (get/list)", async () => {
    const { repo, workflowId } = await seed();
    assert.equal(await repo.getWorkflow(B, workflowId), null);
    assert.equal((await repo.listWorkflows(B)).length, 0);
    assert.equal((await repo.listWorkflows(A)).length, 1);
  });

  it("hides versions and blocks cross-tenant publish", async () => {
    const { repo, workflowId } = await seed();
    assert.equal(await repo.getVersion(B, workflowId, 1), null);
    assert.equal((await repo.listVersions(B, workflowId)).length, 0);
    assert.equal(await repo.publishVersion(B, workflowId, "user-b"), null);
    // Tenant A's version counter must be untouched by the attempt.
    assert.equal((await repo.listVersions(A, workflowId)).length, 1);
  });

  it("hides runs and blocks cross-tenant mutation/cancellation", async () => {
    const { repo, runId } = await seed();
    assert.equal(await repo.getRun(B, runId), null);
    assert.equal((await repo.listRuns(B)).length, 0);
    assert.equal(await repo.updateRunStatus(B, runId, "running"), null);
    assert.equal(await repo.requestRunCancellation(B, runId), null);
    const own = await repo.getRun(A, runId);
    assert.equal(own?.status, "pending");
    assert.equal(own?.cancelRequested, false);
  });

  it("rejects starting a run for another tenant's workflow", async () => {
    const { repo, workflowId } = await seed();
    await assert.rejects(
      () => repo.createRun(B, { workflowId, version: 1, idempotencyKey: "iso-key-2" }),
      /not found for this tenant/i,
    );
    assert.equal((await repo.listRuns(B)).length, 0);
  });

  it("scopes idempotency per tenant (same key, different tenant = new run)", async () => {
    const { repo } = await seed();
    const own = await repo.createWorkflow(B, definition.name, definition);
    await repo.publishVersion(B, own.id, "user-b");
    const first = await repo.createRun(B, { workflowId: own.id, version: 1, idempotencyKey: "iso-key-1" });
    assert.equal(first.created, true); // not tenant A's run, despite the same key
    const repeat = await repo.createRun(B, { workflowId: own.id, version: 1, idempotencyKey: "iso-key-1" });
    assert.equal(repeat.created, false);
    assert.equal(repeat.run.id, first.run.id);
  });

  it("hides step states, attempts, and audit events", async () => {
    const { repo, runId } = await seed();
    assert.equal((await repo.listStepStates(B, runId)).length, 0);
    assert.equal((await repo.listStepAttempts(B, runId)).length, 0);
    assert.equal((await repo.listAuditEvents(B, runId)).length, 0);
    assert.equal((await repo.listAuditEvents(A, runId)).length, 1);
  });

  it("scopes memberships per tenant", async () => {
    const { repo } = await seed();
    await repo.createOrganization("A", A);
    await repo.createOrganization("B", B);
    await repo.createMembership(A, "user-a", "owner");
    assert.equal(await repo.getMembership(B, "user-a"), null);
    assert.equal((await repo.getMembership(A, "user-a"))?.role, "owner");
    assert.equal((await repo.listMemberships(B)).length, 0);
  });
});
