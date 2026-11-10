import assert from "node:assert/strict";
import { test } from "node:test";
import { getHandler } from "./handlers.js";

test("registered handler resolves and runs", async () => {
  const result = await getHandler("trigger").execute({
    runId: "r", tenantId: "t", stepId: "s", attempt: 1, config: {},
  });
  assert.deepEqual(result, {});
});

test("unregistered kind is rejected", () => {
  assert.throws(() => getHandler("arbitrary_script"), /No registered handler/);
});
