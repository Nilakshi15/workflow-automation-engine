import type { RunStatus, DefinitionIssue, ValidateWorkflowResponse, WorkflowDefinition } from "@workflow/shared";

export type ValidationResult =
  | { valid: true; nodeCount: number }
  | { valid: false; issues: Array<Pick<DefinitionIssue, "message"> & { code: string }> };

/** Calls POST /api/workflows/validate (proxied to the Express API in dev and preview). */
export async function validateWorkflow(definition: WorkflowDefinition): Promise<ValidationResult> {
  try {
    const response = await fetch("/api/workflows/validate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(definition),
    });
    const body = (await response.json()) as
      | ValidateWorkflowResponse
      | { code: string; message: string; errors?: Array<{ code?: string; message: string }> }
      | { error: string };

    if ("valid" in body) return body;
    // Contract Section 7 error body: { code, message, errors[] }.
    if ("errors" in body && body.errors) {
      return {
        valid: false,
        issues: body.errors.map((e) => ({ code: e.code ?? body.code, message: e.message })),
      };
    }
    if ("code" in body) {
      return { valid: false, issues: [{ code: body.code, message: body.message }] };
    }
    return {
      valid: false,
      issues: [{ code: body.error, message: "The workflow definition is incomplete or malformed." }],
    };
  } catch {
    return {
      valid: false,
      issues: [{ code: "api_unavailable", message: "API is unavailable. Start the API server and try again." }],
    };
  }
}

// ---------------------------------------------------------------------------
// Workflow lifecycle + runs (API Contract v1.1 Sections 4-5).
// Tenant context uses the D4 dev stand-in: demo-tenant / demo-user, which
// the API server seeds and membership-checks in AUTH_MODE=dev.
// ---------------------------------------------------------------------------

export const TENANT_HEADERS = {
  "x-tenant-id": "demo-tenant",
  "x-user-id": "demo-user",
} as const;

export interface WorkflowResource {
  id: string;
  name: string;
  status: "draft" | "published";
  latestVersion: number | null;
  nodes: WorkflowDefinition["nodes"];
  edges: WorkflowDefinition["edges"];
  createdAt: string;
  updatedAt: string;
}

export interface RunStep {
  nodeId: string;
  label: string;
  kind: string;
  status: string;
  attempts: Array<{
    attempt: number;
    kind: "execute" | "compensate";
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
    error: { message: string } | null;
  }>;
}

export interface RunDetail {
  id: string;
  workflowId: string;
  versionNumber: number;
  status: string;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: { message: string } | null;
  steps: RunStep[];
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

export interface RunHistoryResponse {
  runs: RunSummary[];
  nextCursor: string | null;
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", ...TENANT_HEADERS, ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError("api_unavailable", "API is unavailable. Start the API server and try again.", 502);
  }
  const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
  if (!response.ok) {
    throw new ApiError(body.code ?? "internal_error", body.message ?? `Request failed (${response.status}).`, response.status);
  }
  return body as T;
}

export function createWorkflow(definition: WorkflowDefinition): Promise<{ workflow: WorkflowResource }> {
  return apiFetch("/api/workflows", { method: "POST", body: JSON.stringify(definition) });
}

export function saveWorkflow(id: string, definition: WorkflowDefinition): Promise<{ workflow: WorkflowResource }> {
  return apiFetch(`/api/workflows/${id}`, { method: "PUT", body: JSON.stringify(definition) });
}

export function publishWorkflow(id: string): Promise<{
  workflow: WorkflowResource;
  version: { id: string; workflowId: string; versionNumber: number; createdAt: string };
}> {
  return apiFetch(`/api/workflows/${id}/publish`, { method: "POST" });
}

/** Idempotency-Key is generated once per user click (contract 5.2). */
export function startRun(workflowId: string, idempotencyKey: string): Promise<{ run: RunDetail }> {
  return apiFetch(`/api/workflows/${workflowId}/runs`, {
    method: "POST",
    headers: { "idempotency-key": idempotencyKey },
  });
}

export function getRun(runId: string): Promise<{ run: RunDetail }> {
  return apiFetch(`/api/runs/${runId}`);
}

export function listRuns(params: {
  status?: RunStatus;
  workflowId?: string;
  limit?: number;
  cursor?: string;
} = {}): Promise<RunHistoryResponse> {
  const query = new URLSearchParams();

  if (params.status) query.set("status", params.status);
  if (params.workflowId) query.set("workflowId", params.workflowId);
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return apiFetch(`/api/runs${suffix}`);
}
export function cancelRun(runId: string): Promise<{ run: RunDetail }> {
  return apiFetch(`/api/runs/${runId}/cancel`, { method: "POST" });
}

export const TERMINAL_RUN_STATUSES = new Set(["succeeded", "failed", "compensated", "cancelled"]);
