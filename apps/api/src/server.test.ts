import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { createApp } from "./app.js";

let server: Server;
let base = "";

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const post = (body: unknown) =>
  fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("health endpoints respond", async () => {
  assert.equal((await fetch(`${base}/health/live`)).status, 200);
  assert.equal((await fetch(`${base}/health/ready`)).status, 200);
});

test("valid graph -> 200", async () => {
  const res = await post({
    name: "ok",
    nodes: [{ id: "a", type: "trigger" }, { id: "b", type: "wait" }],
    edges: [{ id: "e", from: "a", to: "b" }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { valid: true, nodeCount: 2 });
});

test("cyclic graph -> 422 with cycle issue", async () => {
  const res = await post({
    name: "bad",
    nodes: [{ id: "a", type: "x" }, { id: "b", type: "x" }],
    edges: [{ id: "1", from: "a", to: "b" }, { id: "2", from: "b", to: "a" }],
  });
  assert.equal(res.status, 422);
  const body = (await res.json()) as { valid: boolean; issues: Array<{ code: string }> };
  assert.equal(body.valid, false);
  assert.equal(body.issues[0].code, "cycle");
});

test("malformed body -> 400", async () => {
  assert.equal((await post({ name: "", nodes: [] })).status, 400);
});

test("invalid JSON body -> 400", async () => {
  const res = await fetch(`${base}/api/workflows/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid-json",
  });

  assert.equal(res.status, 400);
});

test("unknown API route -> 404", async () => {
  const res = await fetch(`${base}/api/unknown`);

  assert.equal(res.status, 404);
});
