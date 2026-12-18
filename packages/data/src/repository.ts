import type { WorkflowDefinition } from "@workflow/shared";
import type {
  AttemptKind,
  Membership,
  MembershipRole,
  Organization,
  AttemptStatus,
  AuditEventDoc,
  RunDoc,
  RunStatus,
  StepAttemptDoc,
  StepStateDoc,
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
  /** execute = ran the step; compensate = rolled it back (contract 5.4). */
  kind: AttemptKind;
  status: AttemptStatus;
  output?: Record<string, unknown>;
  error?: { message: string };
  startedAt?: Date;
  finishedAt?: Date;
}

export interface WorkflowRepository {
  /** Liveness probe for readiness checks; resolves false (never throws) when the store is unreachable. */
  ping(): Promise<boolean>;

  /** Create a tenant organization. `id` may be pinned for seeded/demo data. */
  createOrganization(name: string, id?: string): Promise<Organization>;
  getOrganization(tenantId: string): Promise<Organization | null>;
  /** Add a user to a tenant. Unique per (tenantId, userId). */
  createMembership(tenantId: string, userId: string, role: MembershipRole): Promise<Membership>;
  getMembership(tenantId: string, userId: string): Promise<Membership | null>;
  listMemberships(tenantId: string): Promise<Membership[]>;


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
  /** Look up a run by its idempotency key (start-run endpoint, 5.2). */
  getRunByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<RunDoc | null>;
  listRuns(tenantId: string, filter?: { status?: RunStatus; workflowId?: string }): Promise<RunDoc[]>;
  /**
   * Set a run's status (and optionally its terminal error). Callers must
   * guard the transition with the worker state machine (state.ts).
   */
  updateRunStatus(
    tenantId: string,
    runId: string,
    status: RunStatus,
    patch?: { error?: { message: string } | null },
  ): Promise<RunDoc | null>;
  /**
   * Cooperative cancellation (contract 5.5): set cancelRequested. The run's
   * status only becomes `cancelled` when the worker stops at a safe point.
   */
  requestRunCancellation(tenantId: string, runId: string): Promise<RunDoc | null>;

  /**
   * Create or update the attempt keyed by (runId, stepId, kind, attempt).
   * A duplicate BullMQ delivery updates the same attempt instead of
   * creating a second one. Returns null when the run is not this tenant's.
   */
  upsertStepAttempt(
    tenantId: string,
    runId: string,
    stepId: string,
    attempt: number,
    patch: StepAttemptPatch,
  ): Promise<StepAttemptDoc | null>;
  listStepAttempts(tenantId: string, runId: string): Promise<StepAttemptDoc[]>;

  /**
   * Record a step's current status within a run. The orchestrator reads
   * these back on resume (skipping succeeded/skipped steps) and the run
   * timeline (contract 5.4 steps[]) renders them.
   */
  recordStepStatus(
    tenantId: string,
    runId: string,
    stepId: string,
    stepKind: string,
    status: StepStatus,
    label?: string,
  ): Promise<StepStateDoc | null>;
  listStepStates(tenantId: string, runId: string): Promise<StepStateDoc[]>;

  /**
   * SYSTEM-LEVEL (worker recovery only, not tenant-facing): runs in a
   * non-terminal execution state whose `updatedAt` is older than
   * `before`. The worker uses this on startup to resume runs whose job
   * was lost (Redis flush, crash between create and enqueue). Callers
   * must re-scope every subsequent operation by the run's own tenantId.
   */
  listStaleRuns(before: Date): Promise<RunDoc[]>;

  /**
   * Heartbeat: refresh a run's `updatedAt` without changing its status.
   * The worker calls this at step boundaries so a legitimately
   * long-running run never looks stale to the recovery sweep.
   */
  touchRun(tenantId: string, runId: string): Promise<void>;

  recordAuditEvent(
    tenantId: string,
    event: { actorId: string; type: string; subjectId: string; payload?: Record<string, unknown> },
  ): Promise<AuditEventDoc>;
  listAuditEvents(tenantId: string, subjectId?: string): Promise<AuditEventDoc[]>;
}
