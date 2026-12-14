import type { WorkflowDefinition, WorkflowDraft } from "@workflow/shared";
import type { WorkflowRepository } from "./repository.js";

/**
 * Seeded demo tenant for local development (contract D4). The API server
 * ensures this organization + membership exist on startup in dev auth
 * mode, so the frontend can send X-Tenant-Id: demo-tenant and
 * X-User-Id: demo-user and be a verified member out of the box.
 */
export const DEMO_TENANT_ID = "demo-tenant";
export const DEMO_USER_ID = "demo-user";

export interface SeedDemoSummary {
  tenantId: string;
  workflowsCreated: number;
  runsCreated: number;
  totalWorkflows: number;
  totalRuns: number;
}

const ORDER_SAGA_DEFINITION: WorkflowDefinition = {
  name: "Order Fulfillment Saga",
  nodes: [
    { id: "trigger", type: "trigger", label: "Order Received", position: { x: 80, y: 130 }, config: { event: "webhook" } },
    {
      id: "reserve",
      type: "custom_task",
      label: "Reserve Inventory",
      position: { x: 340, y: 130 },
      config: { taskName: "reserve_inventory", compensationAction: "release_inventory" },
    },
    {
      id: "charge",
      type: "http_request",
      label: "Charge Payment",
      position: { x: 600, y: 130 },
      config: { method: "POST", url: "https://payments.example.test/charge", mockStatus: 200 },
    },
    {
      id: "notify",
      type: "custom_task",
      label: "Dispatch Shipment",
      position: { x: 860, y: 130 },
      config: { taskName: "dispatch_shipment", compensationAction: "cancel_shipment" },
    },
  ],
  edges: [
    { id: "e-trigger-reserve", from: "trigger", to: "reserve" },
    { id: "e-reserve-charge", from: "reserve", to: "charge" },
    { id: "e-charge-notify", from: "charge", to: "notify" },
  ],
};

const COMPENSATION_DEMO_DEFINITION: WorkflowDefinition = {
  name: "Payment Failure & Saga Compensation",
  nodes: [
    { id: "trigger", type: "trigger", label: "Checkout Trigger", position: { x: 80, y: 130 }, config: { event: "manual" } },
    {
      id: "reserve",
      type: "custom_task",
      label: "Reserve Stock",
      position: { x: 340, y: 130 },
      config: { taskName: "reserve_stock", compensationAction: "release_stock" },
    },
    {
      id: "charge",
      type: "http_request",
      label: "Capture Card",
      position: { x: 600, y: 130 },
      config: { method: "POST", url: "https://payments.example.test/capture", mockStatus: 200 },
    },
    {
      id: "ship",
      type: "custom_task",
      label: "Create Shipment",
      position: { x: 860, y: 130 },
      config: {
        taskName: "create_shipment",
        shouldFail: true,
        failureMessage: "Carrier API unavailable",
      },
    },
  ],
  edges: [
    { id: "e-trig-res", from: "trigger", to: "reserve" },
    { id: "e-res-chg", from: "reserve", to: "charge" },
    { id: "e-chg-ship", from: "charge", to: "ship" },
  ],
};

const RISK_ROUTING_DEFINITION: WorkflowDefinition = {
  name: "Risk-Based Order Routing",
  nodes: [
    { id: "trigger", type: "trigger", label: "Order Submitted", position: { x: 80, y: 150 }, config: { event: "webhook" } },
    {
      id: "check_risk",
      type: "condition",
      label: "Check Fraud Score",
      position: { x: 340, y: 150 },
      config: { expression: "context.riskScore < 50", result: true },
    },
    {
      id: "approve",
      type: "custom_task",
      label: "Auto-Approve Order",
      position: { x: 620, y: 70 },
      config: { taskName: "auto_approve" },
    },
    {
      id: "manual_review",
      type: "custom_task",
      label: "Queue Manual Review",
      position: { x: 620, y: 230 },
      config: { taskName: "queue_manual_review" },
    },
  ],
  edges: [
    { id: "e-trig-risk", from: "trigger", to: "check_risk" },
    { id: "e-risk-approve", from: "check_risk", to: "approve", branch: "true" },
    { id: "e-risk-review", from: "check_risk", to: "manual_review", branch: "false" },
  ],
};

const ONBOARDING_DRAFT: WorkflowDraft = {
  name: "Webhook Onboarding Draft",
  nodes: [
    { id: "trigger", type: "trigger", label: "Signup Webhook", position: { x: 80, y: 140 }, config: { event: "webhook" } },
    { id: "pause", type: "wait", label: "Grace Delay", position: { x: 340, y: 140 }, config: { durationMs: 250 } },
  ],
  edges: [{ id: "e-trig-pause", from: "trigger", to: "pause" }],
};

export async function seedDemoTenant(repository: WorkflowRepository): Promise<void> {
  if (!(await repository.getOrganization(DEMO_TENANT_ID))) {
    await repository.createOrganization("Demo Organization", DEMO_TENANT_ID);
  }
  await repository.createMembership(DEMO_TENANT_ID, DEMO_USER_ID, "owner");
}

/**
 * Idempotently seeds realistic demonstration workflows, immutable versions,
 * historical runs (succeeded, compensated failure, conditional branch), step
 * attempts, and audit events for the demo tenant. Safe to call repeatedly.
 */
export async function seedDemoData(repository: WorkflowRepository): Promise<SeedDemoSummary> {
  await seedDemoTenant(repository);

  const existingWorkflows = await repository.listWorkflows(DEMO_TENANT_ID);
  const byName = new Map(existingWorkflows.map((w) => [w.name, w]));

  let workflowsCreated = 0;
  let runsCreated = 0;

  async function ensureWorkflow(def: WorkflowDraft, publish: boolean) {
    let wf = byName.get(def.name);
    if (!wf) {
      wf = await repository.createWorkflow(DEMO_TENANT_ID, def.name, def);
      byName.set(def.name, wf);
      workflowsCreated++;
    }
    if (publish && wf.latestVersion === 0) {
      const version = await repository.publishVersion(DEMO_TENANT_ID, wf.id, DEMO_USER_ID);
      if (version) {
        await repository.recordAuditEvent(DEMO_TENANT_ID, {
          actorId: DEMO_USER_ID,
          type: "workflow.published",
          subjectId: wf.id,
          payload: { version: version.version },
        });
        wf = (await repository.getWorkflow(DEMO_TENANT_ID, wf.id)) ?? wf;
      }
    }
    return wf;
  }

  const orderWf = await ensureWorkflow(ORDER_SAGA_DEFINITION, true);
  const compWf = await ensureWorkflow(COMPENSATION_DEMO_DEFINITION, true);
  const riskWf = await ensureWorkflow(RISK_ROUTING_DEFINITION, true);
  await ensureWorkflow(ONBOARDING_DRAFT, false);

  const baseTime = Date.now() - 120_000;
  const at = (offsetMs: number) => new Date(baseTime + offsetMs);

  // 1. Successful Order Fulfillment Saga run
  const orderRunRes = await repository.createRun(DEMO_TENANT_ID, {
    workflowId: orderWf.id,
    version: Math.max(1, orderWf.latestVersion),
    idempotencyKey: "seed-order-saga-success-v1",
  });
  if (orderRunRes.created) {
    runsCreated++;
    const runId = orderRunRes.run.id;
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: DEMO_USER_ID,
      type: "run.started",
      subjectId: runId,
      payload: { workflowId: orderWf.id, version: Math.max(1, orderWf.latestVersion) },
    });
    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "running");
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.execution_started",
      subjectId: runId,
      payload: { status: "pending" },
    });

    const steps = [
      { id: "trigger", kind: "trigger", label: "Order Received", out: { triggered: true }, off: 100 },
      { id: "reserve", kind: "custom_task", label: "Reserve Inventory", out: { completed: true }, off: 250 },
      {
        id: "charge",
        kind: "http_request",
        label: "Charge Payment",
        out: { simulated: true, method: "POST", url: "https://payments.example.test/charge", status: 200 },
        off: 450,
      },
      { id: "notify", kind: "custom_task", label: "Dispatch Shipment", out: { completed: true }, off: 650 },
    ];
    for (const s of steps) {
      await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, s.id, 1, {
        kind: "execute",
        status: "succeeded",
        output: s.out,
        startedAt: at(s.off),
        finishedAt: at(s.off + 90),
      });
      await repository.recordStepStatus(DEMO_TENANT_ID, runId, s.id, s.kind, "succeeded", s.label);
    }
    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "succeeded");
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.succeeded",
      subjectId: runId,
    });
  }

  // 2. Compensated Failure run (3 retries + reverse-order compensation)
  const compRunRes = await repository.createRun(DEMO_TENANT_ID, {
    workflowId: compWf.id,
    version: Math.max(1, compWf.latestVersion),
    idempotencyKey: "seed-payment-comp-v1",
  });
  if (compRunRes.created) {
    runsCreated++;
    const runId = compRunRes.run.id;
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: DEMO_USER_ID,
      type: "run.started",
      subjectId: runId,
      payload: { workflowId: compWf.id, version: Math.max(1, compWf.latestVersion) },
    });
    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "running");
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.execution_started",
      subjectId: runId,
      payload: { status: "pending" },
    });

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "trigger", 1, {
      kind: "execute",
      status: "succeeded",
      output: { triggered: true },
      startedAt: at(1000),
      finishedAt: at(1040),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "trigger", "trigger", "succeeded", "Checkout Trigger");

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "reserve", 1, {
      kind: "execute",
      status: "succeeded",
      output: { completed: true },
      startedAt: at(1100),
      finishedAt: at(1200),
    });
    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "charge", 1, {
      kind: "execute",
      status: "succeeded",
      output: { simulated: true, method: "POST", url: "https://payments.example.test/capture", status: 200 },
      startedAt: at(1250),
      finishedAt: at(1400),
    });

    for (const attemptNo of [1, 2, 3]) {
      await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "ship", attemptNo, {
        kind: "execute",
        status: "failed",
        error: { message: "Carrier API unavailable" },
        startedAt: at(1500 + attemptNo * 1000),
        finishedAt: at(1560 + attemptNo * 1000),
      });
    }
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "ship", "custom_task", "failed", "Create Shipment");
    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "compensating", {
      error: { message: "Carrier API unavailable" },
    });

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "charge", 1, {
      kind: "compensate",
      status: "succeeded",
      output: { compensated: true, action: "cancel_http_side_effect", simulated: true },
      startedAt: at(5000),
      finishedAt: at(5120),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "charge", "http_request", "compensated", "Capture Card");

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "reserve", 1, {
      kind: "compensate",
      status: "succeeded",
      output: { compensated: true, action: "release_stock", simulated: true },
      startedAt: at(5150),
      finishedAt: at(5260),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "reserve", "custom_task", "compensated", "Reserve Stock");

    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "compensated", {
      error: { message: "Carrier API unavailable" },
    });
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.compensated",
      subjectId: runId,
      payload: { compensatedSteps: 2 },
    });
  }

  // 3. Conditional Branching run (true taken, false skipped)
  const riskRunRes = await repository.createRun(DEMO_TENANT_ID, {
    workflowId: riskWf.id,
    version: Math.max(1, riskWf.latestVersion),
    idempotencyKey: "seed-risk-branch-v1",
  });
  if (riskRunRes.created) {
    runsCreated++;
    const runId = riskRunRes.run.id;
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: DEMO_USER_ID,
      type: "run.started",
      subjectId: runId,
      payload: { workflowId: riskWf.id, version: Math.max(1, riskWf.latestVersion) },
    });
    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "running");
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.execution_started",
      subjectId: runId,
      payload: { status: "pending" },
    });

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "trigger", 1, {
      kind: "execute",
      status: "succeeded",
      output: { triggered: true },
      startedAt: at(6000),
      finishedAt: at(6030),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "trigger", "trigger", "succeeded", "Order Submitted");

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "check_risk", 1, {
      kind: "execute",
      status: "succeeded",
      output: { result: true, branch: "true" },
      startedAt: at(6050),
      finishedAt: at(6100),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "check_risk", "condition", "succeeded", "Check Fraud Score");

    await repository.upsertStepAttempt(DEMO_TENANT_ID, runId, "approve", 1, {
      kind: "execute",
      status: "succeeded",
      output: { completed: true },
      startedAt: at(6120),
      finishedAt: at(6200),
    });
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "approve", "custom_task", "succeeded", "Auto-Approve Order");
    await repository.recordStepStatus(DEMO_TENANT_ID, runId, "manual_review", "custom_task", "skipped", "Queue Manual Review");

    await repository.updateRunStatus(DEMO_TENANT_ID, runId, "succeeded");
    await repository.recordAuditEvent(DEMO_TENANT_ID, {
      actorId: "worker",
      type: "run.succeeded",
      subjectId: runId,
    });
  }

  return {
    tenantId: DEMO_TENANT_ID,
    workflowsCreated,
    runsCreated,
    totalWorkflows: (await repository.listWorkflows(DEMO_TENANT_ID)).length,
    totalRuns: (await repository.listRuns(DEMO_TENANT_ID)).length,
  };
}
