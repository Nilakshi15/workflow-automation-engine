/**
 * Run and step-attempt state machines (Member 3 — Orchestration).
 *
 * Status names are the ones agreed in docs/TEAM_PLAN.md section 6. The worker
 * (and, in Week 3, the persistence layer) must move runs and step attempts
 * only through the transitions declared here, so an illegal jump such as
 * `pending -> succeeded` fails loudly instead of corrupting run history.
 */

export const RUN_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "compensating",
  "compensated",
  "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const STEP_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "compensated",
  "skipped",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** Allowed next states for a workflow run. Terminal states map to []. */
export const RUN_TRANSITIONS: Record<RunStatus, readonly RunStatus[]> = {
  pending: ["running", "cancelled"],
  running: ["succeeded", "failed", "compensating", "cancelled"],
  // A failed run either stays failed (nothing to undo) or compensates.
  failed: ["compensating"],
  compensating: ["compensated", "failed"],
  succeeded: [],
  compensated: [],
  cancelled: [],
};

/** Allowed next states for a single step attempt. */
export const STEP_TRANSITIONS: Record<StepStatus, readonly StepStatus[]> = {
  pending: ["running", "skipped"],
  // failed -> running is a retry; succeeded -> compensated is saga undo.
  running: ["succeeded", "failed"],
  failed: ["running", "skipped"],
  succeeded: ["compensated"],
  compensated: [],
  skipped: [],
};

export function canRunTransition(from: RunStatus, to: RunStatus): boolean {
  return RUN_TRANSITIONS[from].includes(to);
}

export function canStepTransition(from: StepStatus, to: StepStatus): boolean {
  return STEP_TRANSITIONS[from].includes(to);
}

export function assertRunTransition(from: RunStatus, to: RunStatus): void {
  if (!canRunTransition(from, to)) {
    throw new Error(`Illegal run transition: ${from} -> ${to}.`);
  }
}

export function assertStepTransition(from: StepStatus, to: StepStatus): void {
  if (!canStepTransition(from, to)) {
    throw new Error(`Illegal step transition: ${from} -> ${to}.`);
  }
}

export function isTerminalRunStatus(status: RunStatus): boolean {
  return RUN_TRANSITIONS[status].length === 0;
}

export function isTerminalStepStatus(status: StepStatus): boolean {
  return STEP_TRANSITIONS[status].length === 0;
}
