import assert from "node:assert/strict";
import { test } from "node:test";
import { getHandler, MAX_WAIT_MS } from "./handlers.js";

const ctx = (kindConfig: Record<string, unknown> = {}) => ({
  runId: "r",
  tenantId: "t",
  stepId: "s",
  attempt: 1,
  config: kindConfig,
});

test("registered handler resolves and runs", async () => {
  const result = await getHandler("trigger").execute(ctx());
  assert.deepEqual(result, { output: { triggered: true } });
});

test("unregistered kind is rejected", () => {
  assert.throws(() => getHandler("arbitrary_script"), /No registered handler/);
});

test("every palette step kind has a registered handler", async () => {
  for (const kind of ["trigger", "http_request", "condition", "wait", "custom_task"]) {
    assert.equal(typeof getHandler(kind).execute, "function", kind);
  }
});

test("wait sleeps for durationMs and reports the capped wait", async () => {
  const started = Date.now();
  const result = await getHandler("wait").execute(ctx({ durationMs: 20 }));
  assert.ok(Date.now() - started >= 15);
  assert.deepEqual(result.output, { waitedMs: 20 });

  const capped = await getHandler("wait").execute(ctx({ durationMs: 0 }));
  assert.deepEqual(capped.output, { waitedMs: 0 });
  assert.ok(MAX_WAIT_MS > 0);
  await assert.rejects(() => getHandler("wait").execute(ctx({ durationMs: -1 })), /durationMs/);
});

test("http_request returns a simulated response and fails on simulated errors", async () => {
  const ok = await getHandler("http_request").execute(ctx({ url: "https://example.test/pay", method: "post" }));
  assert.deepEqual(ok.output, { simulated: true, method: "POST", url: "https://example.test/pay", status: 200, waitedMs: 0 });

  await assert.rejects(
    () => getHandler("http_request").execute(ctx({ mockStatus: 500 })),
    /status 500/,
  );
  await assert.rejects(
    () => getHandler("http_request").execute(ctx({ shouldFail: true, failureMessage: "gateway down" })),
    /gateway down/,
  );
});

test("custom_task deliberate failure drives the compensation demo", async () => {
  assert.deepEqual((await getHandler("custom_task").execute(ctx())).output, { completed: true });
  await assert.rejects(
    () => getHandler("custom_task").execute(ctx({ shouldFail: true })),
    /deliberate failure/,
  );
  // Handlers that can need undo expose compensate().
  assert.equal(typeof getHandler("custom_task").compensate, "function");
  assert.equal(typeof getHandler("http_request").compensate, "function");
});

test("compensate performs a concrete simulated undo and can be made to fail", async () => {
  const custom = getHandler("custom_task");
  assert.deepEqual(
    (await custom.compensate!(ctx({ compensationAction: "refund_payment" }))).output,
    { compensated: true, action: "refund_payment", simulated: true },
  );
  await assert.rejects(
    () => custom.compensate!(ctx({ compensateShouldFail: true })),
    /compensation failed \(simulated\)/,
  );

  const http = getHandler("http_request");
  assert.deepEqual((await http.compensate!(ctx())).output, {
    compensated: true,
    action: "cancel_http_side_effect",
    simulated: true,
  });
  await assert.rejects(() => http.compensate!(ctx({ failCompensation: true })), /compensation failed/);
});

test("condition reports its branch", async () => {
  assert.deepEqual((await getHandler("condition").execute(ctx({ result: false }))).output, {
    result: false,
    branch: "false",
  });
});

test("http_request slow upstream times out as a failed attempt (fast, not stalled)", async () => {
  const started = Date.now();
  await assert.rejects(
    () => getHandler("http_request").execute(ctx({ mockDelayMs: 5_000, timeoutMs: 50 })),
    /timed out after 50ms/,
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1_000, `timeout should fire at ~50ms, took ${elapsed}ms`);
});

test("http_request latency within the timeout budget succeeds", async () => {
  const ok = await getHandler("http_request").execute(ctx({ mockDelayMs: 30, timeoutMs: 2_000 }));
  assert.equal(ok.output?.status, 200);
  assert.equal(ok.output?.waitedMs, 30);
});

test("http_request rejects invalid latency/timeout config", async () => {
  await assert.rejects(() => getHandler("http_request").execute(ctx({ mockDelayMs: -1 })), /mockDelayMs/);
  await assert.rejects(() => getHandler("http_request").execute(ctx({ timeoutMs: 0 })), /timeoutMs/);
});
