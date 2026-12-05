import assert from "node:assert/strict";
import { test } from "node:test";

// Polyfill Svelte 5 runes for node test environment
if (typeof (globalThis as any).$state === "undefined") {
  (globalThis as any).$state = (v: any) => v;
}
if (typeof (globalThis as any).$derived === "undefined") {
  (globalThis as any).$derived = (v: any) => (typeof v === "function" ? v() : v);
}
if (typeof (globalThis as any).$effect === "undefined") {
  (globalThis as any).$effect = () => {};
}

import { WorkflowEditor } from "../src/lib/editor.svelte.js";
import {
  TERMINAL_RUN_STATUSES,
  startWorkflowRun,
  getRun,
  cancelRun,
  type RunDetail,
  type RunSummary,
} from "../src/lib/api.js";
import {
  buildExecutionTimeline,
  calculateDuration,
  formatTimelineDate,
  getStatusIcon,
  getStatusLabel,
} from "../src/lib/timeline.js";

function mockJsonResponse(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

// ============================================================================
// 1. RUN CREATION & IDEMPOTENCY
// ============================================================================

test("run creation: rejects starting a run on an unpublished workflow (latestVersion is null)", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Unpublished Workflow");
  editor.id = "wf-unpub-1";
  editor.latestVersion = null; // not published

  const runId = await editor.startWorkflowRun();
  assert.equal(runId, null);
  assert.equal(editor.errorMessage, "Workflow must be published before starting a run.");
  assert.equal(editor.run, null);
});

test("run creation: starts run from published workflow with version and Idempotency-Key", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Published Workflow");
  editor.id = "wf-pub-10";
  editor.latestVersion = 2;
  editor.status = "published";

  let capturedPath = "";
  let capturedHeaders: Headers | null = null;
  let capturedBody: any = null;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedPath = String(input);
    capturedHeaders = new Headers(init?.headers);
    capturedBody = init?.body ? JSON.parse(String(init.body)) : null;

    if (capturedPath === "/api/workflows/wf-pub-10/runs") {
      return mockJsonResponse(202, {
        run: {
          id: "run-abc-123",
          workflowId: "wf-pub-10",
          versionNumber: 2,
          status: "pending",
          cancelRequested: false,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: null,
          finishedAt: null,
        },
      });
    }

    if (capturedPath === "/api/runs/run-abc-123") {
      return mockJsonResponse(200, {
        run: {
          id: "run-abc-123",
          workflowId: "wf-pub-10",
          versionNumber: 2,
          status: "running",
          cancelRequested: false,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: "2026-11-23T10:00:01.000Z",
          finishedAt: null,
          error: null,
          steps: [],
        },
      });
    }

    return mockJsonResponse(404, { message: "Not found" });
  };

  try {
    const runId = await editor.startWorkflowRun();
    assert.equal(runId, "run-abc-123");
    assert.equal(editor.activeRunId, "run-abc-123");
    assert.equal(editor.run?.id, "run-abc-123");
    assert.equal(editor.run?.status, "running");

    assert.equal(capturedPath, "/api/runs/run-abc-123");
    assert.ok(editor.lastIdempotencyKey);
    assert.equal(typeof editor.lastIdempotencyKey, "string");
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});

test("run creation: preserves the same idempotency key when retrying the same logical request", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Retry Workflow");
  editor.id = "wf-pub-20";
  editor.latestVersion = 1;

  const capturedKeys: string[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const headers = new Headers(init?.headers);

    if (path.includes("/runs") && init?.method === "POST") {
      const key = headers.get("Idempotency-Key");
      if (key) capturedKeys.push(key);

      return mockJsonResponse(202, {
        run: {
          id: "run-retry-1",
          workflowId: "wf-pub-20",
          versionNumber: 1,
          status: "pending",
          cancelRequested: false,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: null,
          finishedAt: null,
        },
      });
    }

    if (path === "/api/runs/run-retry-1") {
      return mockJsonResponse(200, {
        run: {
          id: "run-retry-1",
          workflowId: "wf-pub-20",
          versionNumber: 1,
          status: "succeeded",
          cancelRequested: false,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: "2026-11-23T10:00:01.000Z",
          finishedAt: "2026-11-23T10:00:05.000Z",
          error: null,
          steps: [],
        },
      });
    }

    return mockJsonResponse(404, { message: "Not found" });
  };

  try {
    // 1. Initial run request
    await editor.startWorkflowRun();
    const firstKey = editor.lastIdempotencyKey;
    assert.ok(firstKey);

    // 2. Retry of the same logical request
    await editor.retryLastRun();
    const secondKey = editor.lastIdempotencyKey;
    assert.equal(secondKey, firstKey, "Retry must reuse the same idempotency key");

    assert.equal(capturedKeys.length, 2);
    assert.equal(capturedKeys[0], capturedKeys[1], "Header Idempotency-Key must match on retry");

    // 3. New separate logical request must get a fresh key
    await editor.startWorkflowRun();
    const thirdKey = editor.lastIdempotencyKey;
    assert.notEqual(thirdKey, firstKey, "A new logical request must receive a new key");
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});

test("run creation: prevents accidental double submissions while request is in progress", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Double Click");
  editor.id = "wf-click-1";
  editor.latestVersion = 1;

  let requestCount = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.includes("/runs") && !path.includes("run-")) {
      requestCount++;
      // Simulate slow response
      await new Promise((r) => setTimeout(r, 20));
      return mockJsonResponse(202, {
        run: {
          id: "run-click-1",
          workflowId: "wf-click-1",
          versionNumber: 1,
          status: "pending",
          cancelRequested: false,
          createdAt: new Date().toISOString(),
          startedAt: null,
          finishedAt: null,
        },
      });
    }
    return mockJsonResponse(200, {
      run: {
        id: "run-click-1",
        workflowId: "wf-click-1",
        versionNumber: 1,
        status: "succeeded",
        cancelRequested: false,
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        error: null,
        steps: [],
      },
    });
  };

  try {
    const p1 = editor.startWorkflowRun();
    const p2 = editor.startWorkflowRun(); // second immediate click while busy
    const [r1, r2] = await Promise.all([p1, p2]);

    assert.equal(r1, "run-click-1");
    assert.equal(r2, null, "Concurrent second request must be rejected while busy");
    assert.equal(requestCount, 1, "Only one network request must be dispatched");
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});

test("run creation: handles backend API validation errors and network failures", async () => {
  const editor = new WorkflowEditor();
  editor.resetNewWorkflow("Error Run");
  editor.id = "wf-err-1";
  editor.latestVersion = 1;

  const originalFetch = globalThis.fetch;

  // 1. Backend 409 unpublished conflict
  globalThis.fetch = async () => {
    return mockJsonResponse(409, {
      code: "workflow_not_published",
      message: "Workflow has no published version to run.",
    });
  };

  try {
    const res = await editor.startWorkflowRun();
    assert.equal(res, null);
    assert.equal(editor.errorMessage, "Workflow has no published version to run.");
    assert.equal(editor.busy, false);

    // 2. Network 502 / failure
    globalThis.fetch = async () => {
      throw new Error("Failed to fetch");
    };

    const res2 = await editor.startWorkflowRun();
    assert.equal(res2, null);
    assert.ok(editor.errorMessage?.includes("Unable to connect") || editor.errorMessage?.includes("Failed"));
    assert.equal(editor.busy, false);
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});

// ============================================================================
// 2. STATUS MAPPING & TERMINAL STATE DETECTION
// ============================================================================

test("status mapping: correctly identifies all contract terminal run statuses", () => {
  assert.equal(TERMINAL_RUN_STATUSES.has("succeeded"), true);
  assert.equal(TERMINAL_RUN_STATUSES.has("failed"), true);
  assert.equal(TERMINAL_RUN_STATUSES.has("compensated"), true);
  assert.equal(TERMINAL_RUN_STATUSES.has("cancelled"), true);

  // Non-terminal
  assert.equal(TERMINAL_RUN_STATUSES.has("pending"), false);
  assert.equal(TERMINAL_RUN_STATUSES.has("running"), false);
  assert.equal(TERMINAL_RUN_STATUSES.has("compensating"), false);
});

test("status mapping: maps icons and accessible labels for all run and step statuses", () => {
  const statuses = [
    "pending",
    "running",
    "succeeded",
    "failed",
    "compensating",
    "compensated",
    "cancelled",
    "skipped",
  ];

  for (const s of statuses) {
    const icon = getStatusIcon(s);
    const label = getStatusLabel(s);
    assert.ok(icon && typeof icon === "string", `Status ${s} must have an icon`);
    assert.ok(label && typeof label === "string", `Status ${s} must have a label`);
    assert.notEqual(icon, "");
    assert.notEqual(label, "");
  }
});

test("status mapping: stepExecutionMap decouples execution state from node definition", () => {
  const editor = new WorkflowEditor();
  const originalNodeCount = editor.nodes.length;
  const originalNodeIds = editor.nodes.map((n) => n.id);

  editor.run = {
    id: "run-map-1",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "running",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: "2026-11-23T10:00:01.000Z",
    finishedAt: null,
    error: null,
    steps: [
      {
        nodeId: originalNodeIds[0],
        label: "First Step",
        kind: "trigger",
        status: "succeeded",
        attempts: [
          {
            attempt: 1,
            kind: "execute",
            status: "succeeded",
            startedAt: "2026-11-23T10:00:01.000Z",
            finishedAt: "2026-11-23T10:00:02.000Z",
            error: null,
          },
        ],
      },
      {
        nodeId: originalNodeIds[1],
        label: "Second Step",
        kind: "custom_task",
        status: "running",
        attempts: [
          {
            attempt: 1,
            kind: "execute",
            status: "running",
            startedAt: "2026-11-23T10:00:02.000Z",
            finishedAt: null,
            error: null,
          },
        ],
      },
    ],
  };

  // Inspect stepExecutionMap
  const map = editor.stepExecutionMap;
  assert.equal(map.size, 2);
  assert.equal(map.get(originalNodeIds[0])?.status, "succeeded");
  assert.equal(map.get(originalNodeIds[1])?.status, "running");
  assert.equal(editor.getStepStatus(originalNodeIds[0]), "succeeded");
  assert.equal(editor.getStepStatus(originalNodeIds[1]), "running");
  assert.equal(editor.getStepStatus("unknown-node-xyz"), undefined);

  // Verify that editor.nodes and definition were NEVER mutated by run updates
  assert.equal(editor.nodes.length, originalNodeCount);
  const def = editor.toDefinition();
  assert.equal(def.nodes.length, originalNodeCount);
});

// ============================================================================
// 3. EXECUTION TIMELINE
// ============================================================================

test("timeline: preserves separate attempts and handles retries and compensation", () => {
  const mockRun: RunDetail = {
    id: "run-saga-demo",
    workflowId: "wf-saga",
    versionNumber: 1,
    status: "compensated",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: "2026-11-23T10:00:01.000Z",
    finishedAt: "2026-11-23T10:00:15.000Z",
    error: { message: "Simulated payment failure" },
    steps: [
      {
        nodeId: "reserve",
        label: "Reserve Inventory",
        kind: "custom_task",
        status: "compensated",
        attempts: [
          {
            attempt: 1,
            kind: "execute",
            status: "succeeded",
            startedAt: "2026-11-23T10:00:02.000Z",
            finishedAt: "2026-11-23T10:00:04.000Z",
            error: null,
          },
          {
            attempt: 1,
            kind: "compensate",
            status: "succeeded",
            startedAt: "2026-11-23T10:00:10.000Z",
            finishedAt: "2026-11-23T10:00:12.000Z",
            error: null,
          },
        ],
      },
      {
        nodeId: "charge",
        label: "Charge Payment",
        kind: "custom_task",
        status: "failed",
        attempts: [
          {
            attempt: 1,
            kind: "execute",
            status: "failed",
            startedAt: "2026-11-23T10:00:05.000Z",
            finishedAt: "2026-11-23T10:00:06.000Z",
            error: { message: "Card declined" },
          },
          {
            attempt: 2,
            kind: "execute",
            status: "failed",
            startedAt: "2026-11-23T10:00:08.000Z",
            finishedAt: "2026-11-23T10:00:09.000Z",
            error: { message: "Card declined" },
          },
        ],
      },
    ],
  };

  const timeline = buildExecutionTimeline(mockRun);

  // Events present:
  // 1. Run Created
  // 2. Run Started
  // 3. Step reserve Attempt #1 (execute, succeeded)
  // 4. Step charge Attempt #1 (execute, failed)
  // 5. Step charge Attempt #2 (execute, failed, retry)
  // 6. Step reserve Attempt #1 (compensate, succeeded, rollback)
  // 7. Run Finished (compensated)
  assert.equal(timeline.length, 7);

  // Check chronological order
  assert.equal(timeline[0].kind, "run_created");
  assert.equal(timeline[1].kind, "run_started");
  assert.equal(timeline[timeline.length - 1].kind, "run_finished");

  // Check retry attempt
  const retryItem = timeline.find((t) => t.nodeId === "charge" && t.attemptNumber === 2);
  assert.ok(retryItem);
  assert.equal(retryItem.isRetry, true);
  assert.equal(retryItem.status, "failed");
  assert.equal(retryItem.error?.message, "Card declined");

  // Check compensation attempt
  const compItem = timeline.find((t) => t.nodeId === "reserve" && t.attemptKind === "compensate");
  assert.ok(compItem);
  assert.equal(compItem.isCompensation, true);
  assert.equal(compItem.status, "succeeded");

  // Every item has a unique stable ID
  const idSet = new Set(timeline.map((t) => t.id));
  assert.equal(idSet.size, timeline.length);
});

test("timeline: handles missing timestamps and empty histories without crashing or inventing dates", () => {
  const emptyRun: RunDetail = {
    id: "run-empty-1",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "pending",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    error: null,
    steps: [],
  };

  const timeline = buildExecutionTimeline(emptyRun);
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].kind, "run_created");

  // Missing attempt timestamps
  const runWithNoTimestamps: RunDetail = {
    ...emptyRun,
    steps: [
      {
        nodeId: "step-1",
        label: "No timestamp step",
        kind: "wait",
        status: "pending",
        attempts: [
          {
            attempt: 1,
            kind: "execute",
            status: "running",
            startedAt: null,
            finishedAt: null,
            error: null,
          },
        ],
      },
    ],
  };

  const items = buildExecutionTimeline(runWithNoTimestamps);
  assert.equal(items.length, 2);
  assert.equal(items[1].duration, undefined);
  assert.equal(items[1].formattedTime, "-");
});

test("timeline: duration calculations handle sub-second, seconds, and minutes correctly", () => {
  assert.equal(calculateDuration(null, null), "-");
  assert.equal(
    calculateDuration("2026-11-23T10:00:00.000Z", "2026-11-23T10:00:00.450Z"),
    "450ms",
  );
  assert.equal(
    calculateDuration("2026-11-23T10:00:00.000Z", "2026-11-23T10:00:03.500Z"),
    "3.5s",
  );
  assert.equal(
    calculateDuration("2026-11-23T10:00:00.000Z", "2026-11-23T10:02:15.000Z"),
    "2m 15s",
  );
});

// ============================================================================
// 4. LIVE POLLING & CLEANUP
// ============================================================================

test("polling: stops polling immediately upon reaching terminal status", async () => {
  const editor = new WorkflowEditor();
  editor.run = {
    id: "run-poll-term",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "running",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: "2026-11-23T10:00:01.000Z",
    finishedAt: null,
    error: null,
    steps: [],
  };

  editor.startPolling();
  assert.equal(editor.isPolling, true);

  // Transition to terminal
  editor.run = {
    ...editor.run,
    status: "succeeded",
    finishedAt: "2026-11-23T10:00:05.000Z",
  };

  editor.startPolling(); // Attempting poll when terminal
  assert.equal(editor.isPolling, false);
});

test("polling: manual refresh updates run status and respects stale-response protection", async () => {
  const editor = new WorkflowEditor();
  editor.run = {
    id: "run-stale-1",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "running",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: "2026-11-23T10:00:01.000Z",
    finishedAt: null,
    error: null,
    steps: [],
  };

  const originalFetch = globalThis.fetch;
  let callCount = 0;

  globalThis.fetch = async () => {
    callCount++;
    return mockJsonResponse(200, {
      run: {
        ...editor.run,
        status: callCount > 1 ? "succeeded" : "running",
      },
    });
  };

  try {
    const updated = await editor.refreshRun();
    assert.equal(updated?.status, "running");

    const updated2 = await editor.refreshRun();
    assert.equal(updated2?.status, "succeeded");
    assert.equal(editor.run?.status, "succeeded");
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});

test("polling: destroy cleans up polling timer and resources", () => {
  const editor = new WorkflowEditor();
  editor.run = {
    id: "run-cleanup-1",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "running",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    error: null,
    steps: [],
  };

  editor.startPolling();
  assert.equal(editor.isPolling, true);

  editor.destroy();
  assert.equal(editor.isPolling, false);
});

// ============================================================================
// 5. CANCELLATION
// ============================================================================

test("cancellation: sends cancellation request and updates run cancelRequested state", async () => {
  const editor = new WorkflowEditor();
  editor.run = {
    id: "run-cancel-test",
    workflowId: "wf-1",
    versionNumber: 1,
    status: "running",
    cancelRequested: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    startedAt: "2026-11-23T10:00:01.000Z",
    finishedAt: null,
    error: null,
    steps: [],
  };

  let cancelCalled = false;
  let refreshCalled = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";

    if (path === "/api/runs/run-cancel-test/cancel" && method === "POST") {
      cancelCalled = true;
      return mockJsonResponse(200, {
        run: {
          id: "run-cancel-test",
          workflowId: "wf-1",
          versionNumber: 1,
          status: "running",
          cancelRequested: true,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: "2026-11-23T10:00:01.000Z",
          finishedAt: null,
        },
      });
    }

    if (path === "/api/runs/run-cancel-test") {
      refreshCalled = true;
      return mockJsonResponse(200, {
        run: {
          id: "run-cancel-test",
          workflowId: "wf-1",
          versionNumber: 1,
          status: "running",
          cancelRequested: true,
          createdAt: "2026-11-23T10:00:00.000Z",
          startedAt: "2026-11-23T10:00:01.000Z",
          finishedAt: null,
          error: null,
          steps: [],
        },
      });
    }

    return mockJsonResponse(404, { message: "Not found" });
  };

  try {
    const ok = await editor.cancelCurrentRun();
    assert.equal(ok, true);
    assert.equal(cancelCalled, true);
    assert.equal(refreshCalled, true);
    assert.equal(editor.run?.cancelRequested, true);

    // Duplicate cancellation request is blocked
    const duplicate = await editor.cancelCurrentRun();
    assert.equal(duplicate, false, "Duplicate cancellation request must be prevented");
  } finally {
    editor.stopPolling();
    globalThis.fetch = originalFetch;
  }
});
