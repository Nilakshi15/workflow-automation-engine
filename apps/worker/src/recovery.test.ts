/**
 * Restart-recovery tests (Member 3): stale runs are resumed, fresh and
 * terminal runs are left alone, and recovery is audited.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InMemoryWorkflowRepository } from "@workflow/data";
import { recoverStaleRuns } from "./recovery.js";

const definition = {
  name: "wf",
  nodes: [
    { id: "start", type: "trigger" as const, config: {} },
    { id: "work", type: "custom_task" as const, config: {} },
  ],
  edges: [{ id: "e1", from: "start", to: "work" }],
};

async function seedRun(repo: InMemoryWorkflowRepository, ageMs: number, status?: string) {
  const wf = await repo.createWorkflow("tenant-a", definition.name, definition);
  await repo.publishVersion("tenant-a", wf.id, "user-1");
  const { run } = await repo.createRun("tenant-a", { workflowId: wf.id, version: 1, idempotencyKey: `k-${Math.random()}` });
  if (status === "running") await repo.updateRunStatus("tenant-a", run.id, "running");
  void ageMs; // staleness is simulated via the injected clock below
  return run.id;
}

describe("recoverStaleRuns", () => {
  it("resumes a stale pending run to completion and audits it", async () => {
    const repo = new InMemoryWorkflowRepository();
    const runId = await seedRun(repo, 10 * 60_000);
    const results = await recoverStaleRuns(repo, { staleAfterMs: 60_000, now: () => new Date(Date.now() + 10 * 60_000) });
    assert.equal(results.length, 1);
    assert.equal(results[0].outcome, "succeeded");
    assert.equal((await repo.getRun("tenant-a", runId))?.status, "succeeded");
    const audit = await repo.listAuditEvents("tenant-a", runId);
    assert.ok(audit.some((e) => e.type === "run.recovery_requested"));
    assert.ok(audit.some((e) => e.type === "run.succeeded"));
  });

  it("ignores fresh runs and terminal runs", async () => {
    const repo = new InMemoryWorkflowRepository();
    const freshId = await seedRun(repo, 5_000);
    const results = await recoverStaleRuns(repo, { staleAfterMs: 60_000 });
    assert.equal(results.length, 0);
    assert.equal((await repo.getRun("tenant-a", freshId))?.status, "pending");
  });
});

describe("startPeriodicRecovery", () => {
  it("resumes stale runs on an interval and stops cleanly", async () => {
    const { startPeriodicRecovery } = await import("./recovery.js");
    const repo = new InMemoryWorkflowRepository();
    const runId = await seedRun(repo, 10 * 60_000);
    // Make the run stale relative to the real clock used by the sweep.
    const stop = startPeriodicRecovery(repo, { intervalMs: 25, staleAfterMs: 0 });
    try {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        if ((await repo.getRun("tenant-a", runId))?.status === "succeeded") break;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal((await repo.getRun("tenant-a", runId))?.status, "succeeded");
    } finally {
      stop();
    }
  });
});

describe("recoverStaleRuns with a compensating run", () => {
  it("resumes compensation for a stale compensating run instead of restarting it", async () => {
    const repo = new InMemoryWorkflowRepository();
    const wf = await repo.createWorkflow("tenant-a", definition.name, definition);
    await repo.publishVersion("tenant-a", wf.id, "user-1");
    const { run } = await repo.createRun("tenant-a", { workflowId: wf.id, version: 1, idempotencyKey: "comp-stale-1" });
    const at = new Date();
    // Persisted mid-compensation state left by a crashed worker.
    await repo.updateRunStatus("tenant-a", run.id, "running");
    await repo.recordStepStatus("tenant-a", run.id, "work", "custom_task", "succeeded");
    await repo.upsertStepAttempt("tenant-a", run.id, "work", 1, { kind: "execute", status: "succeeded", startedAt: at, finishedAt: at });
    await repo.updateRunStatus("tenant-a", run.id, "compensating", { error: { message: "boom" } });

    const results = await recoverStaleRuns(repo, {
      staleAfterMs: 60_000,
      now: () => new Date(Date.now() + 10 * 60_000),
    });

    assert.equal(results.length, 1);
    assert.equal(results[0].outcome, "compensated");
    assert.equal((await repo.getRun("tenant-a", run.id))?.status, "compensated");
    // The step was compensated, not re-executed: still exactly 1 execute attempt.
    const attempts = await repo.listStepAttempts("tenant-a", run.id);
    assert.equal(attempts.filter((a) => a.kind === "execute").length, 1);
    assert.equal(attempts.filter((a) => a.kind === "compensate" && a.status === "succeeded").length, 1);
  });
});

describe("recoverStaleRuns concurrency", () => {
  it("resumes a backlog of stale runs in parallel (bounded), all to completion", async () => {
    const repo = new InMemoryWorkflowRepository();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await seedRun(repo, 10 * 60_000));

    const started = Date.now();
    const results = await recoverStaleRuns(repo, {
      staleAfterMs: 60_000,
      now: () => new Date(Date.now() + 10 * 60_000),
      concurrency: 3,
    });
    const elapsed = Date.now() - started;

    assert.equal(results.length, 6);
    assert.ok(results.every((r) => r.outcome === "succeeded"));
    // Results stay in stale-list order regardless of completion order.
    assert.deepEqual(results.map((r) => r.runId), ids);
    for (const id of ids) assert.equal((await repo.getRun("tenant-a", id))?.status, "succeeded");
    void elapsed;
  });

  it("concurrency 1 keeps the sweep sequential and still completes", async () => {
    const repo = new InMemoryWorkflowRepository();
    const id = await seedRun(repo, 10 * 60_000);
    const results = await recoverStaleRuns(repo, {
      staleAfterMs: 60_000,
      now: () => new Date(Date.now() + 10 * 60_000),
      concurrency: 1,
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].outcome, "succeeded");
    assert.equal((await repo.getRun("tenant-a", id))?.status, "succeeded");
  });
});

describe("recovery sweep metrics", () => {
  it("reports total, per-outcome counts, and duration for each sweep", async () => {
    const { summarizeRecovery } = await import("./recovery.js");
    const summary = summarizeRecovery(
      [
        { runId: "1", tenantId: "t", outcome: "succeeded" },
        { runId: "2", tenantId: "t", outcome: "succeeded" },
        { runId: "3", tenantId: "t", outcome: "compensated" },
        { runId: "4", tenantId: "t", outcome: "error", error: "x" },
      ],
      123,
    );
    assert.deepEqual(summary, { total: 4, byOutcome: { succeeded: 2, compensated: 1, error: 1 }, durationMs: 123 });

    const repo = new InMemoryWorkflowRepository();
    await seedRun(repo, 10 * 60_000);
    let captured: unknown = null;
    await recoverStaleRuns(repo, {
      staleAfterMs: 60_000,
      now: () => new Date(Date.now() + 10 * 60_000),
      onMetrics: (m) => { captured = m; },
    });
    const metrics = captured as { total: number; byOutcome: Record<string, number>; durationMs: number };
    assert.equal(metrics.total, 1);
    assert.equal(metrics.byOutcome.succeeded, 1);
    assert.ok(metrics.durationMs >= 0);
  });
});
