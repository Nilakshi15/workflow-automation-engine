import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkflowDefinition } from "@workflow/shared";
import { InMemoryWorkflowRepository } from "./memory.js";

const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";

const definition = (name = "Order fulfillment"): WorkflowDefinition => ({
  name,
  nodes: [
    { id: "trigger", type: "trigger", config: {} },
    { id: "charge", type: "custom_task", config: {} },
  ],
  edges: [{ id: "e1", from: "trigger", to: "charge" }],
});

async function workflowWithVersion(repo: InMemoryWorkflowRepository, tenantId: string) {
  const workflow = await repo.createWorkflow(tenantId, "Orders", definition());
  const version = await repo.publishVersion(tenantId, workflow.id, "user-1");
  assert.ok(version);
  return { workflow, version };
}

test("tenant isolation: tenant B cannot read, update, publish, or run tenant A's workflow", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);

  assert.equal(await repo.getWorkflow(TENANT_B, workflow.id), null);
  assert.deepEqual(await repo.listWorkflows(TENANT_B), []);
  assert.equal(await repo.updateDraft(TENANT_B, workflow.id, definition("Hijacked")), null);
  assert.equal(await repo.publishVersion(TENANT_B, workflow.id, "attacker"), null);
  assert.equal(await repo.getVersion(TENANT_B, workflow.id, 1), null);
  await assert.rejects(
    () => repo.createRun(TENANT_B, { workflowId: workflow.id, version: 1, idempotencyKey: "k-x" }),
    /not found/,
  );

  // Tenant A's data is untouched by all of the above.
  const mine = await repo.getWorkflow(TENANT_A, workflow.id);
  assert.equal(mine?.name, "Orders");
  assert.equal(mine?.latestVersion, 1);
});

test("published versions are immutable and version numbers increment uniquely", async () => {
  const repo = new InMemoryWorkflowRepository();
  const workflow = await repo.createWorkflow(TENANT_A, "Orders", definition("v1 draft"));

  const v1 = await repo.publishVersion(TENANT_A, workflow.id, "user-1");
  assert.equal(v1?.version, 1);

  // Editing the draft after publishing must not change the frozen version.
  await repo.updateDraft(TENANT_A, workflow.id, definition("v2 draft"));
  const frozen = await repo.getVersion(TENANT_A, workflow.id, 1);
  assert.equal(frozen?.definition.name, "v1 draft");

  const v2 = await repo.publishVersion(TENANT_A, workflow.id, "user-1");
  assert.equal(v2?.version, 2);
  assert.equal(v2?.definition.name, "v2 draft");
  assert.deepEqual((await repo.listVersions(TENANT_A, workflow.id)).map((v) => v.version), [1, 2]);
});

test("returned documents are copies: mutating one cannot corrupt a stored version", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { version } = await workflowWithVersion(repo, TENANT_A);
  version.definition.name = "mutated outside";
  const stored = await repo.getVersion(TENANT_A, version.workflowId, 1);
  assert.equal(stored?.definition.name, "Order fulfillment");
});

test("run creation is idempotent per tenant + idempotency key", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const input = { workflowId: workflow.id, version: 1, idempotencyKey: "checkout-123" };

  const first = await repo.createRun(TENANT_A, input);
  const second = await repo.createRun(TENANT_A, input);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.run.id, first.run.id);
  assert.equal((await repo.listRuns(TENANT_A)).length, 1);

  // The same key under another tenant is a different run namespace.
  const { workflow: other } = await workflowWithVersion(repo, TENANT_B);
  const otherRun = await repo.createRun(TENANT_B, { ...input, workflowId: other.id });
  assert.notEqual(otherRun.run.id, first.run.id);
});

test("duplicate step deliveries update one attempt (runId + stepId + attempt)", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const { run } = await repo.createRun(TENANT_A, {
    workflowId: workflow.id, version: 1, idempotencyKey: "k-1",
  });

  await repo.upsertStepAttempt(TENANT_A, run.id, "charge", 1, { kind: "execute", status: "running" });
  const updated = await repo.upsertStepAttempt(TENANT_A, run.id, "charge", 1, {
    kind: "execute", status: "succeeded", output: { receipt: "r-1" },
  });
  const attempts = await repo.listStepAttempts(TENANT_A, run.id);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].id, updated?.id);
  assert.equal(attempts[0].status, "succeeded");

  // A retry is a new attempt number, and tenant B sees nothing of this run.
  await repo.upsertStepAttempt(TENANT_A, run.id, "charge", 2, { kind: "execute", status: "running" });
  assert.equal((await repo.listStepAttempts(TENANT_A, run.id)).length, 2);
  assert.deepEqual(await repo.listStepAttempts(TENANT_B, run.id), []);
  assert.equal(await repo.upsertStepAttempt(TENANT_B, run.id, "charge", 1, { kind: "execute", status: "running" }), null);
});

test("run status updates and audit events stay tenant-scoped", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const { run } = await repo.createRun(TENANT_A, {
    workflowId: workflow.id, version: 1, idempotencyKey: "k-2",
  });

  assert.equal(await repo.updateRunStatus(TENANT_B, run.id, "running"), null);
  const running = await repo.updateRunStatus(TENANT_A, run.id, "running");
  assert.equal(running?.status, "running");
  assert.ok(running?.startedAt);

  await repo.recordAuditEvent(TENANT_A, {
    actorId: "user-1", type: "run.started", subjectId: run.id, payload: { version: 1 },
  });
  assert.equal((await repo.listAuditEvents(TENANT_A, run.id)).length, 1);
  assert.deepEqual(await repo.listAuditEvents(TENANT_B, run.id), []);
});

test("invalid definitions are rejected on write", async () => {
  const repo = new InMemoryWorkflowRepository();
  await assert.rejects(
    () => repo.createWorkflow(TENANT_A, "Bad", { name: "", nodes: [], edges: [] }),
    /Invalid workflow (definition|draft)/,
  );
});

test("attempts separate execute and compensate kinds (contract 5.4)", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const { run } = await repo.createRun(TENANT_A, { workflowId: workflow.id, version: 1, idempotencyKey: "k-comp" });
  assert.equal(run.cancelRequested, false);
  assert.equal(run.error, null);

  await repo.upsertStepAttempt(TENANT_A, run.id, "charge", 1, { kind: "execute", status: "succeeded" });
  const comp = await repo.upsertStepAttempt(TENANT_A, run.id, "charge", 1, {
    kind: "compensate", status: "succeeded", output: { compensated: true },
  });
  assert.equal(comp?.kind, "compensate");
  assert.equal((await repo.listStepAttempts(TENANT_A, run.id)).length, 2);
});

test("step states and cancellation requests persist per tenant", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const { run } = await repo.createRun(TENANT_A, { workflowId: workflow.id, version: 1, idempotencyKey: "k-state" });

  await repo.recordStepStatus(TENANT_A, run.id, "charge", "custom_task", "succeeded", "Charge payment");
  await repo.recordStepStatus(TENANT_A, run.id, "charge", "custom_task", "compensated", "Charge payment");
  const states = await repo.listStepStates(TENANT_A, run.id);
  assert.equal(states.length, 1);
  assert.equal(states[0].status, "compensated");
  assert.deepEqual(await repo.listStepStates(TENANT_B, run.id), []);
  assert.equal(await repo.recordStepStatus(TENANT_B, run.id, "x", "wait", "running"), null);

  assert.equal(await repo.requestRunCancellation(TENANT_B, run.id), null);
  const requested = await repo.requestRunCancellation(TENANT_A, run.id);
  assert.equal(requested?.cancelRequested, true);
  // Status only becomes cancelled when the worker stops at a safe point.
  assert.equal(requested?.status, "pending");
});

test("organizations, memberships, and demo tenant seeding", async () => {
  const { seedDemoTenant, DEMO_TENANT_ID, DEMO_USER_ID } = await import("./seed.js");
  const repo = new InMemoryWorkflowRepository();
  await seedDemoTenant(repo);
  await seedDemoTenant(repo); // idempotent
  assert.equal((await repo.getOrganization(DEMO_TENANT_ID))?.name, "Demo Organization");
  const membership = await repo.getMembership(DEMO_TENANT_ID, DEMO_USER_ID);
  assert.equal(membership?.role, "owner");
  assert.equal((await repo.listMemberships(DEMO_TENANT_ID)).length, 1);
  assert.equal(await repo.getMembership(DEMO_TENANT_ID, "stranger"), null);
  assert.equal(await repo.getMembership("other-tenant", DEMO_USER_ID), null);
});

test("touchRun refreshes updatedAt (heartbeat) and is tenant-scoped", async () => {
  const repo = new InMemoryWorkflowRepository();
  const { workflow } = await workflowWithVersion(repo, TENANT_A);
  const { run } = await repo.createRun(TENANT_A, { workflowId: workflow.id, version: 1, idempotencyKey: "hb-1" });

  const before = (await repo.getRun(TENANT_A, run.id))!.updatedAt.getTime();
  await new Promise((r) => setTimeout(r, 10));
  // Another tenant's heartbeat must not touch this run.
  await repo.touchRun(TENANT_B, run.id);
  const afterWrongTenant = (await repo.getRun(TENANT_A, run.id))!.updatedAt.getTime();
  assert.equal(afterWrongTenant, before);

  await repo.touchRun(TENANT_A, run.id);
  const after = (await repo.getRun(TENANT_A, run.id))!.updatedAt.getTime();
  assert.ok(after > before, `heartbeat should refresh updatedAt (${after} > ${before})`);
  // Status is untouched by a heartbeat.
  assert.equal((await repo.getRun(TENANT_A, run.id))?.status, "pending");
});

test("updateDraft updates workflow name, empty drafts parse under workflowDocSchema, and failed runs record finishedAt", async () => {
  const { workflowDocSchema } = await import("./schemas.js");
  const repo = new InMemoryWorkflowRepository();
  const emptyWf = await repo.createWorkflow(TENANT_A, "Initial Name", {
    name: "Initial Name",
    nodes: [],
    edges: [],
  });
  assert.doesNotThrow(() => workflowDocSchema.parse(emptyWf));

  const renamed = await repo.updateDraft(TENANT_A, emptyWf.id, {
    name: "Renamed Draft",
    nodes: [{ id: "t1", type: "trigger", config: {} }],
    edges: [],
  });
  assert.equal(renamed?.name, "Renamed Draft");

  await repo.publishVersion(TENANT_A, emptyWf.id, "user-1");
  const { run } = await repo.createRun(TENANT_A, {
    workflowId: emptyWf.id,
    version: 1,
    idempotencyKey: "k-fail-ts",
  });
  const running1 = await repo.updateRunStatus(TENANT_A, run.id, "running");
  const startedAt = running1?.startedAt;
  assert.ok(startedAt);
  await new Promise((r) => setTimeout(r, 10));
  const running2 = await repo.updateRunStatus(TENANT_A, run.id, "running");
  assert.equal(running2?.startedAt?.getTime(), startedAt.getTime());

  const failed = await repo.updateRunStatus(TENANT_A, run.id, "failed", {
    error: { message: "boom" },
  });
  assert.ok(failed?.finishedAt);
});
