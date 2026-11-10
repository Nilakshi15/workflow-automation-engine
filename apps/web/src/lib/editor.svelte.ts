import type { Edge, Node } from "@xyflow/svelte";
import type { WorkflowDefinition } from "@workflow/shared";
import { validateWorkflow, type ValidationResult } from "./api";
import { horizontal, sampleEdges, sampleNodes, type StepNodeData } from "./sample";
import type { StepDefinition } from "./steps";

/** Reactive state for the workflow editor page (nodes, edges, validation feedback). */
export class WorkflowEditor {
  name = "Order fulfillment";
  nodes = $state.raw<Node<StepNodeData>[]>(sampleNodes);
  edges = $state.raw<Edge[]>(sampleEdges);
  validation = $state<ValidationResult | null>(null);
  busy = $state(false);

  /** Appends a node for the chosen palette step, laid out on a 3-column grid below the sample row. */
  addStep(step: StepDefinition) {
    const slug = step.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = `${slug}-${crypto.randomUUID().slice(0, 6)}`;
    const count = this.nodes.length;
    this.nodes = [
      ...this.nodes,
      {
        id,
        position: { x: 100 + (count % 3) * 230, y: 250 + Math.floor(count / 3) * 120 },
        data: { label: step.label, kind: step.kind },
        type: step.nodeType,
        ...horizontal,
      },
    ];
    this.clearValidation();
  }

  clearValidation() {
    this.validation = null;
  }

  toDefinition(): WorkflowDefinition {
    return {
      name: this.name,
      nodes: this.nodes.map((node) => ({ id: node.id, type: node.data.kind, config: {} })),
      edges: this.edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target })),
    };
  }

  async validate() {
    this.busy = true;
    this.validation = null;
    try {
      this.validation = await validateWorkflow(this.toDefinition());
    } finally {
      this.busy = false;
    }
  }
}
