/**
 * Run/step status helpers for the web UI (Member 1).
 *
 * Single place that knows which statuses are terminal (stop polling),
 * how a status reads to a user, and which badge tone it gets — so the
 * runs list, run detail timeline, and studio never drift apart.
 * Status values themselves come from @workflow/shared (contract §6).
 */

/** Run statuses after which polling must stop (contract §6 + D6). */
export const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  "succeeded",
  "failed",
  "compensated",
  "cancelled",
]);

export function isTerminalRun(status: string | null | undefined): boolean {
  return status != null && TERMINAL_RUN_STATUSES.has(status);
}

/** Should the run-detail page keep polling? Only for live runs. */
export function shouldPollRun(status: string | null | undefined): boolean {
  return status != null && !isTerminalRun(status);
}

const LABELS: Record<string, string> = {
  pending: "Pending",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  compensating: "Compensating",
  compensated: "Compensated",
  cancelled: "Cancelled",
  skipped: "Skipped",
};

/** Human label for any run/step/attempt status; unknown values pass through. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return "Unknown";
  return LABELS[status] ?? status;
}

export type BadgeTone = "success" | "danger" | "warning" | "info" | "neutral";

/** Badge tone per status, mapped to the app's badge-* CSS classes. */
export function statusTone(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "succeeded":
      return "success";
    case "failed":
      return "danger";
    case "running":
    case "compensating":
      return "info";
    case "compensated":
    case "cancelled":
      return "warning";
    default:
      return "neutral";
  }
}

/** Duration between two ISO timestamps in ms; null when either is missing/invalid. */
export function durationMs(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
): number | null {
  if (!startedAt || !finishedAt) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(finishedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return end - start;
}

/** Compact duration for the timeline: "850ms", "2.3s", "1m 04s". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}
