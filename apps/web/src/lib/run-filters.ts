import { RUN_STATUSES } from "@workflow/shared";
import type { RunSummary } from "./api.js";

export const RUN_STATUS_FILTERS = ["all", ...RUN_STATUSES] as const;
export type RunStatusFilter = (typeof RUN_STATUS_FILTERS)[number];

export type DatePreset = "all" | "24h" | "7d" | "30d" | "custom";

export interface RunFilterState {
  status: RunStatusFilter;
  workflowId: string;
  search: string;
  datePreset: DatePreset;
  fromDate: string;
  toDate: string;
}

export function createDefaultRunFilters(): RunFilterState {
  return {
    status: "all",
    workflowId: "",
    search: "",
    datePreset: "all",
    fromDate: "",
    toDate: "",
  };
}

export function hasActiveRunFilters(filters: RunFilterState): boolean {
  return (
    filters.status !== "all" ||
    filters.workflowId.trim() !== "" ||
    filters.search.trim() !== "" ||
    filters.datePreset !== "all" ||
    filters.fromDate.trim() !== "" ||
    filters.toDate.trim() !== ""
  );
}

export function countActiveRunFilters(filters: RunFilterState): number {
  let count = 0;
  if (filters.status !== "all") count++;
  if (filters.workflowId.trim() !== "") count++;
  if (filters.search.trim() !== "") count++;
  if (
    filters.datePreset !== "all" ||
    filters.fromDate.trim() !== "" ||
    filters.toDate.trim() !== ""
  ) {
    count++;
  }
  return count;
}

/**
 * Builds query parameters strictly matching GET /api/runs in apps/api/src/workflows/routes.ts
 * (supported params: status, workflowId, limit, cursor).
 */
export function buildListRunsParams(
  filters: Pick<RunFilterState, "status" | "workflowId">,
  options: { limit?: number; cursor?: string | null } = {},
): {
  status?: string;
  workflowId?: string;
  limit: number;
  cursor?: string;
} {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25), 1), 100);
  const params: {
    status?: string;
    workflowId?: string;
    limit: number;
    cursor?: string;
  } = { limit };

  if (filters.status !== "all") {
    params.status = filters.status;
  }
  const wf = filters.workflowId.trim();
  if (wf) {
    params.workflowId = wf;
  }
  if (options.cursor) {
    params.cursor = options.cursor;
  }

  return params;
}

function parseLocalDateStartMs(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function parseLocalDateEndMs(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 23, 59, 59, 999);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function resolveDateBounds(
  filters: Pick<RunFilterState, "datePreset" | "fromDate" | "toDate">,
  now: Date = new Date(),
): { startMs: number | null; endMs: number | null } {
  const nowMs = now.getTime();
  switch (filters.datePreset) {
    case "24h":
      return { startMs: nowMs - 24 * 60 * 60 * 1000, endMs: nowMs };
    case "7d":
      return { startMs: nowMs - 7 * 24 * 60 * 60 * 1000, endMs: nowMs };
    case "30d":
      return { startMs: nowMs - 30 * 24 * 60 * 60 * 1000, endMs: nowMs };
    case "custom":
      return {
        startMs: filters.fromDate ? parseLocalDateStartMs(filters.fromDate) : null,
        endMs: filters.toDate ? parseLocalDateEndMs(filters.toDate) : null,
      };
    case "all":
    default:
      return { startMs: null, endMs: null };
  }
}

/**
 * Applies client-side search (Run ID, Workflow ID, or Workflow Name) and date bounds
 * to runs fetched from the backend without inventing unsupported API parameters.
 */
export function filterRunsClient(
  runs: RunSummary[],
  filters: RunFilterState,
  workflowNamesById?: ReadonlyMap<string, string>,
  now: Date = new Date(),
): RunSummary[] {
  const needle = filters.search.trim().toLowerCase();
  const { startMs, endMs } = resolveDateBounds(filters, now);
  const wfFilter = filters.workflowId.trim();

  return runs.filter((run) => {
    if (filters.status !== "all" && run.status !== filters.status) {
      return false;
    }

    if (wfFilter && run.workflowId !== wfFilter) {
      return false;
    }

    if (needle) {
      const wfName = workflowNamesById?.get(run.workflowId)?.toLowerCase() ?? "";
      const matchesId = run.id.toLowerCase().includes(needle);
      const matchesWorkflowId = run.workflowId.toLowerCase().includes(needle);
      const matchesWorkflowName = wfName.includes(needle);
      if (!matchesId && !matchesWorkflowId && !matchesWorkflowName) {
        return false;
      }
    }

    if (startMs !== null || endMs !== null) {
      const refIso = run.startedAt ?? run.createdAt;
      const refMs = Date.parse(refIso);
      if (Number.isNaN(refMs)) {
        return false;
      }
      if (startMs !== null && refMs < startMs) {
        return false;
      }
      if (endMs !== null && refMs > endMs) {
        return false;
      }
    }

    return true;
  });
}
