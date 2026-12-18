import type { AttemptStatus, RunStatus, StepStatus, WorkflowDefinition } from "@workflow/shared";

/**
 * Status names (API Contract v1.1 Section 6) live in @workflow/shared as
 * the single source of truth; they are re-exported here so data-layer
 * consumers keep one import. The worker state machines
 * (apps/worker/src/state.ts) enforce the legal transitions between them.
 */
export {
  RUN_STATUSES,
  STEP_STATUSES,
  ATTEMPT_STATUSES,
  type RunStatus,
  type StepStatus,
  type AttemptStatus,
} from "@workflow/shared";

/** A tenant. Every other tenant-owned document carries this id. */
export interface Organization {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export type MembershipRole = "owner" | "member";

export interface Membership {
  id: string;
  tenantId: string;
  userId: string;
  role: MembershipRole;
  createdAt: Date;
}

/** A workflow and its current editable draft. */
export interface WorkflowDoc {
  id: string;
  tenantId: string;
  name: string;
  draft: WorkflowDefinition;
  /** Highest published version number; 0 means never published. */
  latestVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

/** An immutable published version. Never updated or deleted after insert. */
export interface WorkflowVersionDoc {
  id: string;
  tenantId: string;
  workflowId: string;
  version: number;
  definition: WorkflowDefinition;
  publishedAt: Date;
  publishedBy: string;
}

export interface RunDoc {
  id: string;
  tenantId: string;
  workflowId: string;
  version: number;
  status: RunStatus;
  /** Client-supplied key making repeated start requests safe. */
  idempotencyKey: string;
  /** Cooperative cancellation flag (contract 5.5/D7): the worker polls it. */
  cancelRequested: boolean;
  /** Terminal failure summary for the run timeline, or null. */
  error: { message: string } | null;
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** Whether an attempt executed a step or compensated (rolled back) one. */
export type AttemptKind = "execute" | "compensate";

/**
 * One attempt of one step (contract 5.4). Unique per
 * (runId, stepId, kind, attempt): a compensation is attempt 1 of kind
 * "compensate" even when the step already has execute attempts.
 * `status` uses the Attempt status enum (running | succeeded | failed).
 */
export interface StepAttemptDoc {
  id: string;
  tenantId: string;
  runId: string;
  stepId: string;
  kind: AttemptKind;
  attempt: number;
  status: AttemptStatus;
  output?: Record<string, unknown>;
  error?: { message: string };
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Current state of one step within a run (contract 5.4 `steps[]`). This is
 * what the orchestrator reads on resume to skip steps already
 * succeeded/skipped, and what the run timeline renders.
 */
export interface StepStateDoc {
  id: string;
  tenantId: string;
  runId: string;
  stepId: string;
  /** Step kind from the published version (trigger, wait, ...). */
  stepKind: string;
  label?: string;
  status: StepStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Append-only audit record, e.g. `workflow.published`, `run.started`. */
export interface AuditEventDoc {
  id: string;
  tenantId: string;
  actorId: string;
  type: string;
  subjectId: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}
