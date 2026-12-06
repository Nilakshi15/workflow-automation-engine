import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RUN_STATUSES } from "@workflow/shared";
import type { RunSummary } from "./api.js";
import {
  RUN_STATUS_FILTERS,
  buildListRunsParams,
  countActiveRunFilters,
  createDefaultRunFilters,
  filterRunsClient,
  hasActiveRunFilters,
} from "./run-filters.js";

const SAMPLE_RUNS: RunSummary[] = [
  {
    id: "run_order_101",
    workflowId: "wf_orders",
    versionNumber: 2,
    status: "succeeded",
    cancelRequested: false,
    createdAt: "2026-12-06T10:00:00.000Z",
    startedAt: "2026-12-06T10:00:01.000Z",
    finishedAt: "2026-12-06T10:00:05.000Z",
  },
  {
    id: "run_pay_202",
    workflowId: "wf_payments",
    versionNumber: 1,
    status: "compensated",
    cancelRequested: false,
    createdAt: "2026-12-04T08:00:00.000Z",
    startedAt: "2026-12-04T08:00:02.000Z",
    finishedAt: "2026-12-04T08:00:10.000Z",
  },
  {
    id: "run_ship_303",
    workflowId: "wf_shipping",
    versionNumber: 3,
    status: "pending",
    cancelRequested: false,
    createdAt: "2026-11-20T12:00:00.000Z",
    startedAt: null,
    finishedAt: null,
  },
];

const WORKFLOW_NAMES = new Map<string, string>([
  ["wf_orders", "Order Fulfillment Saga"],
  ["wf_payments", "Payment Reconciliation"],
  ["wf_shipping", "Dispatch Shipment"],
]);

describe("run history filter helpers", () => {
  it("exposes all contract statuses after 'all'", () => {
    assert.deepEqual(RUN_STATUS_FILTERS, ["all", ...RUN_STATUSES]);
  });

  it("tracks default and active filter state", () => {
    const filters = createDefaultRunFilters();
    assert.equal(hasActiveRunFilters(filters), false);
    assert.equal(countActiveRunFilters(filters), 0);

    filters.status = "failed";
    filters.search = "order";
    filters.datePreset = "7d";
    assert.equal(hasActiveRunFilters(filters), true);
    assert.equal(countActiveRunFilters(filters), 3);
  });

  it("builds only supported GET /api/runs query params", () => {
    const defaults = createDefaultRunFilters();
    assert.deepEqual(buildListRunsParams(defaults), { limit: 25 });

    const filtered = {
      ...defaults,
      status: "compensated" as const,
      workflowId: " wf_payments ",
      search: "ignored-in-api-query",
      datePreset: "7d" as const,
    };
    assert.deepEqual(buildListRunsParams(filtered, { limit: 50, cursor: "50" }), {
      limit: 50,
      status: "compensated",
      workflowId: "wf_payments",
      cursor: "50",
    });
  });

  it("filters loaded runs by status and workflowId", () => {
    const byStatus = filterRunsClient(SAMPLE_RUNS, {
      ...createDefaultRunFilters(),
      status: "pending",
    });
    assert.deepEqual(
      byStatus.map((r) => r.id),
      ["run_ship_303"],
    );

    const byWorkflow = filterRunsClient(SAMPLE_RUNS, {
      ...createDefaultRunFilters(),
      workflowId: "wf_payments",
    });
    assert.deepEqual(
      byWorkflow.map((r) => r.id),
      ["run_pay_202"],
    );
  });

  it("searches loaded runs by run ID, workflow ID, or workflow name", () => {
    const byRunId = filterRunsClient(
      SAMPLE_RUNS,
      { ...createDefaultRunFilters(), search: "202" },
      WORKFLOW_NAMES,
    );
    assert.deepEqual(
      byRunId.map((r) => r.id),
      ["run_pay_202"],
    );

    const byWorkflowName = filterRunsClient(
      SAMPLE_RUNS,
      { ...createDefaultRunFilters(), search: "fulfillment" },
      WORKFLOW_NAMES,
    );
    assert.deepEqual(
      byWorkflowName.map((r) => r.id),
      ["run_order_101"],
    );
  });

  it("filters loaded runs by relative date presets and custom date range", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");

    const last24h = filterRunsClient(
      SAMPLE_RUNS,
      { ...createDefaultRunFilters(), datePreset: "24h" },
      WORKFLOW_NAMES,
      now,
    );
    assert.deepEqual(
      last24h.map((r) => r.id),
      ["run_order_101"],
    );

    const last7d = filterRunsClient(
      SAMPLE_RUNS,
      { ...createDefaultRunFilters(), datePreset: "7d" },
      WORKFLOW_NAMES,
      now,
    );
    assert.deepEqual(
      last7d.map((r) => r.id),
      ["run_order_101", "run_pay_202"],
    );

    const custom = filterRunsClient(
      SAMPLE_RUNS,
      {
        ...createDefaultRunFilters(),
        datePreset: "custom",
        fromDate: "2026-12-01",
        toDate: "2026-12-05",
      },
      WORKFLOW_NAMES,
      now,
    );
    assert.deepEqual(
      custom.map((r) => r.id),
      ["run_pay_202"],
    );
  });
});
