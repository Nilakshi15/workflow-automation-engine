import { randomUUID } from "node:crypto";
import {
  MongoClient,
  MongoServerError,
  type Collection,
  type Db,
  type Document,
  type IndexDescription,
} from "mongodb";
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

/** Collection names from docs/DATA_MODEL.md. */
export const COLLECTIONS = {
  organizations: "organizations",
  memberships: "memberships",
  workflows: "workflows",
  workflowVersions: "workflow_versions",
  runs: "runs",
  stepAttempts: "step_attempts",
  stepStates: "step_states",
  auditEvents: "audit_events",
} as const;

/**
 * Indexes enforcing the data model's invariants (Member 4): tenant-first
 * compound indexes for scoped queries, and unique indexes for version
 * numbers, run idempotency keys, memberships, and the attempt key.
 * ensureIndexes() creates them; mongo.test.ts pins this list so an index
 * cannot be dropped by accident.
 */
export const INDEX_SPECS: Record<string, IndexDescription[]> = {
  [COLLECTIONS.memberships]: [{ key: { tenantId: 1, userId: 1 }, unique: true }],
  [COLLECTIONS.workflows]: [{ key: { tenantId: 1, updatedAt: -1 } }],
  [COLLECTIONS.workflowVersions]: [
    { key: { tenantId: 1, workflowId: 1, version: 1 }, unique: true },
  ],
  [COLLECTIONS.runs]: [
    { key: { tenantId: 1, idempotencyKey: 1 }, unique: true },
    { key: { tenantId: 1, status: 1, createdAt: -1 } },
    { key: { tenantId: 1, workflowId: 1, createdAt: -1 } },
  ],
  [COLLECTIONS.stepAttempts]: [
    { key: { runId: 1, stepId: 1, kind: 1, attempt: 1 }, unique: true },
    { key: { tenantId: 1, runId: 1 } },
  ],
  [COLLECTIONS.stepStates]: [{ key: { runId: 1, stepId: 1 }, unique: true }],
  [COLLECTIONS.auditEvents]: [{ key: { tenantId: 1, subjectId: 1, createdAt: -1 } }],
};

/** Create every collection's indexes. Safe to call on every startup. */
export async function ensureIndexes(db: Db): Promise<void> {
  for (const [collection, indexes] of Object.entries(INDEX_SPECS)) {
    await db.collection(collection).createIndexes(indexes);
  }
}

type Stored<T> = Omit<T, "id"> & { _id: string };

function toStored<T extends { id: string }>(doc: T): Stored<T> {
  const { id, ...rest } = doc;
  return { _id: id, ...rest } as Stored<T>;
}

function fromStored<T extends { id: string }>(doc: Stored<T> | null): T | null {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { id: _id, ...rest } as unknown as T;
}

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
 * MongoDB implementation of WorkflowRepository against the collections and
 * indexes above. Every query includes `tenantId`; published versions are
 * only ever inserted, never updated. Runs/attempts uniqueness relies on the
 * unique indexes, so this class stays correct under concurrent writers —
 * the in-memory implementation in memory.ts mirrors the same contract for
 * tests and Docker-free development.
 */
export class MongoWorkflowRepository implements WorkflowRepository {
  constructor(private readonly db: Db) {}

  async createOrganization(name: string, id?: string): Promise<Organization> {
    const now = new Date();
    const doc: Organization = { id: id ?? randomUUID(), name, createdAt: now, updatedAt: now };
    await this.db.collection(COLLECTIONS.organizations).updateOne(
      { _id: doc.id as never },
      { $setOnInsert: toStored(doc) as never },
      { upsert: true },
    );
    return doc;
  }

  async getOrganization(tenantId: string): Promise<Organization | null> {
    const doc = await this.db.collection(COLLECTIONS.organizations).findOne({ _id: tenantId as never });
    return fromStored<Organization>(doc as never);
  }

  async createMembership(tenantId: string, userId: string, role: MembershipRole): Promise<Membership> {
    const existing = await this.getMembership(tenantId, userId);
    if (existing) return existing;
    const doc: Membership = { id: randomUUID(), tenantId, userId, role, createdAt: new Date() };
    await this.db.collection(COLLECTIONS.memberships).insertOne(toStored(doc) as never);
    return doc;
  }

  async getMembership(tenantId: string, userId: string): Promise<Membership | null> {
    const doc = await this.db.collection(COLLECTIONS.memberships).findOne({ tenantId, userId });
    return fromStored<Membership>(doc as never);
  }

  async listMemberships(tenantId: string): Promise<Membership[]> {
    const docs = await this.db.collection(COLLECTIONS.memberships).find({ tenantId }).toArray();
    return docs.map((d) => fromStored<Membership>(d as never)).filter((d) => d !== null);
  }

  private workflows(): Collection<Stored<WorkflowDoc> & Document> {
    return this.db.collection(COLLECTIONS.workflows);
  }
  private versions(): Collection<Stored<WorkflowVersionDoc> & Document> {
    return this.db.collection(COLLECTIONS.workflowVersions);
  }
  private runs(): Collection<Stored<RunDoc> & Document> {
    return this.db.collection(COLLECTIONS.runs);
  }
  private attempts(): Collection<Stored<StepAttemptDoc> & Document> {
    return this.db.collection(COLLECTIONS.stepAttempts);
  }
  private audit(): Collection<Stored<AuditEventDoc> & Document> {
    return this.db.collection(COLLECTIONS.auditEvents);
  }

  async createWorkflow(tenantId: string, name: string, draft: WorkflowDoc["draft"]): Promise<WorkflowDoc> {
    assertValidDraft(draft);
    const now = new Date();
    const doc: WorkflowDoc = {
      id: randomUUID(), tenantId, name, draft, latestVersion: 0, createdAt: now, updatedAt: now,
    };
    await this.workflows().insertOne(toStored(doc) as never);
    return doc;
  }

  async listWorkflows(tenantId: string): Promise<WorkflowDoc[]> {
    const docs = await this.workflows().find({ tenantId }).toArray();
    return docs.map((d) => fromStored<WorkflowDoc>(d as never)).filter((d) => d !== null);
  }

  async getWorkflow(tenantId: string, workflowId: string): Promise<WorkflowDoc | null> {
    const doc = await this.workflows().findOne({ _id: workflowId, tenantId });
    return fromStored<WorkflowDoc>(doc as never);
  }

  async updateDraft(tenantId: string, workflowId: string, draft: WorkflowDoc["draft"]): Promise<WorkflowDoc | null> {
    assertValidDraft(draft);
    const doc = await this.workflows().findOneAndUpdate(
      { _id: workflowId, tenantId },
      { $set: { name: draft.name, draft, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    return fromStored<WorkflowDoc>(doc as never);
  }

  async publishVersion(tenantId: string, workflowId: string, publishedBy: string): Promise<WorkflowVersionDoc | null> {
    const workflow = await this.getWorkflow(tenantId, workflowId);
    if (!workflow) return null;
    // Publishing requires a complete, schema-valid definition (D3).
    assertValidDefinition(workflow.draft);
    const version: WorkflowVersionDoc = {
      id: randomUUID(),
      tenantId,
      workflowId,
      version: workflow.latestVersion + 1,
      definition: workflow.draft,
      publishedAt: new Date(),
      publishedBy,
    };
    // Insert-only: the unique (tenantId, workflowId, version) index rejects
    // a duplicate version number instead of overwriting a published one.
    await this.versions().insertOne(toStored(version) as never);
    await this.workflows().updateOne(
      { _id: workflowId, tenantId },
      { $set: { latestVersion: version.version, updatedAt: new Date() } },
    );
    return version;
  }

  async getVersion(tenantId: string, workflowId: string, version: number): Promise<WorkflowVersionDoc | null> {
    const doc = await this.versions().findOne({ tenantId, workflowId, version });
    return fromStored<WorkflowVersionDoc>(doc as never);
  }

  async listVersions(tenantId: string, workflowId: string): Promise<WorkflowVersionDoc[]> {
    const docs = await this.versions().find({ tenantId, workflowId }).sort({ version: 1 }).toArray();
    return docs.map((d) => fromStored<WorkflowVersionDoc>(d as never)).filter((d) => d !== null);
  }

  async createRun(
  tenantId: string,
  input: CreateRunInput,
): Promise<{ run: RunDoc; created: boolean }> {
  const existing = await this.runs().findOne({
    tenantId,
    idempotencyKey: input.idempotencyKey,
  });

  if (existing) {
    return { run: fromStored<RunDoc>(existing as never)!, created: false };
  }

  const workflow = await this.getWorkflow(tenantId, input.workflowId);
  if (!workflow) throw new Error("Workflow not found for this tenant.");

  const version = await this.getVersion(tenantId, input.workflowId, input.version);
  if (!version) throw new Error("Workflow version not found for this tenant.");

  const now = new Date();

  const run: RunDoc = {
    id: randomUUID(),
    tenantId,
    ...input,
    status: "pending",
    cancelRequested: false,
    error: null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await this.runs().insertOne(toStored(run) as never);
    return { run, created: true };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const duplicate = await this.runs().findOne({
        tenantId,
        idempotencyKey: input.idempotencyKey,
      });

      if (duplicate) {
        return {
          run: fromStored<RunDoc>(duplicate as never)!,
          created: false,
        };
      }
    }

    throw error;
  }
}
  async getRun(tenantId: string, runId: string): Promise<RunDoc | null> {
    const doc = await this.runs().findOne({ _id: runId, tenantId });
    return fromStored<RunDoc>(doc as never);
  }

  async getRunByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<RunDoc | null> {
    const doc = await this.runs().findOne({ tenantId, idempotencyKey });
    return fromStored<RunDoc>(doc as never);
  }

  async listRuns(tenantId: string, filter?: { status?: RunStatus; workflowId?: string }): Promise<RunDoc[]> {
    const query: Record<string, unknown> = { tenantId };
    if (filter?.status) query.status = filter.status;
    if (filter?.workflowId) query.workflowId = filter.workflowId;
    const docs = await this.runs().find(query).sort({ createdAt: -1 }).toArray();
    return docs.map((d) => fromStored<RunDoc>(d as never)).filter((d) => d !== null);
  }

  async updateRunStatus(
    tenantId: string,
    runId: string,
    status: RunStatus,
    patch?: { error?: { message: string } | null },
  ): Promise<RunDoc | null> {
    const existing = await this.getRun(tenantId, runId);
    if (!existing) return null;
    const now = new Date();
    const $set: Record<string, unknown> = { status, updatedAt: now };
    if (patch && "error" in patch) $set.error = patch.error ?? null;
    if (status === "running" && !existing.startedAt) $set.startedAt = now;
    if (["succeeded", "failed", "compensated", "cancelled"].includes(status)) $set.finishedAt = now;
    const doc = await this.runs().findOneAndUpdate(
      { _id: runId, tenantId },
      { $set },
      { returnDocument: "after" },
    );
    return fromStored<RunDoc>(doc as never);
  }

  async requestRunCancellation(tenantId: string, runId: string): Promise<RunDoc | null> {
    const doc = await this.runs().findOneAndUpdate(
      { _id: runId, tenantId },
      { $set: { cancelRequested: true, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    return fromStored<RunDoc>(doc as never);
  }

  async upsertStepAttempt(
    tenantId: string,
    runId: string,
    stepId: string,
    attempt: number,
    patch: StepAttemptPatch,
  ): Promise<StepAttemptDoc | null> {
    const run = await this.getRun(tenantId, runId);
    if (!run) return null;
    const now = new Date();
    const doc = await this.attempts().findOneAndUpdate(
      { tenantId, runId, stepId, kind: patch.kind, attempt },
      {
        $set: { tenantId, ...patch, updatedAt: now },
        $setOnInsert: { _id: randomUUID(), runId, stepId, attempt, createdAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );
    return fromStored<StepAttemptDoc>(doc as never);
  }

  async listStepAttempts(tenantId: string, runId: string): Promise<StepAttemptDoc[]> {
    const run = await this.getRun(tenantId, runId);
    if (!run) return [];
    const docs = await this.attempts().find({ tenantId, runId }).sort({ stepId: 1, kind: 1, attempt: 1 }).toArray();
    return docs.map((d) => fromStored<StepAttemptDoc>(d as never)).filter((d) => d !== null);
  }

  private stepStates(): Collection<Stored<StepStateDoc> & Document> {
    return this.db.collection(COLLECTIONS.stepStates);
  }

  async recordStepStatus(
    tenantId: string,
    runId: string,
    stepId: string,
    stepKind: string,
    status: StepStatus,
    label?: string,
  ): Promise<StepStateDoc | null> {
    const run = await this.getRun(tenantId, runId);
    if (!run) return null;
    const now = new Date();
    const doc = await this.stepStates().findOneAndUpdate(
      { tenantId, runId, stepId },
      {
        $set: { tenantId, stepKind, status, ...(label !== undefined ? { label } : {}), updatedAt: now },
        $setOnInsert: { _id: randomUUID(), runId, stepId, createdAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );
    return fromStored<StepStateDoc>(doc as never);
  }

  async listStepStates(tenantId: string, runId: string): Promise<StepStateDoc[]> {
    const run = await this.getRun(tenantId, runId);
    if (!run) return [];
    const docs = await this.stepStates().find({ tenantId, runId }).sort({ createdAt: 1 }).toArray();
    return docs.map((d) => fromStored<StepStateDoc>(d as never)).filter((d) => d !== null);
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  async listStaleRuns(before: Date): Promise<RunDoc[]> {
    const docs = await this.runs()
      .find({ status: { $in: ["pending", "running", "compensating"] }, updatedAt: { $lt: before } })
      .toArray();
    return docs.map((d) => fromStored<RunDoc>(d as never)).filter((d) => d !== null);
  }

  async touchRun(tenantId: string, runId: string): Promise<void> {
    await this.runs().updateOne({ _id: runId, tenantId }, { $set: { updatedAt: new Date() } });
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
      payload: event.payload ?? {},
      createdAt: new Date(),
    };
    await this.audit().insertOne(toStored(doc) as never);
    return doc;
  }

  async listAuditEvents(tenantId: string, subjectId?: string): Promise<AuditEventDoc[]> {
    const query: Record<string, unknown> = { tenantId };
    if (subjectId) query.subjectId = subjectId;
    const docs = await this.audit().find(query).sort({ createdAt: 1 }).toArray();
    return docs.map((d) => fromStored<AuditEventDoc>(d as never)).filter((d) => d !== null);
  }
}

/**
 * Connect to MongoDB, create indexes, and return a ready repository.
 * The API/worker call this on startup (contract: run ensureIndexes first).
 * The database name comes from the URI path, defaulting to workflow_engine.
 */
export async function connectWorkflowRepository(
  mongodbUri: string,
): Promise<{ repository: MongoWorkflowRepository; close: () => Promise<void> }> {
  const client = new MongoClient(mongodbUri);
  await client.connect();
  const dbName = new URL(mongodbUri).pathname.replace(/^\//, "") || "workflow_engine";
  const db = client.db(dbName);
  await ensureIndexes(db);
  return {
    repository: new MongoWorkflowRepository(db),
    close: () => client.close(),
  };
}
