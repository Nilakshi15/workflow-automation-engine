
import type {
  DefinitionIssue,
  ValidateWorkflowResponse,
  WorkflowDefinition,
} from "@workflow/shared";

export type ValidationResult =
  | { valid: true; nodeCount: number }
  | {
      valid: false;
      issues: Array<Pick<DefinitionIssue, "message"> & { code: string }>;
    };

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public errors: Array<{
      code?: string;
      message: string;
      nodeId?: string;
      edgeId?: string;
    }> = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Common API client for frontend requests.
 * tenantId must be supplied for tenant-scoped endpoints.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  tenantId?: string,
): Promise<T> {
  const headers = new Headers(options.headers);

  if (tenantId) {
    headers.set("X-Tenant-Id", tenantId);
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

/** Calls POST /api/workflows/validate. */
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
      issues: body.issues.map((issue) => ({
        code: issue.code,
        message: issue.message,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.errors.length > 0) {
        return {
          valid: false,
          issues: error.errors.map((issue) => ({
            code: issue.code ?? error.code,
            message: issue.message,
          })),
        };
      }

      return {
        valid: false,
        issues: [{ code: error.code, message: error.message }],
      };
    }

    return {
      valid: false,
      issues: [
        {
          code: "api_unavailable",
          message: "API is unavailable. Start the API server and try again.",
        },
      ],
    };
  }
}
