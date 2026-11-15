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

/** Compatible alias for HEAD references */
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

/** Compatible alias for HEAD references */
export type RunStep = StepExecutionDetail;

export interface RunDetail extends RunSummary {
  error: { message?: string } | null;
  steps: StepExecutionDetail[];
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

/** Storage key for tenant preference */
const TENANT_STORAGE_KEY = "workflow_tenant_id";
export const DEFAULT_TENANT_ID = "tenant-a";

/** Dev fallback headers matching Week 2 tenant context requirements */
export const TENANT_HEADERS = {
  "x-tenant-id": "demo-tenant",
  "x-user-id": "demo-user",
} as const;

export {
  TERMINAL_RUN_STATUSES,
  isTerminalRun,
  shouldPollRun,
  statusLabel,
  statusTone,
  durationMs,
  formatDuration,
} from "./run-status.js";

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

/**
 * Common API client for frontend requests.
 * Uses relative `/api/...` routed through SvelteKit forwarder.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  tenantId?: string,
): Promise<T> {
  const headers = new Headers(options.headers);

  const effectiveTenant = tenantId ?? getActiveTenantId();
  if (effectiveTenant) {
    headers.set("X-Tenant-Id", effectiveTenant);
  }
  if (!headers.has("X-User-Id")) {
    headers.set("X-User-Id", "demo-user");
  }

  if (options.body && !headers.has("Content-Type")) {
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
      body?.code ?? "api_error",
      body?.message ?? "Something went wrong.",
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
      if (error.errors.length > 0) {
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
        issues: [{ code: "cycle", message: error.message }],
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
  const res = await apiRequest<{ workflow: WorkflowDetail }>(`/api/workflows/${encodeURIComponent(id)}`, {}, tenantId);
  return res.workflow;
}

/** Create a new workflow draft */
export async function createWorkflow(
  draft: WorkflowDraft,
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
  draft: WorkflowDraft,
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

/** Compatible alias for HEAD code */
export async function saveWorkflow(
  id: string,
  definition: WorkflowDraft,
  tenantId?: string,
): Promise<{ workflow: WorkflowResource }> {
  const wf = await updateWorkflow(id, definition, tenantId);
  return { workflow: wf };
}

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

  const body = options.versionNumber ? JSON.stringify({ versionNumber: options.versionNumber }) : undefined;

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

/** Compatible alias for HEAD code */
export async function startRun(
  workflowId: string,
  idempotencyKey?: string,
  tenantId?: string,
): Promise<{ run: RunDetail }> {
  const summary = await startWorkflowRun(workflowId, { idempotencyKey }, tenantId);
  const detail = await getRun(summary.id, tenantId);
  return { run: detail };
}

/** List execution runs */
export async function listRuns(
  params: { workflowId?: string; status?: string; limit?: number; cursor?: string } = {},
  tenantId?: string,
): Promise<{ runs: RunSummary[]; nextCursor: string | null }> {
  const query = new URLSearchParams();
  if (params.workflowId) query.set("workflowId", params.workflowId);
  if (params.status) query.set("status", params.status);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);

  const qs = query.toString();
  const path = qs ? `/api/runs?${qs}` : "/api/runs";
  return await apiRequest<{ runs: RunSummary[]; nextCursor: string | null }>(path, {}, tenantId);
}

/** Get run details and timeline */
export async function getRun(id: string, tenantId?: string): Promise<RunDetail> {
  const res = await apiRequest<{ run: RunDetail }>(`/api/runs/${encodeURIComponent(id)}`, {}, tenantId);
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
