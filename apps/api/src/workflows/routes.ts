import { Router, type Request, type Response } from "express";
import {
  RUN_STATUSES,
  topologicalOrder,
  validateWorkflowGraph,
  workflowDefinitionSchema,
  workflowDraftSchema,
} from "@workflow/shared";
import type { RunDoc, WorkflowDoc, WorkflowRepository } from "@workflow/data";
import { iso, sendError, zodErrors } from "../http.js";

/**
 * Workflow and run routes (API Contract v1.1 Sections 4-5). All routes
 * here are tenant-scoped: the tenant id comes from the X-Tenant-Id header
 * (dev stand-in per decision D4; verified membership auth replaces it
 * later) and every repository call is scoped by it, so another tenant's
 * resources return 404 rather than leaking their existence.
 */

export interface ApiDependencies {
  repository: WorkflowRepository;
  /** Enqueue a run-level job { runId, tenantId } (Section 5.2). */
  enqueueRun: (job: { runId: string; tenantId: string }) => Promise<void>;
  /**
   * Tenant context mode (contract D4):
   * - "header" (default, tests/local): X-Tenant-Id is required and trusted
   *   as the tenant scope.
   * - "dev": X-Tenant-Id + X-User-Id are required and the user must be a
   *   member of the tenant (seeded demo data in server.ts). Non-members
   *   get 403; missing identity gets 401. Real JWT auth replaces this.
   */
  authMode?: "header" | "dev";
}

type TenantRequest = Request & { tenantId?: string };

/**
 * Tenant-context middleware factory. In "header" mode it only requires
 * X-Tenant-Id. In "dev" mode (D4) it also requires X-User-Id and verifies
 * membership against the data layer before attaching the tenant scope.
 */
export function makeRequireTenant(deps: ApiDependencies) {
  return async (request: TenantRequest, response: Response, next: () => void): Promise<void> => {
    const tenantId = request.header("x-tenant-id")?.trim();
    if (!tenantId) {
      sendError(response, 401, "unauthenticated", "Missing X-Tenant-Id tenant context header.");
      return;
    }
    if (deps.authMode === "dev") {
      const userId = request.header("x-user-id")?.trim();
      if (!userId) {
        sendError(response, 401, "unauthenticated", "Missing X-User-Id identity header.");
        return;
      }
      const membership = await deps.repository.getMembership(tenantId, userId);
      if (!membership) {
        sendError(response, 403, "forbidden", "User is not a member of this tenant.");
        return;
      }
      (request as TenantRequest & { userId?: string }).userId = userId;
    }
    request.tenantId = tenantId;
    next();
  };
}

const paramId = (request: Request): string => String(request.params.id);

function tenantOf(request: TenantRequest): string {
  return request.tenantId as string;
}

/** Best-effort audit (Member 4): never fails the request it describes. */
async function auditEvent(
  repo: WorkflowRepository,
  request: TenantRequest & { userId?: string },
  type: string,
  subjectId: string,
  payload?: Record<string, unknown>,
) {
  try {
    const tenantId = request.tenantId;
    if (!tenantId) return;
    await repo.recordAuditEvent(tenantId, {
      actorId: request.userId ?? request.header("x-user-id") ?? "api",
      type, subjectId, payload,
    });
  } catch { /* audit is observability, not the request path */ }
}

/** Contract 4.1 workflow resource (draft graph inlined, latestVersion null when unpublished). */
function workflowResource(workflow: WorkflowDoc) {
  return {
    id: workflow.id,
    name: workflow.name,
    status: workflow.latestVersion > 0 ? "published" : "draft",
    latestVersion: workflow.latestVersion > 0 ? workflow.latestVersion : null,
    nodes: workflow.draft.nodes,
    edges: workflow.draft.edges,
    createdAt: iso(workflow.createdAt),
    updatedAt: iso(workflow.updatedAt),
  };
}

/** Contract 5.1 run summary. */
function runSummary(run: RunDoc) {
  return {
    id: run.id,
    workflowId: run.workflowId,
    versionNumber: run.version,
    status: run.status,
    cancelRequested: run.cancelRequested,
    createdAt: iso(run.createdAt),
    startedAt: iso(run.startedAt),
    finishedAt: iso(run.finishedAt),
  };
}

const TERMINAL_RUN = new Set(["succeeded", "failed", "compensated", "cancelled"]);

export function createWorkflowRouter(deps: ApiDependencies): Router {
  const router = Router();
  const repo = deps.repository;

  // --- Validation (no tenant needed; exists since the starter) ----------
  router.post("/validate", (request, response) => {
    const parsed = workflowDefinitionSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, "invalid_request", "Workflow definition failed schema validation.", zodErrors(parsed.error));
      return;
    }
    const issues = validateWorkflowGraph(parsed.data);
    if (issues.length > 0) {
      sendError(response, 422, "invalid_workflow_graph", "Workflow graph is invalid.", issues);
      return;
    }
    response.status(200).json({ valid: true, nodeCount: parsed.data.nodes.length });
  });

  // Everything below requires tenant context.
  router.use(makeRequireTenant(deps));

  // --- Workflow CRUD and publish (Week 2, contract Section 4) -----------
  router.post("/", async (request: TenantRequest, response) => {
    const parsed = workflowDraftSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, "invalid_request", "Workflow draft failed schema validation.", zodErrors(parsed.error));
      return;
    }
    try {
      const workflow = await repo.createWorkflow(tenantOf(request), parsed.data.name, parsed.data);
      response.status(201).json({ workflow: workflowResource(workflow) });
    } catch (error) {
      sendError(response, 400, "invalid_request", error instanceof Error ? error.message : "Invalid draft.");
    }
  });

  router.get("/", async (request: TenantRequest, response) => {
    const workflows = await repo.listWorkflows(tenantOf(request));
    response.json({
      workflows: workflows.map((w) => {
        const { nodes: _nodes, edges: _edges, ...listItem } = workflowResource(w);
        return listItem;
      }),
    });
  });

  router.get("/:id", async (request: TenantRequest, response) => {
    const workflow = await repo.getWorkflow(tenantOf(request), paramId(request));
    if (!workflow) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }
    response.json({ workflow: workflowResource(workflow) });
  });

  router.put("/:id", async (request: TenantRequest, response) => {
    const parsed = workflowDraftSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, "invalid_request", "Workflow draft failed schema validation.", zodErrors(parsed.error));
      return;
    }
    try {
      const workflow = await repo.updateDraft(tenantOf(request), paramId(request), parsed.data);
      if (!workflow) {
        sendError(response, 404, "workflow_not_found", "Workflow not found.");
        return;
      }
      response.json({ workflow: workflowResource(workflow) });
    } catch (error) {
      sendError(response, 400, "invalid_request", error instanceof Error ? error.message : "Invalid draft.");
    }
  });

  router.post("/:id/publish", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const workflow = await repo.getWorkflow(tenantId, paramId(request));
    if (!workflow) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }
    // Publish is where the full graph contract is enforced (D3).
    const parsed = workflowDefinitionSchema.safeParse(workflow.draft);
    if (!parsed.success) {
      sendError(response, 422, "invalid_workflow_graph", "Draft is not a complete workflow definition.", zodErrors(parsed.error));
      return;
    }
    const issues = validateWorkflowGraph(parsed.data);
    if (issues.length > 0) {
      sendError(response, 422, "invalid_workflow_graph", "Workflow graph is invalid.", issues);
      return;
    }
    const version = await repo.publishVersion(tenantId, workflow.id, request.header("x-user-id") ?? "dev-user");
    if (!version) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }
    const updated = await repo.getWorkflow(tenantId, workflow.id);
    await auditEvent(repo, request, "workflow.published", workflow.id, { version: version.version });
    response.status(201).json({
      workflow: updated ? workflowResource(updated) : workflowResource(workflow),
      version: {
        id: version.id,
        workflowId: version.workflowId,
        versionNumber: version.version,
        createdAt: iso(version.publishedAt),
      },
    });
  });

  // --- Published versions (immutable; read-only) -----------------------
  // The plan's API surface includes `versions` routes: clients must be
  // able to list/inspect what was published without starting a run.
  // Tenant-scoped like everything else (cross-tenant workflow = 404).
  const versionResource = (v: { id: string; workflowId: string; version: number; publishedAt: Date; definition: unknown }) => ({
    id: v.id,
    workflowId: v.workflowId,
    versionNumber: v.version,
    createdAt: iso(v.publishedAt),
    definition: v.definition,
  });

  router.get("/:id/versions", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const workflow = await repo.getWorkflow(tenantId, paramId(request));
    if (!workflow) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }
    const versions = (await repo.listVersions(tenantId, workflow.id))
      .sort((a, b) => a.version - b.version)
      .map(versionResource);
    response.json({ versions });
  });

  router.get("/:id/versions/:version", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const workflow = await repo.getWorkflow(tenantId, paramId(request));
    if (!workflow) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }
    const versionNumber = Number(request.params.version);
    if (!Number.isInteger(versionNumber) || versionNumber < 1) {
      sendError(response, 404, "version_not_found", "Workflow version not found.");
      return;
    }
    const version = await repo.getVersion(tenantId, workflow.id, versionNumber);
    if (!version) {
      sendError(response, 404, "version_not_found", "Workflow version not found.");
      return;
    }
    response.json({ version: versionResource(version) });
  });

  // --- Start a run (Week 3, contract Section 5.2) ------------------------
  router.post("/:id/runs", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const idempotencyKey = request.header("idempotency-key")?.trim();
    if (!idempotencyKey) {
      sendError(response, 400, "invalid_request", "Idempotency-Key header is required.", [
        { message: "Idempotency-Key header is required.", path: "Idempotency-Key" },
      ]);
      return;
    }

    const workflow = await repo.getWorkflow(tenantId, paramId(request));
    if (!workflow) {
      sendError(response, 404, "workflow_not_found", "Workflow not found.");
      return;
    }

    // Repeated request with the same key, tenant, and workflow returns the original run (200).
    const existing = await repo.getRunByIdempotencyKey(tenantId, idempotencyKey);
    if (existing) {
      if (existing.workflowId !== workflow.id) {
        sendError(
          response,
          409,
          "idempotency_key_conflict",
          "Idempotency-Key has already been used for a different workflow.",
        );
        return;
      }
      response.status(200).json({ run: runSummary(existing) });
      return;
    }
    const requestedVersion = (request.body as { versionNumber?: unknown } | undefined)?.versionNumber;
    if (requestedVersion !== undefined && (!Number.isInteger(requestedVersion) || (requestedVersion as number) < 1)) {
      sendError(response, 400, "invalid_request", "versionNumber must be a positive integer.", [
        { message: "versionNumber must be a positive integer.", path: "versionNumber" },
      ]);
      return;
    }
    const versionNumber = (requestedVersion as number | undefined) ?? workflow.latestVersion;
    if (versionNumber === 0) {
      sendError(response, 409, "workflow_not_published", "Workflow has no published version to run.");
      return;
    }
    const version = await repo.getVersion(tenantId, workflow.id, versionNumber);
    if (!version) {
      sendError(response, 404, "workflow_not_found", "Workflow version not found.");
      return;
    }

    // Server order (Section 5.2): create the run record first, then enqueue.
    const { run, created } = await repo.createRun(tenantId, {
      workflowId: workflow.id,
      version: versionNumber,
      idempotencyKey,
    });
    if (run.workflowId !== workflow.id) {
      sendError(
        response,
        409,
        "idempotency_key_conflict",
        "Idempotency-Key has already been used for a different workflow.",
      );
      return;
    }
    if (created) {
      await auditEvent(repo, request, "run.started", run.id, { workflowId: workflow.id, version: versionNumber });
      try {
        await deps.enqueueRun({ runId: run.id, tenantId });
      } catch (error) {
        console.error(`Failed to enqueue run ${run.id}: ${error instanceof Error ? error.message : String(error)}`);
        sendError(response, 500, "internal_error", "Run was created but could not be queued.");
        return;
      }
    }
    response.status(created ? 202 : 200).json({ run: runSummary(run) });
  });

  return router;
}

export function createRunsRouter(deps: ApiDependencies): Router {
  const router = Router();
  const repo = deps.repository;
  router.use(makeRequireTenant(deps));

  // --- Run history (Section 5.3; limit now, cursor as offset) ----------
  router.get("/", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const statusRaw = typeof request.query.status === "string" ? request.query.status.trim() : undefined;
    if (statusRaw && !(RUN_STATUSES as readonly string[]).includes(statusRaw)) {
      sendError(
        response,
        400,
        "invalid_request",
        `Invalid status filter '${statusRaw}'. Expected one of: ${RUN_STATUSES.join(", ")}.`,
        [{ message: `Invalid status '${statusRaw}'.`, path: "status" }],
      );
      return;
    }
    const status = statusRaw as RunDoc["status"] | undefined;
    const workflowId =
      typeof request.query.workflowId === "string" && request.query.workflowId.trim()
        ? request.query.workflowId.trim()
        : undefined;
    const limitRaw = Number(request.query.limit ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 20;
    const offset = Math.max(Number.parseInt((request.query.cursor as string) ?? "0", 10) || 0, 0);

    const runs = await repo.listRuns(tenantId, status || workflowId ? { status, workflowId } : undefined);
    runs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const page = runs.slice(offset, offset + limit);
    const nextOffset = offset + limit;
    response.json({
      runs: page.map(runSummary),
      nextCursor: nextOffset < runs.length ? String(nextOffset) : null,
    });
  });

  // --- Run details and timeline (Section 5.4) ---------------------------
  router.get("/:id", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const run = await repo.getRun(tenantId, paramId(request));
    if (!run) {
      sendError(response, 404, "run_not_found", "Run not found.");
      return;
    }
    const version = await repo.getVersion(tenantId, run.workflowId, run.version);
    const states = new Map((await repo.listStepStates(tenantId, run.id)).map((s) => [s.stepId, s]));
    const attempts = await repo.listStepAttempts(tenantId, run.id);

    const nodes = version?.definition.nodes ?? [];
    const order = version ? topologicalOrder(version.definition) ?? nodes.map((n) => n.id) : [];
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const steps = order.map((nodeId) => {
      const node = nodesById.get(nodeId);
      const state = states.get(nodeId);
      const stepAttempts = attempts
        .filter((a) => a.stepId === nodeId)
        .sort((a, b) => (a.kind === b.kind ? a.attempt - b.attempt : a.kind === "execute" ? -1 : 1))
        .map((a) => ({
          attempt: a.attempt,
          kind: a.kind,
          status: a.status,
          startedAt: iso(a.startedAt),
          finishedAt: iso(a.finishedAt),
          error: a.error ?? null,
        }));
      return {
        nodeId,
        label: node?.label ?? state?.label ?? nodeId,
        kind: node?.type ?? state?.stepKind ?? "custom_task",
        status: state?.status ?? "pending",
        attempts: stepAttempts,
      };
    });

    response.json({
      run: { ...runSummary(run), error: run.error, steps },
    });
  });

  // --- Run trace events (Member 3: trace events; Member 4: audit) ------
  // Tenant-scoped like every run route: another tenant's run is a 404,
  // so its events (and existence) never leak.
  router.get("/:id/events", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const run = await repo.getRun(tenantId, paramId(request));
    if (!run) {
      sendError(response, 404, "run_not_found", "Run not found.");
      return;
    }
    // Bounded page, same limit/cursor convention as run history
    // (Section 5.3): a long-lived run can accumulate many events, so
    // the response is capped instead of growing without limit.
    const limitRaw = Number(request.query.limit ?? 100);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500) : 100;
    const offset = Math.max(Number.parseInt((request.query.cursor as string) ?? "0", 10) || 0, 0);

    const all = (await repo.listAuditEvents(tenantId, run.id))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const events = all.slice(offset, offset + limit).map((e) => ({
      id: e.id,
      type: e.type,
      actorId: e.actorId,
      subjectId: e.subjectId,
      createdAt: iso(e.createdAt),
      payload: e.payload ?? null,
    }));
    const nextOffset = offset + limit;
    response.json({
      events,
      total: all.length,
      nextCursor: nextOffset < all.length ? String(nextOffset) : null,
    });
  });

  // --- Request cancellation (Section 5.5; worker finalizes it) ---------
  router.post("/:id/cancel", async (request: TenantRequest, response) => {
    const tenantId = tenantOf(request);
    const run = await repo.getRun(tenantId, paramId(request));
    if (!run) {
      sendError(response, 404, "run_not_found", "Run not found.");
      return;
    }
    if (TERMINAL_RUN.has(run.status)) {
      sendError(response, 409, "run_not_cancellable", "Run has already finished and cannot be cancelled.");
      return;
    }
    const updated = await repo.requestRunCancellation(tenantId, run.id);
    await auditEvent(repo, request, "run.cancel_requested", run.id, {
      status: run.status,
      previousStatus: run.status,
      newStatus: updated?.status,
    });
    response.json({ run: runSummary(updated ?? run) });
  });

  return router;
}
