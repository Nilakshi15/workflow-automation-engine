import { randomUUID } from "node:crypto";
import { workflowDefinitionSchema, workflowDraftSchema } from "@workflow/shared";
import type { WorkflowRepository, CreateRunInput, StepAttemptPatch } from "./repository.js";
import type {
  AuditEventDoc,
  Membership,
  MembershipRole,
  Organization,
  RunDoc,
  RunStatus,
  StepAttemptDoc,
  StepStateDoc,
  StepStatus,
  WorkflowDoc,
  WorkflowVersionDoc,
} from "./types.js";

/** Deep clone so callers can never mutate stored documents (or versions). */
const clone = <T>(value: T): T => structuredClone(value);

function assertValidDefinition(definition: unknown): void {
  const parsed = workflowDefinitionSchema.safeParse(definition);
  if (!parsed.success) {
    throw new Error(`Invalid workflow definition: ${parsed.error.issues[0]?.message ?? "unknown error"}`);
  }
}

/** Drafts may be incomplete (D3): zero nodes allowed, schema only. */
function assertValidDraft(definition: unknown): void {
  const parsed = workflowDraftSchema.safeParse(definition);
  if (!parsed.success) {
    throw new Error(`Invalid workflow draft: ${parsed.error.issues[0]?.message ?? "unknown error"}`);
  }
}

/**
 * In-memory WorkflowRepository. Used by tests (including the tenant
 * isolation suite) and local development without Docker; it implements the
 * exact same contract as the MongoDB repository in mongo.ts, including
 * tenant scoping, immutable versions, run idempotency keys, and the
 * (runId, stepId, attempt) attempt key. Documents are cloned in and out so
 * stored state cannot be mutated through a returned reference.
 */
export class InMemoryWorkflowRepository implements WorkflowRepository {
  private workflows = new Map<string, WorkflowDoc>();
  private versions = new Map<string, WorkflowVersionDoc>();
  private runs = new Map<string, RunDoc>();
  private attempts = new Map<string, StepAttemptDoc>();
  private auditEvents = new Map<string, AuditEventDoc>();
  private stepStates = new Map<string, StepStateDoc>();
  private organizations = new Map<string, Organization>();
  private memberships = new Map<string, Membership>();

  /** Storage key that always includes the tenant (attempts key on the run instead). */
  private key(tenantId: string, id: string): string {
    return `${tenantId}:${id}`;
  }

  async createOrganization(name: string, id?: string): Promise<Organization> {
    const now = new Date();
    const doc: Organization = { id: id ?? randomUUID(), name, createdAt: now, updatedAt: now };
    this.organizations.set(doc.id, doc);
    return clone(doc);
  }

  async getOrganization(tenantId: string): Promise<Organization | null> {
    const doc = this.organizations.get(tenantId);
    return doc ? clone(doc) : null;
  }

  async createMembership(tenantId: string, userId: string, role: MembershipRole): Promise<Membership> {
    const existing = await this.getMembership(tenantId, userId);
    if (existing) return existing;
    const doc: Membership = { id: randomUUID(), tenantId, userId, role, createdAt: new Date() };
    this.memberships.set(`${tenantId}:${userId}`, doc);
    return clone(doc);
  }

  async getMembership(tenantId: string, userId: string): Promise<Membership | null> {
    const doc = this.memberships.get(`${tenantId}:${userId}`);
    return doc ? clone(doc) : null;
  }

  async listMemberships(tenantId: string): Promise<Membership[]> {
    return [...this.memberships.values()].filter((m) => m.tenantId === tenantId).map(clone);
  }

  async createWorkflow(tenantId: string, name: string, draft: WorkflowDoc["draft"]): Promise<WorkflowDoc> {
    assertValidDraft(draft);
    const now = new Date();
    const doc: WorkflowDoc = {
      id: randomUUID(),
      tenantId,
      name,
      draft: clone(draft),
      latestVersion: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.workflows.set(this.key(tenantId, doc.id), doc);
    return clone(doc);
  }

  async listWorkflows(tenantId: string): Promise<WorkflowDoc[]> {
    return [...this.workflows.values()].filter((w) => w.tenantId === tenantId).map(clone);
  }

  async getWorkflow(tenantId: string, workflowId: string): Promise<WorkflowDoc | null> {
    const doc = this.workflows.get(this.key(tenantId, workflowId));
    return doc ? clone(doc) : null;
  }

  async updateDraft(tenantId: string, workflowId: string, draft: WorkflowDoc["draft"]): Promise<WorkflowDoc | null> {
    assertValidDraft(draft);
    const doc = this.workflows.get(this.key(tenantId, workflowId));
    if (!doc) return null;
    doc.name = draft.name;
    doc.draft = clone(draft);
    doc.updatedAt = new Date();
    return clone(doc);
  }

  async publishVersion(tenantId: string, workflowId: string, publishedBy: string): Promise<WorkflowVersionDoc | null> {
    const doc = this.workflows.get(this.key(tenantId, workflowId));
    if (!doc) return null;
    // Publishing requires a complete, schema-valid definition (D3).
    assertValidDefinition(doc.draft);
    const version: WorkflowVersionDoc = {
      id: randomUUID(),
      tenantId,
      workflowId,
      version: doc.latestVersion + 1,
      // Freeze a copy: later draft edits must never change this document.
      definition: clone(doc.draft),
      publishedAt: new Date(),
      publishedBy,
    };
    doc.latestVersion = version.version;
    doc.updatedAt = new Date();
    this.versions.set(this.key(tenantId, version.id), version);
    return clone(version);
  }

  async getVersion(tenantId: string, workflowId: string, version: number): Promise<WorkflowVersionDoc | null> {
    const doc = [...this.versions.values()].find(
      (v) => v.tenantId === tenantId && v.workflowId === workflowId && v.version === version,
    );
    return doc ? clone(doc) : null;
  }

  async listVersions(tenantId: string, workflowId: string): Promise<WorkflowVersionDoc[]> {
    return [...this.versions.values()]
      .filter((v) => v.tenantId === tenantId && v.workflowId === workflowId)
      .sort((a, b) => a.version - b.version)
      .map(clone);
  }

  async createRun(tenantId: string, input: CreateRunInput): Promise<{ run: RunDoc; created: boolean }> {
    const existing = [...this.runs.values()].find(
      (r) => r.tenantId === tenantId && r.idempotencyKey === input.idempotencyKey,
    );
    if (existing) return { run: clone(existing), created: false };

    const workflow = await this.getWorkflow(tenantId, input.workflowId);
    if (!workflow) throw new Error("Workflow not found for this tenant.");
    const version = await this.getVersion(tenantId, input.workflowId, input.version);
    if (!version) throw new Error("Workflow version not found for this tenant.");

    const now = new Date();
    const run: RunDoc = {
      id: randomUUID(),
      tenantId,
      workflowId: input.workflowId,
      version: input.version,
      status: "pending",
      idempotencyKey: input.idempotencyKey,
      cancelRequested: false,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    this.runs.set(this.key(tenantId, run.id), run);
    return { run: clone(run), created: true };
  }

  async getRun(tenantId: string, runId: string): Promise<RunDoc | null> {
    const run = this.runs.get(this.key(tenantId, runId));
    return run ? clone(run) : null;
  }

  async getRunByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<RunDoc | null> {
    const run = [...this.runs.values()].find(
      (r) => r.tenantId === tenantId && r.idempotencyKey === idempotencyKey,
    );
    return run ? clone(run) : null;
  }

  async listRuns(tenantId: string, filter?: { status?: RunStatus; workflowId?: string }): Promise<RunDoc[]> {
    return [...this.runs.values()]
      .filter(
        (r) =>
          r.tenantId === tenantId &&
          (!filter?.status || r.status === filter.status) &&
          (!filter?.workflowId || r.workflowId === filter.workflowId),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(clone);
  }

  async updateRunStatus(
    tenantId: string,
    runId: string,
    status: RunStatus,
    patch?: { error?: { message: string } | null },
  ): Promise<RunDoc | null> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return null;
    run.status = status;
    if (patch && "error" in patch) run.error = patch.error ?? null;
    run.updatedAt = new Date();
    if (status === "running" && !run.startedAt) run.startedAt = run.updatedAt;
    if (["succeeded", "failed", "compensated", "cancelled"].includes(status)) run.finishedAt = run.updatedAt;
    return clone(run);
  }

  async requestRunCancellation(tenantId: string, runId: string): Promise<RunDoc | null> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return null;
    run.cancelRequested = true;
    run.updatedAt = new Date();
    return clone(run);
  }

  async upsertStepAttempt(
    tenantId: string,
    runId: string,
    stepId: string,
    attempt: number,
    patch: StepAttemptPatch,
  ): Promise<StepAttemptDoc | null> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return null;
    // Idempotency key from docs/DATA_MODEL.md: runId + stepId + kind + attempt.
    const attemptKey = `${runId}:${stepId}:${patch.kind}:${attempt}`;
    const now = new Date();
    const existing = this.attempts.get(attemptKey);
    if (existing) {
      Object.assign(existing, clone(patch), { updatedAt: now });
      return clone(existing);
    }
    const doc: StepAttemptDoc = {
      id: randomUUID(),
      tenantId,
      runId,
      stepId,
      attempt,
      ...clone(patch),
      createdAt: now,
      updatedAt: now,
    };
    this.attempts.set(attemptKey, doc);
    return clone(doc);
  }

  async listStepAttempts(tenantId: string, runId: string): Promise<StepAttemptDoc[]> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return [];
    return [...this.attempts.values()]
      .filter((a) => a.tenantId === tenantId && a.runId === runId)
      .sort(
        (a, b) =>
          a.stepId.localeCompare(b.stepId) || a.kind.localeCompare(b.kind) || a.attempt - b.attempt,
      )
      .map(clone);
  }

  async recordStepStatus(
    tenantId: string,
    runId: string,
    stepId: string,
    stepKind: string,
    status: StepStatus,
    label?: string,
  ): Promise<StepStateDoc | null> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return null;
    const stateKey = `${runId}:${stepId}`;
    const now = new Date();
    const existing = this.stepStates.get(stateKey);
    if (existing) {
      existing.status = status;
      existing.stepKind = stepKind;
      if (label !== undefined) existing.label = label;
      existing.updatedAt = now;
      return clone(existing);
    }
    const doc: StepStateDoc = {
      id: randomUUID(), tenantId, runId, stepId, stepKind, label, status, createdAt: now, updatedAt: now,
    };
    this.stepStates.set(stateKey, doc);
    return clone(doc);
  }

  async listStepStates(tenantId: string, runId: string): Promise<StepStateDoc[]> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (!run) return [];
    return [...this.stepStates.values()]
      .filter((s) => s.tenantId === tenantId && s.runId === runId)
      .map(clone);
  }

  async ping(): Promise<boolean> {
    return true; // in-memory store is always reachable
  }

  async listStaleRuns(before: Date): Promise<RunDoc[]> {
    const live = new Set(["pending", "running", "compensating"]);
    return [...this.runs.values()]
      .filter((r) => live.has(r.status) && r.updatedAt < before)
      .map(clone);
  }

  async touchRun(tenantId: string, runId: string): Promise<void> {
    const run = this.runs.get(this.key(tenantId, runId));
    if (run) run.updatedAt = new Date();
  }

  async recordAuditEvent(
    tenantId: string,
    event: { actorId: string; type: string; subjectId: string; payload?: Record<string, unknown> },
  ): Promise<AuditEventDoc> {
    const doc: AuditEventDoc = {
      id: randomUUID(),
      tenantId,
      actorId: event.actorId,
      type: event.type,
      subjectId: event.subjectId,
      payload: clone(event.payload ?? {}),
      createdAt: new Date(),
    };
    this.auditEvents.set(doc.id, doc);
    return clone(doc);
  }

  async listAuditEvents(tenantId: string, subjectId?: string): Promise<AuditEventDoc[]> {
    return [...this.auditEvents.values()]
      .filter((e) => e.tenantId === tenantId && (!subjectId || e.subjectId === subjectId))
      .map(clone);
  }
}
