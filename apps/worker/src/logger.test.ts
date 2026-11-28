/**
 * Structured-logger tests (Member 3): every line is valid JSON carrying
 * timestamp, level, event, and merged context; errors serialize safely;
 * level filtering and child context behave as the worker relies on.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStructuredLogger } from "./logger.js";

const fixedNow = () => new Date("2026-11-20T00:00:00.000Z");

function capture(level?: "debug" | "info" | "warn" | "error") {
  const lines: string[] = [];
  const logger = createStructuredLogger({
    sink: (_lvl, line) => lines.push(line),
    now: fixedNow,
    level,
    context: { service: "worker" },
  });
  return { lines, logger, parsed: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
}

describe("createStructuredLogger", () => {
  it("emits one JSON object per line with ts, level, event, and context", () => {
    const { logger, parsed } = capture();
    logger.info("run.succeeded", { runId: "r1", tenantId: "t1" });
    const [entry] = parsed();
    assert.equal(entry.ts, "2026-11-20T00:00:00.000Z");
    assert.equal(entry.level, "info");
    assert.equal(entry.event, "run.succeeded");
    assert.equal(entry.service, "worker");
    assert.equal(entry.runId, "r1");
    assert.equal(entry.tenantId, "t1");
  });

  it("child loggers merge context and can be nested", () => {
    const { logger, parsed } = capture();
    logger.child({ runId: "r1", tenantId: "t1" }).child({ stepId: "s1" })
      .warn("step.attempt_failed", { attempt: 2 });
    const [entry] = parsed();
    assert.equal(entry.runId, "r1");
    assert.equal(entry.tenantId, "t1");
    assert.equal(entry.stepId, "s1");
    assert.equal(entry.attempt, 2);
    assert.equal(entry.level, "warn");
  });

  it("serializes Error values to { name, message } instead of {}", () => {
    const { logger, parsed } = capture();
    logger.error("run.failed", { error: new Error("boom") });
    const [entry] = parsed();
    assert.deepEqual(entry.error, { name: "Error", message: "boom" });
  });

  it("respects the minimum level", () => {
    const { logger, lines } = capture("warn");
    logger.debug("a");
    logger.info("b");
    logger.warn("c");
    logger.error("d");
    assert.equal(lines.length, 2);
  });
});

describe("orchestrator structured logging", () => {
  it("emits run/step events with run context during a real execution", async () => {
    const { InMemoryWorkflowRepository } = await import("@workflow/data");
    const { executeRun } = await import("./orchestrator.js");
    const { logger, parsed } = capture();

    const repo = new InMemoryWorkflowRepository();
    const definition = {
      name: "log-wf",
      nodes: [
        { id: "start", type: "trigger" as const, config: {} },
        { id: "work", type: "custom_task" as const, config: {} },
      ],
      edges: [{ id: "e1", from: "start", to: "work" }],
    };
    const wf = await repo.createWorkflow("tenant-a", definition.name, definition);
    await repo.publishVersion("tenant-a", wf.id, "user-1");
    const { run } = await repo.createRun("tenant-a", { workflowId: wf.id, version: 1, idempotencyKey: "log-key" });

    const outcome = await executeRun({ repository: repo, runId: run.id, tenantId: "tenant-a", logger });
    assert.equal(outcome, "succeeded");

    const events = parsed();
    const names = events.map((e) => e.event);
    assert.ok(names.includes("run.execution_started"), `missing start in ${names}`);
    assert.ok(names.includes("step.succeeded"), `missing step in ${names}`);
    assert.ok(names.includes("run.succeeded"), `missing outcome in ${names}`);
    assert.ok(events.every((e) => e.runId === run.id && e.tenantId === "tenant-a"));
  });
});
