import type {
  DefinitionIssue,
  RunStatus,
  StepKind,
  StepStatus,
  ValidateWorkflowResponse,
  WorkflowDefinition,
  WorkflowDraft,
  WorkflowStatus,
} from "@workflow/shared";

export type ValidationResult =
  | { valid: true; nodeCount: number }
  | {
      valid: false;
      issues: Array<DefinitionIssue>;
    };

export interface WorkflowSummary {
  id: string;
  name: string;
  status: WorkflowStatus;
  latestVersion: number | null;
  updatedAt: string;
  createdAt: string;
}

export interface WorkflowDetail extends WorkflowSummary {
  nodes: WorkflowDraft["nodes"];
  edges: WorkflowDraft["edges"];
}

export type WorkflowResource = WorkflowDetail;

export interface PublishResult {
  workflow: WorkflowDetail;
  version: {
    id: string;
    workflowId: string;
    versionNumber: number;
    createdAt: string;
  };
}

export interface RunSummary {
  id: string;
  workflowId: string;
  versionNumber: number;
  status: RunStatus;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface StepAttempt {
  attempt: number;
  kind: "execute" | "compensate";
  status: "running" | "succeeded" | "failed";
  startedAt: string | null;
  finishedAt: string | null;
  error: { message?: string } | null;
}

export interface StepExecutionDetail {
  nodeId: string;
  label: string;
  kind: StepKind;
  status: StepStatus;
  attempts: StepAttempt[];
}

export type RunStep = StepExecutionDetail;

export interface RunDetail extends RunSummary {
  error: { message?: string } | null;
  steps: StepExecutionDetail[];
}

export interface WorkflowVersionDetail {
  id: string;
  workflowId: string;
  versionNumber: number;
  createdAt: string;
  definition: WorkflowDefinition;
}

export interface RunTraceEvent {
  id: string;
  type: string;
  actorId: string;
  subjectId: string;
  createdAt: string;
  payload: Record<string, unknown> | null;
}

export interface RunEventsResponse {
  events: RunTraceEvent[];
  total: number;
  nextCursor: string | null;
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public errors: Array<{
      code?: string;
      message: string;
      path?: string;
      nodeId?: string;
      edgeId?: string;
    }> = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Storage keys for tenant and user preference */
const TENANT_STORAGE_KEY = "workflow_tenant_id";
const USER_STORAGE_KEY = "workflow_user_id";

/** Default tenant and user per API contract D4 dev stand-in */
export const DEFAULT_TENANT_ID = "demo-tenant";
export const DEFAULT_USER_ID = "demo-user";

export const TENANT_HEADERS = {
  "x-tenant-id": DEFAULT_TENANT_ID,
  "x-user-id": DEFAULT_USER_ID,
} as const;

import {
  TERMINAL_RUN_STATUSES,
  isTerminalRun,
  shouldPollRun,
  statusLabel,
  statusTone,
  durationMs,
  formatDuration,
} from "./run-status.js";

export {
  TERMINAL_RUN_STATUSES,
  isTerminalRun,
  shouldPollRun,
  statusLabel,
  statusTone,
  durationMs,
  formatDuration,
};

export function getActiveTenantId(): string {
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem(TENANT_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  }
  return DEFAULT_TENANT_ID;
}

export function setActiveTenantId(tenantId: string): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(TENANT_STORAGE_KEY, tenantId.trim() || DEFAULT_TENANT_ID);
  }
}

export function getActiveUserId(): string {
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem(USER_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  }
  return DEFAULT_USER_ID;
}

export function setActiveUserId(userId: string): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(USER_STORAGE_KEY, userId.trim() || DEFAULT_USER_ID);
  }
}

/**
 * Common API client for frontend requests.
 * Uses relative `/api/...` routed through SvelteKit forwarder.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  tenantId?: string,
  userId?: string,
): Promise<T> {
  const headers = new Headers(options.headers);

  const effectiveTenant = tenantId ?? getActiveTenantId();
  if (effectiveTenant && !headers.has("X-Tenant-Id") && !headers.has("x-tenant-id")) {
    headers.set("X-Tenant-Id", effectiveTenant);
  }

  // Contract D4 dev auth: in dev mode, server verifies membership.
  // For the seeded demo tenant, demo-user is a verified owner out of the box.
  // For other tenants, use saved user identity if set; avoid hardcoding an unverified identity.
  const effectiveUser =
    userId ??
    (typeof window !== "undefined" ? localStorage.getItem(USER_STORAGE_KEY)?.trim() : undefined) ??
    (effectiveTenant === DEFAULT_TENANT_ID ? DEFAULT_USER_ID : undefined);

  if (effectiveUser && !headers.has("X-User-Id") && !headers.has("x-user-id")) {
    headers.set("X-User-Id", effectiveUser);
  }

  if (options.body && !headers.has("Content-Type") && !headers.has("content-type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;

  try {
    response = await fetch(path, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      "api_unavailable",
      "Unable to connect to the API server.",
      502,
    );
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      body?.code ?? (response.status === 404 ? "not_found" : "internal_error"),
      body?.message ?? `Request failed with status ${response.status}`,
      response.status,
      Array.isArray(body?.errors) ? body.errors : [],
    );
  }

  return body as T;
}

/** Compatible alias for HEAD code */
export const apiFetch = apiRequest;

/** Calls POST /api/workflows/validate */
export async function validateWorkflow(
  definition: WorkflowDefinition,
): Promise<ValidationResult> {
  try {
    const body = await apiRequest<ValidateWorkflowResponse>(
      "/api/workflows/validate",
      {
        method: "POST",
        body: JSON.stringify(definition),
      },
    );

    if (body.valid) {
      return body;
    }

    return {
      valid: false,
      issues: body.issues,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.errors && error.errors.length > 0) {
        return {
          valid: false,
          issues: error.errors.map((issue) => ({
            code: (issue.code as DefinitionIssue["code"]) ?? "invalid_workflow_graph",
            message: issue.message,
            nodeId: issue.nodeId,
            edgeId: issue.edgeId,
          })),
        };
      }

      return {
        valid: false,
        issues: [{ code: (error.code as DefinitionIssue["code"]) ?? "invalid_workflow_graph", message: error.message }],
      };
    }

    return {
      valid: false,
      issues: [
        {
          code: "cycle",
          message: "API is unavailable. Start the API server and try again.",
        },
      ],
    };
  }
}

/** List all workflows for current tenant */
export async function listWorkflows(tenantId?: string): Promise<WorkflowSummary[]> {
  const res = await apiRequest<{ workflows: WorkflowSummary[] }>("/api/workflows", {}, tenantId);
  return res.workflows;
}

/** Get a single workflow by ID */
export async function getWorkflow(id: string, tenantId?: string): Promise<WorkflowDetail> {
  const res = await apiRequest<{ workflow: WorkflowDetail }>(
    `/api/workflows/${encodeURIComponent(id)}`,
    {},
    tenantId,
  );
  return res.workflow;
}

/** Create a new workflow draft */
export async function createWorkflow(
  draft: WorkflowDraft | WorkflowDefinition,
  tenantId?: string,
): Promise<WorkflowDetail> {
  const res = await apiRequest<{ workflow: WorkflowDetail }>(
    "/api/workflows",
    {
      method: "POST",
      body: JSON.stringify(draft),
    },
    tenantId,
  );
  return res.workflow;
}

/** Update an existing workflow draft */
export async function updateWorkflow(
  id: string,
  draft: WorkflowDraft | WorkflowDefinition,
  tenantId?: string,
): Promise<WorkflowDetail> {
  const res = await apiRequest<{ workflow: WorkflowDetail }>(
    `/api/workflows/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(draft),
    },
    tenantId,
  );
  return res.workflow;
}

export const saveWorkflow = updateWorkflow;

/** Publish an immutable version of a workflow */
export async function publishWorkflow(
  id: string,
  tenantId?: string,
): Promise<PublishResult> {
  return await apiRequest<PublishResult>(
    `/api/workflows/${encodeURIComponent(id)}/publish`,
    {
      method: "POST",
    },
    tenantId,
  );
}

/** Start a workflow execution */
export async function startWorkflowRun(
  workflowId: string,
  options: { versionNumber?: number; idempotencyKey?: string } = {},
  tenantId?: string,
): Promise<RunSummary> {
  const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
  const headers = new Headers({
    "Idempotency-Key": idempotencyKey,
  });

  const body =
    options.versionNumber !== undefined
      ? JSON.stringify({ versionNumber: options.versionNumber })
      : undefined;

  const res = await apiRequest<{ run: RunSummary }>(
    `/api/workflows/${encodeURIComponent(workflowId)}/runs`,
    {
      method: "POST",
      headers,
      body,
    },
    tenantId,
  );
  return res.run;
}

export async function startRun(
  workflowId: string,
  idempotencyKey?: string,
  tenantId?: string,
): Promise<{ run: RunSummary }> {
  const run = await startWorkflowRun(workflowId, { idempotencyKey }, tenantId);
  return { run };
}

/** List execution runs */
export async function listRuns(
  params: { workflowId?: string; status?: string; limit?: number; cursor?: string } = {},
  tenantId?: string,
): Promise<{ runs: RunSummary[]; nextCursor: string | null }> {
  const query = new URLSearchParams();
  if (params.workflowId) query.set("workflowId", params.workflowId);
  if (params.status) query.set("status", params.status);
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);

  const qs = query.toString();
  const path = qs ? `/api/runs?${qs}` : "/api/runs";
  return await apiRequest<{ runs: RunSummary[]; nextCursor: string | null }>(path, {}, tenantId);
}

/** Get run details and timeline */
export async function getRun(id: string, tenantId?: string): Promise<RunDetail> {
  const res = await apiRequest<{ run: RunDetail }>(
    `/api/runs/${encodeURIComponent(id)}`,
    {},
    tenantId,
  );
  return res.run;
}

/** Request cancellation of a run */
export async function cancelRun(id: string, tenantId?: string): Promise<RunSummary> {
  const res = await apiRequest<{ run: RunSummary }>(
    `/api/runs/${encodeURIComponent(id)}/cancel`,
    {
      method: "POST",
    },
    tenantId,
  );
  return res.run;
}

/** List immutable published versions for a workflow */
export async function listWorkflowVersions(
  workflowId: string,
  tenantId?: string,
): Promise<WorkflowVersionDetail[]> {
  const res = await apiRequest<{ versions: WorkflowVersionDetail[] }>(
    `/api/workflows/${encodeURIComponent(workflowId)}/versions`,
    {},
    tenantId,
  );
  return res.versions;
}

/** Get a specific immutable published workflow version */
export async function getWorkflowVersion(
  workflowId: string,
  versionNumber: number,
  tenantId?: string,
): Promise<WorkflowVersionDetail> {
  const res = await apiRequest<{ version: WorkflowVersionDetail }>(
    `/api/workflows/${encodeURIComponent(workflowId)}/versions/${versionNumber}`,
    {},
    tenantId,
  );
  return res.version;
}

/** List paginated audit trace events for a run */
export async function listRunEvents(
  runId: string,
  params: { limit?: number; cursor?: string } = {},
  tenantId?: string,
): Promise<RunEventsResponse> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);

  const qs = query.toString();
  const path = qs
    ? `/api/runs/${encodeURIComponent(runId)}/events?${qs}`
    : `/api/runs/${encodeURIComponent(runId)}/events`;
  return await apiRequest<RunEventsResponse>(path, {}, tenantId);
}
