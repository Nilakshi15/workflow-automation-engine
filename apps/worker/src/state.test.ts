import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertRunTransition,
  assertStepTransition,
  canRunTransition,
  canStepTransition,
  isTerminalRunStatus,
  isTerminalStepStatus,
} from "./state.js";

test("run happy path: pending -> running -> succeeded", () => {
  assert.equal(canRunTransition("pending", "running"), true);
  assert.equal(canRunTransition("running", "succeeded"), true);
  assert.equal(isTerminalRunStatus("succeeded"), true);
});

test("run failure path goes through compensation", () => {
  assert.equal(canRunTransition("running", "failed"), true);
  assert.equal(canRunTransition("failed", "compensating"), true);
  assert.equal(canRunTransition("compensating", "compensated"), true);
  assert.equal(isTerminalRunStatus("compensated"), true);
});

test("run cannot skip states or leave a terminal state", () => {
  assert.equal(canRunTransition("pending", "succeeded"), false);
  assert.equal(canRunTransition("succeeded", "running"), false);
  assert.equal(canRunTransition("cancelled", "running"), false);
  assert.throws(() => assertRunTransition("pending", "compensated"), /Illegal run transition/);
});

test("step happy path, retry, and compensation transitions", () => {
  assert.equal(canStepTransition("pending", "running"), true);
  assert.equal(canStepTransition("running", "succeeded"), true);
  assert.equal(canStepTransition("running", "failed"), true);
  // retry
  assert.equal(canStepTransition("failed", "running"), true);
  // saga undo of a completed step
  assert.equal(canStepTransition("succeeded", "compensated"), true);
  assert.equal(isTerminalStepStatus("compensated"), true);
  assert.equal(isTerminalStepStatus("skipped"), true);
});

test("step cannot jump from pending to succeeded or be compensated before succeeding", () => {
  assert.equal(canStepTransition("pending", "succeeded"), false);
  assert.equal(canStepTransition("pending", "compensated"), false);
  assert.throws(() => assertStepTransition("running", "compensated"), /Illegal step transition/);
});
