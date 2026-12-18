/**
 * Tenant-isolation review.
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

  it("rejects cross-tenant draft updates, heartbeats, step statuses, and attempt writes", async () => {
    const { repo, workflowId, runId } = await seed();

    // Tenant B cannot overwrite Tenant A's draft
    assert.equal(
      await repo.updateDraft(B, workflowId, { ...definition, name: "hijacked" }),
      null,
    );
    assert.equal((await repo.getWorkflow(A, workflowId))?.name, "isolation-wf");

    // Tenant B cannot heartbeat Tenant A's run
    const beforeTouch = (await repo.getRun(A, runId))!.updatedAt.getTime();
    await new Promise((r) => setTimeout(r, 10));
    await repo.touchRun(B, runId);
    assert.equal((await repo.getRun(A, runId))!.updatedAt.getTime(), beforeTouch);

    // Tenant B cannot record step statuses or step attempts on Tenant A's run
    assert.equal(await repo.recordStepStatus(B, runId, "work", "custom_task", "succeeded"), null);
    assert.equal(
      await repo.upsertStepAttempt(B, runId, "work", 1, { kind: "execute", status: "succeeded" }),
      null,
    );
    assert.equal(
      await repo.upsertStepAttempt(B, runId, "work", 1, { kind: "compensate", status: "succeeded" }),
      null,
    );

    const aStates = await repo.listStepStates(A, runId);
    assert.equal(aStates.length, 1);
    assert.equal(aStates[0].status, "running");
    assert.equal((await repo.listStepAttempts(A, runId)).length, 0);
  });

  it("scopes listRuns filters and unfiltered listAuditEvents per tenant", async () => {
    const { repo, workflowId, runId } = await seed();
    const wfB = await repo.createWorkflow(B, "tenant-b-wf", definition);
    await repo.publishVersion(B, wfB.id, "user-b");
    const { run: runB } = await repo.createRun(B, {
      workflowId: wfB.id,
      version: 1,
      idempotencyKey: "iso-b-1",
    });
    await repo.recordAuditEvent(B, { actorId: "user-b", type: "run.started", subjectId: runB.id });

    // Filtering by Tenant A's workflowId under Tenant B returns 0 runs
    assert.equal((await repo.listRuns(B, { workflowId })).length, 0);
    assert.equal((await repo.listRuns(B, { status: "pending" })).length, 1);
    assert.equal((await repo.listRuns(B, { status: "pending", workflowId: wfB.id }))[0].id, runB.id);
    assert.equal((await repo.listRuns(A, { workflowId }))[0].id, runId);

    // Unfiltered audit events never leak across tenants
    const aEvents = await repo.listAuditEvents(A);
    const bEvents = await repo.listAuditEvents(B);
    assert.equal(aEvents.length, 1);
    assert.equal(aEvents[0].subjectId, runId);
    assert.equal(bEvents.length, 1);
    assert.equal(bEvents[0].subjectId, runB.id);
  });

  it("seedDemoData is idempotent and isolated from other tenants", async () => {
    const { seedDemoData, DEMO_TENANT_ID } = await import("./seed.js");
    const repo = new InMemoryWorkflowRepository();

    const first = await seedDemoData(repo);
    assert.equal(first.workflowsCreated, 4);
    assert.equal(first.runsCreated, 3);
    assert.equal(first.totalWorkflows, 4);
    assert.equal(first.totalRuns, 3);

    // Running seedDemoData again creates zero duplicates
    const second = await seedDemoData(repo);
    assert.equal(second.workflowsCreated, 0);
    assert.equal(second.runsCreated, 0);
    assert.equal(second.totalWorkflows, 4);
    assert.equal(second.totalRuns, 3);

    // Another tenant sees none of the seeded workflows, runs, or audit events
    assert.equal((await repo.listWorkflows(B)).length, 0);
    assert.equal((await repo.listRuns(B)).length, 0);
    assert.equal((await repo.listAuditEvents(B)).length, 0);

    // Seeded compensation run preserves full step attempts and audit trail
    const runs = await repo.listRuns(DEMO_TENANT_ID, { status: "compensated" });
    assert.equal(runs.length, 1);
    const attempts = await repo.listStepAttempts(DEMO_TENANT_ID, runs[0].id);
    assert.ok(attempts.some((a) => a.kind === "compensate" && a.status === "succeeded"));
    assert.ok((await repo.listAuditEvents(DEMO_TENANT_ID, runs[0].id)).some((e) => e.type === "run.compensated"));
  });
});
