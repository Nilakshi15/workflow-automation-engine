import assert from "node:assert/strict";
import { test } from "node:test";
import { computeBackoffDelayMs, shouldRetry, DEFAULT_RETRY_POLICY } from "./backoff.js";

test("default policy doubles the delay: 1s, 2s, then no retry left", () => {
  assert.equal(computeBackoffDelayMs(1), 1_000);
  assert.equal(computeBackoffDelayMs(2), 2_000);
  // attempt 3 is the last allowed attempt, so no further delay/retry
  assert.equal(computeBackoffDelayMs(3), 0);
  assert.equal(shouldRetry(1), true);
  assert.equal(shouldRetry(2), true);
  assert.equal(shouldRetry(3), false);
});

test("delay is capped at maxDelayMs", () => {
  const policy = { maxAttempts: 10, baseDelayMs: 1_000, maxDelayMs: 5_000 };
  assert.equal(computeBackoffDelayMs(1, policy), 1_000);
  assert.equal(computeBackoffDelayMs(3, policy), 4_000);
  assert.equal(computeBackoffDelayMs(4, policy), 5_000);
  assert.equal(computeBackoffDelayMs(8, policy), 5_000);
});

test("custom multiplier is honoured", () => {
  const policy = { maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 10_000, multiplier: 3 };
  assert.deepEqual(
    [1, 2, 3].map((attempt) => computeBackoffDelayMs(attempt, policy)),
    [100, 300, 900],
  );
});

test("invalid attempts and policies are rejected", () => {
  assert.throws(() => computeBackoffDelayMs(0), /1-based/);
  assert.throws(() => computeBackoffDelayMs(1, { ...DEFAULT_RETRY_POLICY, maxAttempts: 0 }), /maxAttempts/);
  assert.equal(shouldRetry(0), false);
});
