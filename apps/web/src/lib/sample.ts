import { Position } from "@xyflow/system";
import type { Edge, Node } from "@xyflow/svelte";
import type { StepKind } from "@workflow/shared";

export type StepNodeData = {
  label: string;
  kind: StepKind;
  config?: Record<string, unknown>;
  hasError?: boolean;
  errorMessage?: string;
};

export type WorkflowEdgeData = {
  branch?: "true" | "false";
};

/** Steps flow left to right, so connection handles sit on the left and right edges. */
export const horizontal = { sourcePosition: Position.Right, targetPosition: Position.Left } as const;

export const sampleNodes: Node<StepNodeData>[] = [
  {
    id: "trigger",
    position: { x: 80, y: 130 },
    data: { label: "Order received", kind: "trigger", config: {} },
    type: "input",
    ...horizontal,
  },
  {
    id: "reserve",
    position: { x: 340, y: 130 },
    data: {
      label: "Reserve inventory",
      kind: "custom_task",
      config: { taskName: "reserve_inventory" },
    },
    ...horizontal,
  },
  {
    id: "charge",
    position: { x: 600, y: 130 },
    data: {
      label: "Charge payment",
      kind: "custom_task",
      config: { taskName: "charge_payment", shouldFail: false },
    },
    ...horizontal,
  },
  {
    id: "ship",
    position: { x: 860, y: 130 },
    data: {
      label: "Create shipment",
      kind: "custom_task",
      config: { taskName: "create_shipment" },
    },
    type: "output",
    ...horizontal,
  },
];

export const sampleEdges: Edge<WorkflowEdgeData>[] = [
  { id: "e-trigger-reserve", source: "trigger", target: "reserve", animated: true },
  { id: "e-reserve-charge", source: "reserve", target: "charge", animated: true },
  { id: "e-charge-ship", source: "charge", target: "ship", animated: true },
];
