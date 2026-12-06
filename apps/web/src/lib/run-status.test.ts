/**
 * Member 1-owned tests: run-status logic used by the runs list,
 * run detail polling, and the execution timeline.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TERMINAL_RUN_STATUSES,
  durationMs,
  formatDuration,
  isTerminalRun,
  shouldPollRun,
  statusLabel,
  statusTone,
} from "./run-status.js";

describe("terminal statuses", () => {
  it("matches the contract terminal set", () => {
    assert.deepEqual(
      [...TERMINAL_RUN_STATUSES].sort(),
      ["cancelled", "compensated", "failed", "succeeded"].sort(),
    );
  });

  it("treats only terminal statuses as terminal", () => {
    for (const s of ["succeeded", "failed", "compensated", "cancelled"]) {
      assert.equal(isTerminalRun(s), true);
    }
    for (const s of ["pending", "running", "compensating"]) {
      assert.equal(isTerminalRun(s), false);
    }
    assert.equal(isTerminalRun(null), false);
    assert.equal(isTerminalRun(undefined), false);
  });
});

describe("polling decision (D6: poll every 2s until terminal)", () => {
  it("polls live runs and stops at terminal ones", () => {
    assert.equal(shouldPollRun("running"), true);
    assert.equal(shouldPollRun("pending"), true);
    assert.equal(shouldPollRun("compensating"), true);
    assert.equal(shouldPollRun("succeeded"), false);
    assert.equal(shouldPollRun("cancelled"), false);
    assert.equal(shouldPollRun(null), false);
  });
});

describe("labels and tones", () => {
  it("labels every contract status", () => {
    assert.equal(statusLabel("succeeded"), "Succeeded");
    assert.equal(statusLabel("compensating"), "Compensating");
    assert.equal(statusLabel("skipped"), "Skipped");
    assert.equal(statusLabel("mystery"), "mystery");
    assert.equal(statusLabel(null), "Unknown");
  });

  it("maps tones consistently", () => {
    assert.equal(statusTone("succeeded"), "success");
    assert.equal(statusTone("failed"), "danger");
    assert.equal(statusTone("running"), "info");
    assert.equal(statusTone("compensated"), "warning");
    assert.equal(statusTone("pending"), "neutral");
  });
});

describe("durations", () => {
  it("computes and formats durations", () => {
    const start = "2026-11-15T10:00:00.000Z";
    assert.equal(durationMs(start, "2026-11-15T10:00:02.500Z"), 2500);
    assert.equal(formatDuration(850), "850ms");
    assert.equal(formatDuration(2500), "2.5s");
    assert.equal(formatDuration(64_000), "1m 04s");
  });

  it("handles missing or invalid timestamps", () => {
    assert.equal(durationMs(null, "2026-11-15T10:00:02.500Z"), null);
    assert.equal(durationMs("nope", "2026-11-15T10:00:02.500Z"), null);
    assert.equal(formatDuration(null), "—");
  });
});
