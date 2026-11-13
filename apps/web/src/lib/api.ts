import type { DefinitionIssue, ValidateWorkflowResponse, WorkflowDefinition } from "@workflow/shared";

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
