import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLECTIONS, INDEX_SPECS } from "./mongo.js";

/**
 * These tests pin the index contract from docs/modules/data.md without needing
 * a running MongoDB. The live behaviour (indexes actually created, unique
 * violations rejected) is covered by the same repository contract running
 * against a real database in integration testing with Docker Compose.
 */

test("unique indexes enforce versions, idempotency keys, memberships, and attempts", () => {
  const uniqueOf = (collection: string) =>
    (INDEX_SPECS[collection] ?? []).filter((i) => i.unique).map((i) => i.key);

  assert.deepEqual(uniqueOf(COLLECTIONS.workflowVersions), [{ tenantId: 1, workflowId: 1, version: 1 }]);
  assert.ok(uniqueOf(COLLECTIONS.runs).some((k) => "idempotencyKey" in k && "tenantId" in k));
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
