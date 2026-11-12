import type { WorkflowDefinition } from "@workflow/shared";
import type {
  AuditEventDoc,
  RunDoc,
  RunStatus,
  StepAttemptDoc,
  StepStatus,
  WorkflowDoc,
  WorkflowVersionDoc,
} from "./types.js";

/**
 * The tenant-scoped repository (Member 4). This is the ONLY persistence API
 * the API and worker may use: every method takes `tenantId` as its first
 * argument, and a document owned by another tenant behaves exactly like a
 * document that does not exist (null / empty), so cross-tenant access leaks
 * nothing. Routes and handlers must never build raw Mongo queries.
 */

export interface CreateRunInput {
  workflowId: string;
  version: number;
  idempotencyKey: string;
}

export interface StepAttemptPatch {
  status: StepStatus;
  output?: Record<string, unknown>;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface WorkflowRepository {
  /** Create a workflow whose draft is the given (shared-schema-valid) definition. */
  createWorkflow(tenantId: string, name: string, draft: WorkflowDefinition): Promise<WorkflowDoc>;
  listWorkflows(tenantId: string): Promise<WorkflowDoc[]>;
  getWorkflow(tenantId: string, workflowId: string): Promise<WorkflowDoc | null>;
  /** Replace the draft. Published versions are never touched by this. */
  updateDraft(tenantId: string, workflowId: string, draft: WorkflowDefinition): Promise<WorkflowDoc | null>;
  /**
   * Freeze the current draft as the next immutable version
   * (latestVersion + 1) and return it. Returns null if the workflow does
   * not exist for this tenant.
   */
  publishVersion(tenantId: string, workflowId: string, publishedBy: string): Promise<WorkflowVersionDoc | null>;
  getVersion(tenantId: string, workflowId: string, version: number): Promise<WorkflowVersionDoc | null>;
  listVersions(tenantId: string, workflowId: string): Promise<WorkflowVersionDoc[]>;

  /**
   * Create a run, or return the existing one when the same tenant reuses
   * an idempotency key. `created` says which happened, so the API can avoid
   * enqueueing a duplicate job.
   */
  createRun(tenantId: string, input: CreateRunInput): Promise<{ run: RunDoc; created: boolean }>;
  getRun(tenantId: string, runId: string): Promise<RunDoc | null>;
  listRuns(tenantId: string, filter?: { status?: RunStatus }): Promise<RunDoc[]>;
  /** Set a run's status. Callers must guard the transition with worker state.ts. */
  updateRunStatus(tenantId: string, runId: string, status: RunStatus): Promise<RunDoc | null>;

  /**
   * Create or update the attempt keyed by (runId, stepId, attempt). A
   * duplicate BullMQ delivery updates the same attempt instead of creating
   * a second one. Returns null when the run is not this tenant's.
   */
  upsertStepAttempt(
    tenantId: string,
    runId: string,
    stepId: string,
    attempt: number,
    patch: StepAttemptPatch,
  ): Promise<StepAttemptDoc | null>;
  listStepAttempts(tenantId: string, runId: string): Promise<StepAttemptDoc[]>;

  recordAuditEvent(
    tenantId: string,
    event: { actorId: string; type: string; subjectId: string; payload?: Record<string, unknown> },
  ): Promise<AuditEventDoc>;
  listAuditEvents(tenantId: string, subjectId?: string): Promise<AuditEventDoc[]>;
}
