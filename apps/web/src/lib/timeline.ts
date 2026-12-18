import type { RunDetail, StepAttempt, StepExecutionDetail } from "./api.js";
import type { StepKind } from "@workflow/shared";

export type TimelineItemKind =
  | "run_created"
  | "run_started"
  | "step_attempt"
  | "cancellation_requested"
  | "run_finished";

export interface TimelineItem {
  id: string;
  kind: TimelineItemKind;
  title: string;
  subtitle?: string;
  status: string;
  timestamp: string | null;
  formattedTime: string;
  duration?: string;
  nodeId?: string;
  stepLabel?: string;
  stepKind?: StepKind;
  attemptNumber?: number;
  attemptKind?: "execute" | "compensate";
  isRetry?: boolean;
  isCompensation?: boolean;
  error?: { message?: string } | null;
  rawAttempt?: StepAttempt;
}

export function formatTimelineDate(isoStr: string | null): string {
  if (!isoStr) return "-";
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return isoStr;
  }
}

export function calculateDuration(start: string | null, finish: string | null): string {
  if (!start) return "-";
  try {
    const startTime = new Date(start).getTime();
    if (isNaN(startTime)) return "-";
    const finishTime = finish ? new Date(finish).getTime() : Date.now();
    if (isNaN(finishTime)) return "-";
    const diff = Math.max(0, finishTime - startTime);
    if (diff < 1000) return `${diff}ms`;
    if (diff < 60000) return `${(diff / 1000).toFixed(1)}s`;
    return `${Math.floor(diff / 60000)}m ${Math.floor((diff % 60000) / 1000)}s`;
  } catch {
    return "-";
  }
}

export const STATUS_ICONS: Record<string, string> = {
  pending: "○",
  running: "◐",
  succeeded: "✓",
  failed: "✕",
  compensating: "↩",
  compensated: "↩",
  cancelled: "■",
  skipped: "»",
};

export const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  compensating: "Compensating",
  compensated: "Compensated",
  cancelled: "Cancelled",
  skipped: "Skipped",
};

export function getStatusIcon(status: string): string {
  return STATUS_ICONS[status] ?? "○";
}

export function getStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const KIND_PRIORITY: Record<TimelineItemKind, number> = {
  run_created: 1,
  run_started: 2,
  step_attempt: 3,
  cancellation_requested: 4,
  run_finished: 5,
};

/**
 * Builds a chronological list of timeline items from actual backend run details.
 * Preserves separate attempts, handles retries and compensation, avoids duplicates,
 * and maintains stable chronological sorting with deterministic tie-breaking.
 */
export function buildExecutionTimeline(run: RunDetail): TimelineItem[] {
  const items: TimelineItem[] = [];
  const seenIds = new Set<string>();

  // 1. Run Created
  if (run.createdAt) {
    const id = `run-created-${run.id}`;
    seenIds.add(id);
    items.push({
      id,
      kind: "run_created",
      title: "Run Created",
      subtitle: `Workflow ${run.workflowId} (v${run.versionNumber})`,
      status: "pending",
      timestamp: run.createdAt,
      formattedTime: formatTimelineDate(run.createdAt),
    });
  }

  // 2. Run Started
  if (run.startedAt) {
    const id = `run-started-${run.id}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);
      items.push({
        id,
        kind: "run_started",
        title: "Run Execution Started",
        subtitle: `Dispatched to worker queue`,
        status: "running",
        timestamp: run.startedAt,
        formattedTime: formatTimelineDate(run.startedAt),
      });
    }
  }

  // 3. Step Attempts (both execute and compensate)
  if (Array.isArray(run.steps)) {
    for (const step of run.steps) {
      if (!Array.isArray(step.attempts)) continue;

      for (const attempt of step.attempts) {
        const id = `attempt-${step.nodeId}-${attempt.kind}-${attempt.attempt}`;
        if (seenIds.has(id)) continue;
        seenIds.add(id);

        const isRetry = attempt.kind === "execute" && attempt.attempt > 1;
        const isCompensation = attempt.kind === "compensate";

        let title = `${step.label} (${step.nodeId})`;
        if (isCompensation) {
          title = `[Compensate] ${step.label} (${step.nodeId})`;
        } else if (isRetry) {
          title = `[Retry #${attempt.attempt}] ${step.label} (${step.nodeId})`;
        }

        const subtitleParts: string[] = [];
        subtitleParts.push(isCompensation ? `Compensate attempt #${attempt.attempt}` : `Attempt #${attempt.attempt}`);
        if (step.kind) subtitleParts.push(`Kind: ${step.kind}`);

        const duration = attempt.startedAt
          ? calculateDuration(attempt.startedAt, attempt.finishedAt)
          : undefined;

        items.push({
          id,
          kind: "step_attempt",
          title,
          subtitle: subtitleParts.join(" · "),
          status: attempt.status,
          timestamp: attempt.startedAt ?? step.attempts[0]?.startedAt ?? run.startedAt ?? run.createdAt,
          formattedTime: formatTimelineDate(attempt.startedAt),
          duration,
          nodeId: step.nodeId,
          stepLabel: step.label,
          stepKind: step.kind,
          attemptNumber: attempt.attempt,
          attemptKind: attempt.kind,
          isRetry,
          isCompensation,
          error: attempt.error,
          rawAttempt: attempt,
        });
      }
    }
  }

  // 4. Cancellation Requested (if requested and run is still running or finished)
  if (run.cancelRequested) {
    const id = `cancel-requested-${run.id}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);
      items.push({
        id,
        kind: "cancellation_requested",
        title: "Cancellation Requested",
        subtitle: "Worker requested to halt execution gracefully at next safe checkpoint",
        status: "cancelled",
        timestamp: run.finishedAt ?? run.startedAt ?? run.createdAt,
        formattedTime: formatTimelineDate(run.finishedAt ?? run.startedAt ?? run.createdAt),
      });
    }
  }

  // 5. Run Finished (if finishedAt exists or terminal status)
  const isTerminal = ["succeeded", "failed", "compensated", "cancelled"].includes(run.status);
  if (isTerminal || run.finishedAt) {
    const id = `run-finished-${run.id}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);

      let finishedTitle = `Run ${getStatusLabel(run.status)}`;
      if (run.status === "compensated") {
        finishedTitle = "Run Failed — Compensated Successfully (Saga Rollback)";
      } else if (run.status === "failed") {
        finishedTitle = "Run Failed";
      }

      items.push({
        id,
        kind: "run_finished",
        title: finishedTitle,
        subtitle: `Total duration: ${calculateDuration(run.startedAt || run.createdAt, run.finishedAt)}`,
        status: run.status,
        timestamp: run.finishedAt ?? run.startedAt ?? run.createdAt,
        formattedTime: formatTimelineDate(run.finishedAt),
        duration: calculateDuration(run.startedAt || run.createdAt, run.finishedAt),
        error: run.error,
      });
    }
  }

  // Chronological sort with deterministic tie-breaking
  items.sort((a, b) => {
    const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;

    if (timeA !== timeB && !isNaN(timeA) && !isNaN(timeB) && timeA > 0 && timeB > 0) {
      return timeA - timeB;
    }

    // Tie-breaker: by kind priority
    const prioDiff = KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
    if (prioDiff !== 0) return prioDiff;

    // Tie-breaker for step attempts: by attempt kind, then attempt number
    if (a.kind === "step_attempt" && b.kind === "step_attempt") {
      if (a.attemptKind !== b.attemptKind) {
        return a.attemptKind === "execute" ? -1 : 1;
      }
      return (a.attemptNumber ?? 1) - (b.attemptNumber ?? 1);
    }

    return a.id.localeCompare(b.id);
  });

  return items;
}
