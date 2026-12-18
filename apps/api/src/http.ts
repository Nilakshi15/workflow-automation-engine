import type { Response } from "express";

/**
 * Single error body for every non-2xx response (API Contract v1.1
 * Section 7): { code, message, errors? }. `message` is for developers and
 * logs; the UI words its own text from `code`.
 */
export interface ApiErrorBody {
  code: string;
  message: string;
  errors?: Array<{ code?: string; message: string; path?: string; nodeId?: string; edgeId?: string }>;
}

export function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
  errors?: ApiErrorBody["errors"],
): void {
  const body: ApiErrorBody = { code, message };
  if (errors && errors.length > 0) body.errors = errors;
  response.status(status).json(body);
}

/** Map Zod issues to contract errors[] entries with dotted paths. */
export function zodErrors(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues.map((issue) => ({
    message: issue.message,
    path: issue.path.map(String).join(".") || undefined,
  }));
}

export const iso = (date?: Date): string | null => (date ? date.toISOString() : null);
