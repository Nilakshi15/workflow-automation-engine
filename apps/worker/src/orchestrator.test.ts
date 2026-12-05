import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkflowDefinition } from "@workflow/shared";
import { InMemoryWorkflowRepository, type WorkflowRepository } from "@workflow/data";
import { executeRun } from "./orchestrator.js";
import type { HandlerRegistry, StepHandler } from "./handlers.js";
import { handlers as realHandlers } from "./handlers.js";

const TENANT = "tenant-a";
const noSleep = async () => {};

const handler = (overrides: Partial<StepHandler>): StepHandler => ({
  execute: async () => ({ output: { completed: true } }),
  ...overrides,
});

async function createRun(
  repo: WorkflowRepository,
  definition: WorkflowDefinition,
  idempotencyKey = "key-1",
): Promise<string> {
  const workflow = await repo.createWorkflow(TENANT, definition.name, definition);
  await repo.publishVersion(TENANT, workflow.id, "user-1");
  const { run } = await repo.createRun(TENANT, {
    workflowId: workflow.id, version: 1, idempotencyKey,
  });
  return run.id;
}

const linearDef = (): WorkflowDefinition => ({
  name: "Order fulfillment",
  nodes: [
    { id: "trigger", type: "trigger", config: {} },
    { id: "reserve", type: "custom_task", config: {} },
    { id: "ship", type: "custom_task", config: {} },
  ],
  edges: [
    { id: "e1", from: "trigger", to: "reserve" },
    { id: "e2", from: "reserve", to: "ship" },
  ],
});

test("(a) happy path: multi-step DAG runs in topological order and succeeds", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  const calls: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({ execute: async (c) => { calls.push(c.stepId); return { output: {} }; } }),
    custom_task: handler({ execute: async (c) => { calls.push(c.stepId); return { output: {} }; } }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  assert.deepEqual(calls, ["trigger", "reserve", "ship"]);
  const run = await repo.getRun(TENANT, runId);
  assert.equal(run?.status, "succeeded");
  const attempts = await repo.listStepAttempts(TENANT, runId);
  assert.equal(attempts.filter((a) => a.kind === "execute" && a.status === "succeeded").length, 3);
  const states = await repo.listStepStates(TENANT, runId);
  assert.ok(states.every((s) => s.status === "succeeded"));
});

test("(a2) condition branch: unchosen downstream branch is skipped, transitively", async () => {
  const repo = new InMemoryWorkflowRepository();
  const definition: WorkflowDefinition = {
    name: "Branching",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "check", type: "condition", config: { result: false } },
      { id: "yesPath", type: "custom_task", config: {} },
      { id: "yesChild", type: "custom_task", config: {} },
      { id: "noPath", type: "custom_task", config: {} },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "check" },
      { id: "e2", from: "check", to: "yesPath", branch: "true" },
      { id: "e3", from: "check", to: "noPath", branch: "false" },
      { id: "e4", from: "yesPath", to: "yesChild" },
    ],
  };
  const runId = await createRun(repo, definition);
  const executed: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({}),
    condition: realHandlers.condition,
    custom_task: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  assert.deepEqual(executed, ["noPath"]);
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("yesPath"), "skipped");
  assert.equal(states.get("yesChild"), "skipped");
  assert.equal(states.get("noPath"), "succeeded");
});

test("(b) transient failure is retried and recovers", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  let reserveCalls = 0;
  const registry: HandlerRegistry = {
    trigger: handler({}),
    custom_task: handler({
      execute: async (c) => {
        if (c.stepId === "reserve" && ++reserveCalls === 1) throw new Error("transient glitch");
        return { output: {} };
      },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  assert.equal(reserveCalls, 2);
  const reserveAttempts = (await repo.listStepAttempts(TENANT, runId)).filter(
    (a) => a.stepId === "reserve" && a.kind === "execute",
  );
  assert.deepEqual(reserveAttempts.map((a) => [a.attempt, a.status]), [[1, "failed"], [2, "succeeded"]]);
  assert.equal(reserveAttempts[0].error?.message, "transient glitch");
});

test("(c) terminal failure compensates succeeded steps in reverse order -> compensated", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  const compensationOrder: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({}), // no compensate: nothing to undo
    custom_task: handler({
      execute: async (c) => {
        if (c.stepId === "ship") throw new Error("Simulated payment failure");
        return { output: {} };
      },
      compensate: async (c) => { compensationOrder.push(c.stepId); return { output: { compensated: true } }; },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "compensated");
  // Only reserve had succeeded AND has a compensate handler; ship failed.
  assert.deepEqual(compensationOrder, ["reserve"]);
  const run = await repo.getRun(TENANT, runId);
  assert.equal(run?.status, "compensated");
  const compAttempts = (await repo.listStepAttempts(TENANT, runId)).filter((a) => a.kind === "compensate");
  assert.equal(compAttempts.length, 1);
  assert.equal(compAttempts[0].stepId, "reserve");
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("reserve"), "compensated");
  assert.equal(states.get("ship"), "failed");
});

test("(c2) failing compensation ends the run as failed, not compensated", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  const registry: HandlerRegistry = {
    trigger: handler({}),
    custom_task: handler({
      execute: async (c) => {
        if (c.stepId === "ship") throw new Error("downstream failed");
        return { output: {} };
      },
      compensate: async () => { throw new Error("refund API down"); },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "failed");
  const run = await repo.getRun(TENANT, runId);
  assert.equal(run?.status, "failed");
  assert.match(run?.error?.message ?? "", /Compensation failed/);
});

test("(d) cancelRequested stops the run at the next step boundary -> cancelled", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  const executed: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
    custom_task: handler({
      execute: async (c) => {
        executed.push(c.stepId);
        // Simulate the API having set cancelRequested while reserve ran.
        if (c.stepId === "reserve") await repo.requestRunCancellation(TENANT, runId);
        return { output: {} };
      },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "cancelled");
  assert.deepEqual(executed, ["trigger", "reserve"]); // ship never started
  assert.equal((await repo.getRun(TENANT, runId))?.status, "cancelled");
});

test("(e) resumed job never re-executes succeeded steps (worker restart safety)", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());

  // Simulate a crashed first execution: trigger+reserve succeeded, run left running.
  await repo.updateRunStatus(TENANT, runId, "running");
  await repo.recordStepStatus(TENANT, runId, "trigger", "trigger", "succeeded");
  await repo.upsertStepAttempt(TENANT, runId, "trigger", 1, { kind: "execute", status: "succeeded", output: {} });
  await repo.recordStepStatus(TENANT, runId, "reserve", "custom_task", "succeeded");
  await repo.upsertStepAttempt(TENANT, runId, "reserve", 1, { kind: "execute", status: "succeeded", output: {} });

  const executed: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
    custom_task: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  assert.deepEqual(executed, ["ship"]); // only the unfinished step ran

  // And a duplicate delivery of the finished run is a no-op.
  const again = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(again, "already-terminal");
  assert.deepEqual(executed, ["ship"]);
});

test("tenant isolation: a run cannot be executed under another tenant", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef());
  await assert.rejects(
    () => executeRun({ repository: repo, runId, tenantId: "tenant-b", registry: {}, sleep: noSleep }),
    /not found for tenant/,
  );
});

test("real handlers: wait + custom_task deliberate failure drive retry then compensation", async () => {
  const repo = new InMemoryWorkflowRepository();
  const definition: WorkflowDefinition = {
    name: "Demo",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "pause", type: "wait", config: { durationMs: 1 } },
      { id: "pay", type: "custom_task", config: { shouldFail: true, failureMessage: "Simulated payment failure" } },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "pause" },
      { id: "e2", from: "pause", to: "pay" },
    ],
  };
  const runId = await createRun(repo, definition);

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, sleep: noSleep });

  // pay exhausts 3 attempts; nothing compensable succeeded (trigger/wait
  // have no compensate), so per contract Section 6 the run is failed.
  assert.equal(outcome, "failed");
  const payAttempts = (await repo.listStepAttempts(TENANT, runId)).filter((a) => a.stepId === "pay");
  assert.equal(payAttempts.length, 3);
  assert.ok(payAttempts.every((a) => a.error?.message === "Simulated payment failure"));
});

test("(f) duplicate delivery: same job delivered 3x concurrently executes each step exactly once", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-dup");
  const calls: string[] = [];
  const slow = async (c: { stepId: string }) => {
    calls.push(c.stepId);
    await new Promise((r) => setTimeout(r, 20));
    return { output: {} };
  };
  const registry: HandlerRegistry = {
    trigger: handler({ execute: slow }),
    custom_task: handler({ execute: slow }),
  };

  const outcomes = await Promise.all([
    executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep }),
    executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep }),
    executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep }),
  ]);

  assert.equal((await repo.getRun(TENANT, runId))?.status, "succeeded");
  assert.deepEqual([...calls].sort(), ["reserve", "ship", "trigger"]);
  const executeAttempts = (await repo.listStepAttempts(TENANT, runId)).filter((a) => a.kind === "execute");
  assert.equal(executeAttempts.length, 3);
  assert.ok(executeAttempts.every((a) => a.status === "succeeded"));
  void outcomes;
});

test("(c3) compensation undoes 4+ succeeded steps in strict reverse execution order", async () => {
  const repo = new InMemoryWorkflowRepository();
  const chain: WorkflowDefinition = {
    name: "Five-step chain",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "s1", type: "custom_task", config: {} },
      { id: "s2", type: "custom_task", config: {} },
      { id: "s3", type: "custom_task", config: {} },
      { id: "s4", type: "custom_task", config: {} },
      { id: "s5", type: "custom_task", config: {} },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "s1" },
      { id: "e2", from: "s1", to: "s2" },
      { id: "e3", from: "s2", to: "s3" },
      { id: "e4", from: "s3", to: "s4" },
      { id: "e5", from: "s4", to: "s5" },
    ],
  };
  const runId = await createRun(repo, chain, "key-comp-order");
  const compensationOrder: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({}), // no compensate handler: skipped silently
    custom_task: handler({
      execute: async (c) => {
        if (c.stepId === "s5") throw new Error("final step failed");
        return { output: {} };
      },
      compensate: async (c) => { compensationOrder.push(c.stepId); return { output: { compensated: true } }; },
    }),
  };

  // Distinct, increasing timestamps so persisted attempt order is provable.
  const base = Date.now();
  let tick = 0;
  const now = () => new Date(base + tick++ * 1_000);
  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep, now });

  assert.equal(outcome, "compensated");
  // Strict reverse of execution order (s1..s4); s5 failed, trigger has no undo.
  assert.deepEqual(compensationOrder, ["s4", "s3", "s2", "s1"]);
  const compAttempts = (await repo.listStepAttempts(TENANT, runId))
    .filter((a) => a.kind === "compensate")
    .sort((a, b) => (a.startedAt?.getTime() ?? 0) - (b.startedAt?.getTime() ?? 0));
  assert.deepEqual(compAttempts.map((a) => a.stepId), ["s4", "s3", "s2", "s1"]);
  assert.ok(compAttempts.every((a) => a.status === "succeeded"));
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  for (const id of ["s1", "s2", "s3", "s4"]) assert.equal(states.get(id), "compensated");
  assert.equal(states.get("s5"), "failed");
});

test("(b2) retry delays never exceed the cap across many attempts", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-backoff-cap");
  const sleeps: number[] = [];
  let calls = 0;
  const registry: HandlerRegistry = {
    trigger: handler({}),
    custom_task: handler({
      execute: async (c) => {
        if (c.stepId === "reserve") { calls++; throw new Error("always fails"); }
        return { output: {} };
      },
    }),
  };
  const policy = { maxAttempts: 6, baseDelayMs: 1_000, maxDelayMs: 2_500, multiplier: 2 };

  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT, registry,
    retryPolicy: policy,
    sleep: async (ms) => { sleeps.push(ms); },
  });

  // reserve fails terminally; trigger has no compensate handler -> failed.
  assert.equal(outcome, "failed");
  assert.equal(calls, 6);
  // 1s, 2s, then capped at 2.5s for every later retry — never above cap.
  assert.deepEqual(sleeps, [1_000, 2_000, 2_500, 2_500, 2_500]);
  assert.ok(sleeps.every((ms) => ms <= policy.maxDelayMs));
});

test("(b3) http timeout counts as a failed attempt and follows the retry policy", async () => {
  const repo = new InMemoryWorkflowRepository();
  const def: WorkflowDefinition = {
    name: "Slow upstream",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "call", type: "http_request", config: { mockDelayMs: 5_000, timeoutMs: 25 } },
    ],
    edges: [{ id: "e1", from: "trigger", to: "call" }],
  };
  const runId = await createRun(repo, def, "key-http-timeout");
  const sleeps: number[] = [];

  const started = Date.now();
  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT,
    registry: realHandlers,
    retryPolicy: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5 },
    sleep: async (ms) => { sleeps.push(ms); },
  });
  const elapsed = Date.now() - started;

  // Trigger succeeds (no compensate handler), HTTP step times out on all
  // 3 attempts -> run fails; total wait is ~3x25ms, never 3x5s.
  assert.equal(outcome, "failed");
  assert.ok(elapsed < 2_000, `run should fail fast on timeouts, took ${elapsed}ms`);
  assert.equal(sleeps.length, 2); // one backoff sleep before attempts 2 and 3
  const attempts = (await repo.listStepAttempts(TENANT, runId))
    .filter((a) => a.stepId === "call" && a.kind === "execute")
    .sort((a, b) => a.attempt - b.attempt);
  assert.equal(attempts.length, 3);
  assert.ok(attempts.every((a) => a.status === "failed" && /timed out/.test(a.error?.message ?? "")));
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("call"), "failed");
});

test("(g) recovered compensating run resumes compensation, never restarts execution", async () => {
  const repo = new InMemoryWorkflowRepository();
  const chain: WorkflowDefinition = {
    name: "Crash during compensation",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "s1", type: "custom_task", config: {} },
      { id: "s2", type: "custom_task", config: {} },
      { id: "s3", type: "custom_task", config: {} },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "s1" },
      { id: "e2", from: "s1", to: "s2" },
      { id: "e3", from: "s2", to: "s3" },
    ],
  };
  const runId = await createRun(repo, chain, "key-comp-resume");
  const t = TENANT;
  const at = new Date();

  // Simulate the crashed worker's persisted state: s1+s2 executed,
  // s3 failed, run went into compensation, s2 already compensated,
  // then the worker died before compensating s1.
  await repo.updateRunStatus(t, runId, "running");
  for (const stepId of ["s1", "s2"]) {
    await repo.recordStepStatus(t, runId, stepId, "custom_task", "succeeded");
    await repo.upsertStepAttempt(t, runId, stepId, 1, { kind: "execute", status: "succeeded", startedAt: at, finishedAt: at });
  }
  await repo.recordStepStatus(t, runId, "s3", "custom_task", "failed");
  await repo.upsertStepAttempt(t, runId, "s3", 1, { kind: "execute", status: "failed", startedAt: at, finishedAt: at, error: { message: "boom" } });
  await repo.updateRunStatus(t, runId, "compensating", { error: { message: "boom" } });
  await repo.upsertStepAttempt(t, runId, "s2", 1, { kind: "compensate", status: "succeeded", startedAt: at, finishedAt: at });
  await repo.recordStepStatus(t, runId, "s2", "custom_task", "compensated");

  const executeCalls: string[] = [];
  const compensateCalls: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({ execute: async (c) => { executeCalls.push(c.stepId); return { output: {} }; } }),
    custom_task: handler({
      execute: async (c) => { executeCalls.push(c.stepId); return { output: {} }; },
      compensate: async (c) => { compensateCalls.push(c.stepId); return { output: { compensated: true } }; },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: t, registry, sleep: noSleep });

  assert.equal(outcome, "compensated");
  // Execution must NOT restart: no step executes again.
  assert.deepEqual(executeCalls, []);
  // Only the not-yet-compensated step is undone; s2 is not compensated twice.
  assert.deepEqual(compensateCalls, ["s1"]);
  assert.equal((await repo.getRun(t, runId))?.status, "compensated");
  const states = new Map((await repo.listStepStates(t, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("s1"), "compensated");
  assert.equal(states.get("s2"), "compensated");
  assert.equal(states.get("s3"), "failed");
  // Exactly one execute attempt per step remains — nothing was re-executed.
  const executeAttempts = (await repo.listStepAttempts(t, runId)).filter((a) => a.kind === "execute");
  assert.equal(executeAttempts.length, 3);
});

test("(h) run deadline: expiry before the next step compensates instead of continuing", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-deadline");
  // Controllable clock: the first step "takes" 10s of run time.
  const base = Date.now();
  let offsetMs = 0;
  const now = () => new Date(base + offsetMs);
  const executed: string[] = [];
  const compensated: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({
      execute: async (c) => { executed.push(c.stepId); offsetMs = 10_000; return { output: {} }; },
    }),
    custom_task: handler({
      execute: async (c) => { executed.push(c.stepId); return { output: {} }; },
      compensate: async (c) => { compensated.push(c.stepId); return { output: { compensated: true } }; },
    }),
  };

  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep, now,
    maxRunDurationMs: 5_000,
  });

  // Trigger has no compensate handler and no later step started, so
  // there is nothing to undo -> failed, with the deadline error kept.
  assert.equal(outcome, "failed");
  assert.deepEqual(executed, ["trigger"]);
  assert.deepEqual(compensated, []);
  const run = await repo.getRun(TENANT, runId);
  assert.equal(run?.status, "failed");
  assert.match(run?.error?.message ?? "", /exceeded maximum duration of 5000ms/);
  const events = await repo.listAuditEvents(TENANT, runId);
  assert.ok(events.some((e) => e.type === "run.deadline_exceeded"));
});

test("(h2) run deadline: expiry after a compensable step undoes it and ends compensated", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-deadline-2");
  const base = Date.now();
  let offsetMs = 0;
  const now = () => new Date(base + offsetMs);
  const executed: string[] = [];
  const compensated: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
    custom_task: handler({
      execute: async (c) => {
        executed.push(c.stepId);
        if (c.stepId === "reserve") offsetMs = 10_000; // burn the budget
        return { output: {} };
      },
      compensate: async (c) => { compensated.push(c.stepId); return { output: { compensated: true } }; },
    }),
  };

  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep, now,
    maxRunDurationMs: 5_000,
  });

  assert.equal(outcome, "compensated");
  assert.deepEqual(executed, ["trigger", "reserve"]); // ship never starts
  assert.deepEqual(compensated, ["reserve"]);
  assert.equal((await repo.getRun(TENANT, runId))?.status, "compensated");
});

test("(h3) run inside its deadline completes normally", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-deadline-3");
  const outcome = await executeRun({
    repository: repo, runId, tenantId: TENANT, sleep: noSleep,
    maxRunDurationMs: 60_000,
  });
  assert.equal(outcome, "succeeded");
});

test("(i) resumed run restores the condition branch from the persisted attempt, never re-evaluates", async () => {
  const repo = new InMemoryWorkflowRepository();
  const definition: WorkflowDefinition = {
    name: "Branch resume",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "check", type: "condition", config: { result: false } },
      { id: "yesPath", type: "custom_task", config: {} },
      { id: "yesChild", type: "custom_task", config: {} },
      { id: "noPath", type: "custom_task", config: {} },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "check" },
      { id: "e2", from: "check", to: "yesPath", branch: "true" },
      { id: "e3", from: "check", to: "noPath", branch: "false" },
      { id: "e4", from: "yesPath", to: "yesChild" },
    ],
  };
  const runId = await createRun(repo, definition, "key-branch-resume");
  const at = new Date();

  // Crashed-worker state: trigger + condition already succeeded, and the
  // condition's persisted attempt output says the branch was `false`.
  await repo.updateRunStatus(TENANT, runId, "running");
  await repo.recordStepStatus(TENANT, runId, "trigger", "trigger", "succeeded");
  await repo.upsertStepAttempt(TENANT, runId, "trigger", 1, { kind: "execute", status: "succeeded", startedAt: at, finishedAt: at });
  await repo.recordStepStatus(TENANT, runId, "check", "condition", "succeeded");
  await repo.upsertStepAttempt(TENANT, runId, "check", 1, {
    kind: "execute", status: "succeeded", output: { result: false, branch: "false" }, startedAt: at, finishedAt: at,
  });

  let conditionCalls = 0;
  const executed: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({}),
    // If the resumed run re-evaluated the condition it would now say TRUE
    // and take the wrong branch — the test catches exactly that.
    condition: handler({ execute: async () => { conditionCalls++; return { output: { result: true } }; } }),
    custom_task: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  assert.equal(conditionCalls, 0); // branch restored from persistence, not re-evaluated
  assert.deepEqual(executed, ["noPath"]); // the persisted `false` branch is honoured
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("yesPath"), "skipped");
  assert.equal(states.get("yesChild"), "skipped");
  assert.equal(states.get("noPath"), "succeeded");
  // No second condition attempt was persisted either.
  const conditionAttempts = (await repo.listStepAttempts(TENANT, runId)).filter((a) => a.stepId === "check");
  assert.equal(conditionAttempts.length, 1);
});

test("(j) interrupted attempts are closed on resume, then the step is re-attempted", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-interrupted");
  const at = new Date();

  // Crashed-worker state: trigger done, reserve died mid-attempt 1.
  await repo.updateRunStatus(TENANT, runId, "running");
  await repo.recordStepStatus(TENANT, runId, "trigger", "trigger", "succeeded");
  await repo.upsertStepAttempt(TENANT, runId, "trigger", 1, { kind: "execute", status: "succeeded", startedAt: at, finishedAt: at });
  await repo.recordStepStatus(TENANT, runId, "reserve", "custom_task", "running");
  await repo.upsertStepAttempt(TENANT, runId, "reserve", 1, { kind: "execute", status: "running", startedAt: at });

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  const attempts = (await repo.listStepAttempts(TENANT, runId))
    .filter((a) => a.stepId === "reserve" && a.kind === "execute")
    .sort((a, b) => a.attempt - b.attempt);
  assert.equal(attempts.length, 2);
  // Attempt 1 no longer pretends to be running: it is honestly closed.
  assert.equal(attempts[0].status, "failed");
  assert.match(attempts[0].error?.message ?? "", /interrupted/);
  assert.ok(attempts[0].finishedAt);
  // The step was then re-attempted and succeeded as attempt 2.
  assert.equal(attempts[1].status, "succeeded");
  // And the interruption is visible in the run's trace events.
  const events = await repo.listAuditEvents(TENANT, runId);
  assert.ok(events.some((e) => e.type === "step.attempt_interrupted" && (e.payload as { stepId?: string })?.stepId === "reserve"));
});

test("(k) graceful shutdown: abort between steps leaves the run resumable, then resume completes it", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-shutdown");
  const controller = new AbortController();
  const executed: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({
      execute: async (c) => {
        executed.push(c.stepId);
        controller.abort(); // SIGTERM arrives right after the first step
        return { output: {} };
      },
    }),
    custom_task: handler({ execute: async (c) => { executed.push(c.stepId); return { output: {} }; } }),
  };

  const first = await executeRun({
    repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep, signal: controller.signal,
  });

  // Stopped at the boundary: not cancelled, not failed — still running.
  assert.equal(first, "interrupted");
  assert.deepEqual(executed, ["trigger"]);
  assert.equal((await repo.getRun(TENANT, runId))?.status, "running");
  const events = await repo.listAuditEvents(TENANT, runId);
  assert.ok(events.some((e) => e.type === "run.execution_interrupted"));

  // A fresh worker (new signal) resumes exactly where it stopped.
  const second = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(second, "succeeded");
  assert.deepEqual(executed, ["trigger", "reserve", "ship"]); // trigger never re-executed
  assert.equal((await repo.getRun(TENANT, runId))?.status, "succeeded");
});

test("(l) heartbeat: the orchestrator touches the run at step boundaries", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-heartbeat");
  let touches = 0;
  const original = repo.touchRun.bind(repo);
  repo.touchRun = async (tenantId: string, id: string) => { touches++; return original(tenantId, id); };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, sleep: noSleep });

  assert.equal(outcome, "succeeded");
  // 3 steps -> at least one heartbeat per step boundary.
  assert.ok(touches >= 3, `expected >= 3 heartbeats, got ${touches}`);
});

test("(m) recovered compensation order is deterministic even with tied attempt timestamps", async () => {
  const repo = new InMemoryWorkflowRepository();
  const chain: WorkflowDefinition = {
    name: "Recovered order",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "s1", type: "custom_task", config: {} },
      { id: "s2", type: "custom_task", config: {} },
      { id: "s3", type: "custom_task", config: {} },
      { id: "s4", type: "custom_task", config: {} },
    ],
    edges: [
      { id: "e1", from: "trigger", to: "s1" },
      { id: "e2", from: "s1", to: "s2" },
      { id: "e3", from: "s2", to: "s3" },
      { id: "e4", from: "s3", to: "s4" },
    ],
  };
  const runId = await createRun(repo, chain, "key-recovered-order");
  const at = new Date(); // every attempt finished in the same millisecond
  await repo.updateRunStatus(TENANT, runId, "running");
  // Step states recorded in scrambled order, as a store may return them.
  for (const stepId of ["s2", "s3", "s1"]) {
    await repo.recordStepStatus(TENANT, runId, stepId, "custom_task", "succeeded");
    await repo.upsertStepAttempt(TENANT, runId, stepId, 1, { kind: "execute", status: "succeeded", startedAt: at, finishedAt: at });
  }
  await repo.recordStepStatus(TENANT, runId, "s4", "custom_task", "failed");
  // The crashed worker had already entered compensation when it died.
  await repo.updateRunStatus(TENANT, runId, "compensating", { error: { message: "boom" } });

  const order: string[] = [];
  const registry: HandlerRegistry = {
    trigger: handler({}),
    custom_task: handler({
      execute: async () => ({ output: {} }),
      compensate: async (c) => { order.push(c.stepId); return { output: {} }; },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(outcome, "compensated");
  assert.deepEqual(order, ["s3", "s2", "s1"]); // strict reverse execution order, ties or not
});

test("(n) cancellation requested during the final step is honoured, not overwritten by success", async () => {
  const repo = new InMemoryWorkflowRepository();
  const def: WorkflowDefinition = {
    name: "Cancel at the end",
    nodes: [
      { id: "trigger", type: "trigger", config: {} },
      { id: "only", type: "custom_task", config: {} },
    ],
    edges: [{ id: "e1", from: "trigger", to: "only" }],
  };
  const runId = await createRun(repo, def, "key-final-cancel");
  const registry: HandlerRegistry = {
    trigger: handler({}),
    custom_task: handler({
      execute: async () => {
        await repo.requestRunCancellation(TENANT, runId); // user cancels mid-final-step
        return { output: {} };
      },
    }),
  };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(outcome, "cancelled");
  assert.equal((await repo.getRun(TENANT, runId))?.status, "cancelled");
});

test("(o) unregistered step kind fails the run terminally instead of stranding it", async () => {
  const repo = new InMemoryWorkflowRepository();
  const runId = await createRun(repo, linearDef(), "key-unregistered");
  // Registry deliberately missing custom_task (e.g. a bad deploy).
  const registry: HandlerRegistry = { trigger: handler({}) };

  const outcome = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });

  assert.equal(outcome, "failed"); // trigger has no compensate handler
  const run = await repo.getRun(TENANT, runId);
  assert.equal(run?.status, "failed"); // NOT stuck in running
  assert.match(run?.error?.message ?? "", /No registered handler for step kind 'custom_task'/);
  const states = new Map((await repo.listStepStates(TENANT, runId)).map((s) => [s.stepId, s.status]));
  assert.equal(states.get("trigger"), "succeeded");
  assert.equal(states.get("reserve"), "failed");
  // And a later recovery pass does not resurrect or re-throw on it:
  // the run is terminal, so executeRun reports already-terminal.
  const again = await executeRun({ repository: repo, runId, tenantId: TENANT, registry, sleep: noSleep });
  assert.equal(again, "already-terminal");
});
