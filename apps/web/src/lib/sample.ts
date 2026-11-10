import { Position, type Edge, type Node } from "@xyflow/svelte";
import type { StepKind } from "@workflow/shared";

export type StepNodeData = { label: string; kind: StepKind };

/** Steps flow left to right, so connection handles sit on the left and right edges. */
export const horizontal = { sourcePosition: Position.Right, targetPosition: Position.Left } as const;

export const sampleNodes: Node<StepNodeData>[] = [
  { id: "trigger", position: { x: 80, y: 130 }, data: { label: "Order received", kind: "trigger" }, type: "input", ...horizontal },
  { id: "reserve", position: { x: 330, y: 130 }, data: { label: "Reserve inventory", kind: "custom_task" }, ...horizontal },
  { id: "charge", position: { x: 590, y: 130 }, data: { label: "Charge payment", kind: "custom_task" }, ...horizontal },
  { id: "ship", position: { x: 850, y: 130 }, data: { label: "Create shipment", kind: "custom_task" }, type: "output", ...horizontal },
];

export const sampleEdges: Edge[] = [
  { id: "e-trigger-reserve", source: "trigger", target: "reserve", animated: true },
  { id: "e-reserve-charge", source: "reserve", target: "charge", animated: true },
  { id: "e-charge-ship", source: "charge", target: "ship", animated: true },
];
