import type { WorkflowDefinition } from "@workflow/shared";

/**
 * Status names (docs/TEAM_PLAN.md section 6). These mirror the state
 * machines in apps/worker/src/state.ts, which enforce the legal transitions
 * between them; keep the two in sync when statuses change.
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
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** One attempt of one step. Unique per (runId, stepId, attempt). */
export interface StepAttemptDoc {
  id: string;
  tenantId: string;
  runId: string;
  stepId: string;
  attempt: number;
  status: StepStatus;
  output?: Record<string, unknown>;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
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
