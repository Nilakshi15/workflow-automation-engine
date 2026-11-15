/**
 * Member 1-owned tests: run-status logic used by the runs list,
 * run detail polling, and the execution timeline.
 */
import { describe, expect, it } from "vitest";
import {
  TERMINAL_RUN_STATUSES,
  durationMs,
  formatDuration,
  isTerminalRun,
  shouldPollRun,
  statusLabel,
  statusTone,
} from "./run-status";

describe("terminal statuses", () => {
  it("matches the contract terminal set", () => {
    expect([...TERMINAL_RUN_STATUSES].sort()).toEqual(
      ["cancelled", "compensated", "failed", "succeeded"].sort(),
    );
  });

  it("treats only terminal statuses as terminal", () => {
    for (const s of ["succeeded", "failed", "compensated", "cancelled"]) {
      expect(isTerminalRun(s)).toBe(true);
    }
    for (const s of ["pending", "running", "compensating"]) {
      expect(isTerminalRun(s)).toBe(false);
    }
    expect(isTerminalRun(null)).toBe(false);
    expect(isTerminalRun(undefined)).toBe(false);
  });
});

describe("polling decision (D6: poll every 2s until terminal)", () => {
  it("polls live runs and stops at terminal ones", () => {
    expect(shouldPollRun("running")).toBe(true);
    expect(shouldPollRun("pending")).toBe(true);
    expect(shouldPollRun("compensating")).toBe(true);
    expect(shouldPollRun("succeeded")).toBe(false);
    expect(shouldPollRun("cancelled")).toBe(false);
    expect(shouldPollRun(null)).toBe(false);
  });
});

describe("labels and tones", () => {
  it("labels every contract status", () => {
    expect(statusLabel("succeeded")).toBe("Succeeded");
    expect(statusLabel("compensating")).toBe("Compensating");
    expect(statusLabel("skipped")).toBe("Skipped");
    expect(statusLabel("mystery")).toBe("mystery");
    expect(statusLabel(null)).toBe("Unknown");
  });

  it("maps tones consistently", () => {
    expect(statusTone("succeeded")).toBe("success");
    expect(statusTone("failed")).toBe("danger");
    expect(statusTone("running")).toBe("info");
    expect(statusTone("compensated")).toBe("warning");
    expect(statusTone("pending")).toBe("neutral");
  });
});

describe("durations", () => {
  it("computes and formats durations", () => {
    const start = "2026-11-15T10:00:00.000Z";
    expect(durationMs(start, "2026-11-15T10:00:02.500Z")).toBe(2500);
    expect(formatDuration(850)).toBe("850ms");
    expect(formatDuration(2500)).toBe("2.5s");
    expect(formatDuration(64_000)).toBe("1m 04s");
  });

  it("handles missing or invalid timestamps", () => {
    expect(durationMs(null, "2026-11-15T10:00:02.500Z")).toBeNull();
    expect(durationMs("nope", "2026-11-15T10:00:02.500Z")).toBeNull();
    expect(formatDuration(null)).toBe("—");
  });
});
