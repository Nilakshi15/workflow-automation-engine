import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLECTIONS, INDEX_SPECS, MongoWorkflowRepository } from "./mongo.js";

/**
 * These tests pin the index contract from docs/DATA_MODEL.md without needing
 * a running MongoDB. The live behaviour (indexes actually created, unique
 * violations rejected) is covered by the same repository contract running
 * against a real database in integration testing with Docker Compose.
 */

test("unique indexes enforce versions, idempotency keys, memberships, and attempts", () => {
  const uniqueOf = (collection: string) =>
    (INDEX_SPECS[collection] ?? []).filter((i) => i.unique).map((i) => i.key);

  assert.deepEqual(uniqueOf(COLLECTIONS.workflowVersions), [{ tenantId: 1, workflowId: 1, version: 1 }]);
  assert.deepEqual(uniqueOf(COLLECTIONS.runs), [{ tenantId: 1, idempotencyKey: 1 }]);
  assert.deepEqual(uniqueOf(COLLECTIONS.memberships), [{ tenantId: 1, userId: 1 }]);
  assert.deepEqual(uniqueOf(COLLECTIONS.stepAttempts), [{ runId: 1, stepId: 1, kind: 1, attempt: 1 }]);
  assert.deepEqual(INDEX_SPECS[COLLECTIONS.stepStates], [{ key: { runId: 1, stepId: 1 }, unique: true }]);
});

test("tenant-scoped collections have a tenant-first query index", () => {
  for (const collection of [
    COLLECTIONS.workflows,
    COLLECTIONS.workflowVersions,
    COLLECTIONS.runs,
    COLLECTIONS.stepAttempts,
    COLLECTIONS.auditEvents,
  ]) {
    const keys = (INDEX_SPECS[collection] ?? []).map((i) => Object.keys(i.key as object)[0]);
    assert.ok(keys.includes("tenantId"), `${collection} must index tenantId first`);
  }
});

test("all DATA_MODEL collections are named", () => {
  assert.deepEqual(Object.values(COLLECTIONS).sort(), [
    "audit_events",
    "memberships",
    "organizations",
    "runs",
    "step_attempts",
    "step_states",
    "workflow_versions",
    "workflows",
  ]);
});

test("upsertStepAttempt does not duplicate path in $set and $setOnInsert (regression test for MongoDB path conflict)", async () => {
  let interceptedUpdate: any = null;
  const mockDb = {
    collection: (name: string) => {
      if (name === COLLECTIONS.runs) {
        return {
          findOne: async () => ({ _id: "run-1", tenantId: "t-1", status: "running" }),
        };
      }
      if (name === COLLECTIONS.stepAttempts) {
        return {
          findOneAndUpdate: async (_filter: any, update: any) => {
            interceptedUpdate = update;
            return { _id: "attempt-1", runId: "run-1", stepId: "s-1", kind: "execute", attempt: 1 };
          },
        };
      }
      return {};
    },
  };

  const repo = new MongoWorkflowRepository(mockDb as any);
  await repo.upsertStepAttempt("t-1", "run-1", "s-1", 1, {
    status: "running",
    kind: "execute",
    startedAt: new Date(),
  });

  assert.ok(interceptedUpdate);
  assert.ok(interceptedUpdate.$set);
  assert.ok(interceptedUpdate.$setOnInsert);
  assert.equal(interceptedUpdate.$set.kind, "execute");
  // Regression check: 'kind' must NOT be in $setOnInsert, otherwise MongoDB throws:
  // MongoServerError: Updating the path 'kind' would create a conflict at 'kind'
  assert.equal(interceptedUpdate.$setOnInsert.kind, undefined);

  // Check that $set and $setOnInsert have disjoint keys:
  const setKeys = new Set(Object.keys(interceptedUpdate.$set));
  const setOnInsertKeys = Object.keys(interceptedUpdate.$setOnInsert);
  const overlapping = setOnInsertKeys.filter((k) => setKeys.has(k));
  assert.deepEqual(overlapping, [], "MongoDB update document paths in $set and $setOnInsert must be mutually exclusive");
});

test("MongoWorkflowRepository scopes every tenant query by tenantId", async () => {
  const recordedFilters: Array<{ collection: string; op: string; filter: Record<string, unknown> }> = [];

  const mockCursor = {
    sort: () => mockCursor,
    toArray: async () => [],
  };

  const mockDb = {
    collection: (name: string) => ({
      findOne: async (filter: Record<string, unknown>) => {
        recordedFilters.push({ collection: name, op: "findOne", filter });
        if (name === COLLECTIONS.runs) {
          return {
            _id: "run-1",
            tenantId: "t-iso",
            workflowId: "wf-1",
            version: 1,
            status: "pending",
            idempotencyKey: "key-1",
            cancelRequested: false,
            error: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        }
        return null;
      },
      find: (filter: Record<string, unknown>) => {
        recordedFilters.push({ collection: name, op: "find", filter });
        return mockCursor;
      },
      findOneAndUpdate: async (filter: Record<string, unknown>) => {
        recordedFilters.push({ collection: name, op: "findOneAndUpdate", filter });
        return null;
      },
      updateOne: async (filter: Record<string, unknown>) => {
        recordedFilters.push({ collection: name, op: "updateOne", filter });
        return { matchedCount: 1 };
      },
      insertOne: async () => ({ acknowledged: true }),
    }),
  };

  const repo = new MongoWorkflowRepository(mockDb as any);
  await repo.getMembership("t-iso", "u-1");
  await repo.listMemberships("t-iso");
  await repo.getWorkflow("t-iso", "wf-1");
  await repo.listWorkflows("t-iso");
  await repo.updateDraft("t-iso", "wf-1", { name: "Updated", nodes: [], edges: [] });
  await repo.getVersion("t-iso", "wf-1", 1);
  await repo.listVersions("t-iso", "wf-1");
  await repo.getRun("t-iso", "run-1");
  await repo.getRunByIdempotencyKey("t-iso", "key-1");
  await repo.listRuns("t-iso", { status: "running", workflowId: "wf-1" });
  await repo.updateRunStatus("t-iso", "run-1", "running");
  await repo.requestRunCancellation("t-iso", "run-1");
  await repo.upsertStepAttempt("t-iso", "run-1", "step-1", 1, { kind: "execute", status: "running" });
  await repo.listStepAttempts("t-iso", "run-1");
  await repo.recordStepStatus("t-iso", "run-1", "step-1", "trigger", "running");
  await repo.listStepStates("t-iso", "run-1");
  await repo.touchRun("t-iso", "run-1");
  await repo.listAuditEvents("t-iso", "run-1");

  assert.ok(recordedFilters.length >= 18);
  for (const entry of recordedFilters) {
    assert.equal(
      entry.filter.tenantId,
      "t-iso",
      `${entry.collection}.${entry.op} must scope filter by tenantId`,
    );
  }
});
