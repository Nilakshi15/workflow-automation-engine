import type { Edge, Node, Connection } from "@xyflow/svelte";
import {
  topologicalOrder,
  type DefinitionIssue,
  type WorkflowDefinition,
  type WorkflowDraft,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowStatus,
} from "@workflow/shared";
import {
  createWorkflow,
  getRun,
  getWorkflow,
  publishWorkflow,
  startWorkflowRun,
  TERMINAL_RUN_STATUSES,
  updateWorkflow,
  validateWorkflow,
  type RunDetail,
  type ValidationResult,
  type WorkflowDetail,
} from "./api";
import { horizontal, sampleEdges, sampleNodes, type StepNodeData, type WorkflowEdgeData } from "./sample";
import { getDefaultConfig, type StepDefinition } from "./steps";

/** Reactive state for the visual workflow editor. */
export class WorkflowEditor {
  id = $state<string | null>(null);
  name = $state("Order fulfillment");
  status = $state<WorkflowStatus>("draft");
  latestVersion = $state<number | null>(null);

  nodes = $state<Node<StepNodeData>[]>(sampleNodes);
  edges = $state<Edge<WorkflowEdgeData>[]>(sampleEdges);

  selectedNodeId = $state<string | null>(null);
  selectedEdgeId = $state<string | null>(null);

  validation = $state<ValidationResult | null>(null);
  busy = $state(false);
  saveStatus = $state<"saved" | "unsaved" | "saving" | "error">("saved");
  errorMessage = $state<string | null>(null);

  /** Server-side workflow id alias for HEAD compatibility */
  get workflowId(): string | null {
    return this.id;
  }
  set workflowId(val: string | null) {
    this.id = val;
  }

  /** Latest run detail, polled until terminal (HEAD compatibility) */
  run = $state<RunDetail | null>(null);
  actionError = $state<string | null>(null);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  // Derived properties
  get selectedNode(): Node<StepNodeData> | null {
    if (!this.selectedNodeId) return null;
    return this.nodes.find((n) => n.id === this.selectedNodeId) ?? null;
  }

  get selectedEdge(): Edge<WorkflowEdgeData> | null {
    if (!this.selectedEdgeId) return null;
    return this.edges.find((e) => e.id === this.selectedEdgeId) ?? null;
  }

  get executionOrder(): string[] | null {
    try {
      return topologicalOrder(this.toDefinition());
    } catch {
      return null;
    }
  }

  /** Initialize or load an existing workflow */
  loadWorkflow(workflow: WorkflowDetail) {
    this.id = workflow.id;
    this.name = workflow.name;
    this.status = workflow.status;
    this.latestVersion = workflow.latestVersion;

    this.nodes = (workflow.nodes || []).map((node: WorkflowNode) => ({
      id: node.id,
      type: node.type === "trigger" ? "input" : "default",
      position: node.position ?? { x: 100, y: 150 },
      data: {
        label: node.label ?? node.id,
        kind: node.type,
        config: node.config ?? {},
      },
      ...horizontal,
    }));

    this.edges = (workflow.edges || []).map((edge: WorkflowEdge) => ({
      id: edge.id,
      source: edge.from,
      target: edge.to,
      animated: true,
      label: edge.branch ? `branch: ${edge.branch}` : undefined,
      data: {
        branch: edge.branch,
      },
    }));

    this.clearValidation();
    this.selectedNodeId = null;
    this.selectedEdgeId = null;
    this.saveStatus = "saved";
    this.errorMessage = null;
  }

  /** Reset editor for creating a new workflow */
  resetNewWorkflow(initialName = "Untitled Workflow") {
    this.id = null;
    this.name = initialName;
    this.status = "draft";
    this.latestVersion = null;
    this.nodes = [];
    this.edges = [];
    this.selectedNodeId = null;
    this.selectedEdgeId = null;
    this.clearValidation();
    this.saveStatus = "unsaved";
    this.errorMessage = null;
  }

  /** Add a new node to the canvas */
  addStep(step: StepDefinition) {
    const slug = step.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = `${slug}-${crypto.randomUUID().slice(0, 6)}`;
    const count = this.nodes.length;

    const newNode: Node<StepNodeData> = {
      id,
      position: {
        x: 80 + (count % 3) * 260,
        y: 120 + Math.floor(count / 3) * 160,
      },
      data: {
        label: step.label,
        kind: step.kind,
        config: getDefaultConfig(step.kind),
      },
      type: step.nodeType,
      ...horizontal,
    };

    this.nodes = [...this.nodes, newNode];
    this.selectedNodeId = id;
    this.markDirty();
  }

  /** Delete a specific node and its connected edges */
  deleteNode(nodeId: string) {
    this.nodes = this.nodes.filter((n) => n.id !== nodeId);
    this.edges = this.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
    if (this.selectedNodeId === nodeId) {
      this.selectedNodeId = null;
    }
    this.markDirty();
  }

  /** Delete a specific edge */
  deleteEdge(edgeId: string) {
    this.edges = this.edges.filter((e) => e.id !== edgeId);
    if (this.selectedEdgeId === edgeId) {
      this.selectedEdgeId = null;
    }
    this.markDirty();
  }

  /** Connect two nodes */
  connectNodes(connection: Connection) {
    if (!connection.source || !connection.target || connection.source === connection.target) {
      return;
    }

    const id = `e-${connection.source}-${connection.target}`;
    if (this.edges.some((e) => e.id === id || (e.source === connection.source && e.target === connection.target))) {
      return;
    }

    const sourceNode = this.nodes.find((n) => n.id === connection.source);
    const isCondition = sourceNode?.data.kind === "condition";
    const existingFromSource = this.edges.filter((e) => e.source === connection.source);

    let branch: "true" | "false" | undefined;
    if (isCondition) {
      const hasTrue = existingFromSource.some((e) => e.data?.branch === "true");
      branch = hasTrue ? "false" : "true";
    }

    const newEdge: Edge<WorkflowEdgeData> = {
      id,
      source: connection.source,
      target: connection.target,
      animated: true,
      label: branch ? `branch: ${branch}` : undefined,
      data: { branch },
    };

    this.edges = [...this.edges, newEdge];
    this.markDirty();
  }

  /** Select a node */
  selectNode(id: string | null) {
    this.selectedNodeId = id;
    this.selectedEdgeId = null;
  }

  /** Select an edge */
  selectEdge(id: string | null) {
    this.selectedEdgeId = id;
    this.selectedNodeId = null;
  }

  /** Update selected node label */
  updateNodeLabel(nodeId: string, label: string) {
    this.nodes = this.nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: {
            ...node.data,
            label,
          },
        };
      }
      return node;
    });
    this.markDirty();
  }

  /** Update selected node ID (with edge reference updates) */
  updateNodeId(oldId: string, newId: string) {
    const cleanId = newId.trim();
    if (!cleanId || cleanId === oldId) return;
    if (this.nodes.some((n) => n.id === cleanId)) {
      this.errorMessage = `Node ID '${cleanId}' is already used.`;
      return;
    }

    this.nodes = this.nodes.map((node) => {
      if (node.id === oldId) {
        return { ...node, id: cleanId };
      }
      return node;
    });

    this.edges = this.edges.map((edge) => {
      const source = edge.source === oldId ? cleanId : edge.source;
      const target = edge.target === oldId ? cleanId : edge.target;
      return {
        ...edge,
        id: `e-${source}-${target}`,
        source,
        target,
      };
    });

    if (this.selectedNodeId === oldId) {
      this.selectedNodeId = cleanId;
    }
    this.markDirty();
  }

  /** Update config key for a node */
  updateNodeConfig(nodeId: string, key: string, value: unknown) {
    this.nodes = this.nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: {
            ...node.data,
            config: {
              ...(node.data.config ?? {}),
              [key]: value,
            },
          },
        };
      }
      return node;
    });
    this.markDirty();
  }

  /** Update branch rule on an edge */
  updateEdgeBranch(edgeId: string, branch?: "true" | "false") {
    this.edges = this.edges.map((edge) => {
      if (edge.id === edgeId) {
        return {
          ...edge,
          label: branch ? `branch: ${branch}` : undefined,
          data: { ...edge.data, branch },
        };
      }
      return edge;
    });
    this.markDirty();
  }

  markDirty() {
    this.saveStatus = "unsaved";
    this.clearValidation();
  }

  clearValidation() {
    this.validation = null;
    this.errorMessage = null;
    this.actionError = null;
    this.nodes = this.nodes.map((node) => ({
      ...node,
      class: undefined,
      data: {
        ...node.data,
        hasError: false,
        errorMessage: undefined,
      },
    }));
  }

  /** Convert canvas state into backend WorkflowDefinition format */
  toDefinition(): WorkflowDefinition {
    return {
      name: this.name.trim() || "Untitled Workflow",
      nodes: this.nodes.map((node) => ({
        id: node.id,
        type: node.data.kind,
        label: node.data.label,
        position: {
          x: Math.round(node.position.x),
          y: Math.round(node.position.y),
        },
        config: node.data.config ?? {},
      })),
      edges: this.edges.map((edge) => ({
        id: edge.id,
        from: edge.source,
        to: edge.target,
        branch: edge.data?.branch,
      })),
    };
  }

  /** Convert canvas state into backend WorkflowDraft format */
  toDraft(): WorkflowDraft {
    return this.toDefinition();
  }

  /** Validate graph using the backend endpoint */
  async validate(): Promise<boolean> {
    this.busy = true;
    this.clearValidation();

    try {
      const def = this.toDefinition();
      const res = await validateWorkflow(def);
      this.validation = res;

      if (!res.valid) {
        const errorNodes = new Set(res.issues.map((i) => i.nodeId).filter(Boolean));
        const issueByNode = new Map<string, string>();
        for (const issue of res.issues) {
          if (issue.nodeId && !issueByNode.has(issue.nodeId)) {
            issueByNode.set(issue.nodeId, issue.message);
          }
        }

        this.nodes = this.nodes.map((node) => ({
          ...node,
          class: errorNodes.has(node.id) ? "node-has-error" : undefined,
          data: {
            ...node.data,
            hasError: errorNodes.has(node.id),
            errorMessage: issueByNode.get(node.id),
          },
        }));
      }

      return res.valid;
    } catch (err) {
      this.reportError(err);
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Save current state as draft to backend */
  async saveDraft(): Promise<boolean> {
    this.busy = true;
    this.saveStatus = "saving";
    this.errorMessage = null;

    try {
      const draft = this.toDraft();
      let workflow: WorkflowDetail;

      if (this.id) {
        workflow = await updateWorkflow(this.id, draft);
      } else {
        workflow = await createWorkflow(draft);
        this.id = workflow.id;
      }

      this.status = workflow.status;
      this.latestVersion = workflow.latestVersion;
      this.saveStatus = "saved";
      return true;
    } catch (err) {
      this.saveStatus = "error";
      this.reportError(err);
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** HEAD compatibility alias */
  save() {
    return this.saveDraft();
  }

  /** Publish an immutable version */
  async publish(): Promise<{ versionNumber: number } | null> {
    this.busy = true;
    this.errorMessage = null;

    try {
      // 1. Ensure draft is saved first
      const saved = await this.saveDraft();
      if (!saved || !this.id) {
        return null;
      }

      // 2. Publish version
      const result = await publishWorkflow(this.id);
      this.status = result.workflow.status;
      this.latestVersion = result.version.versionNumber;
      this.saveStatus = "saved";
      return { versionNumber: result.version.versionNumber };
    } catch (err) {
      this.reportError(err);
      return null;
    } finally {
      this.busy = false;
    }
  }

  /** Start a run for the current published workflow */
  async runWorkflow(versionNumber?: number): Promise<string | null> {
    if (!this.id) {
      this.reportError(new Error("Please save and publish the workflow before running."));
      return null;
    }

    if (this.status !== "published" && !this.latestVersion) {
      this.reportError(new Error("Workflow must be published before it can be executed."));
      return null;
    }

    this.busy = true;
    this.errorMessage = null;

    try {
      const runSummary = await startWorkflowRun(this.id, {
        versionNumber: versionNumber ?? (this.latestVersion || undefined),
      });

      // Populate run detail for inline RunPanel
      try {
        this.run = await getRun(runSummary.id);
        this.schedulePoll();
      } catch {
        // If immediate detail fetch fails, polling or navigation will handle it
      }

      return runSummary.id;
    } catch (err) {
      this.reportError(err);
      return null;
    } finally {
      this.busy = false;
    }
  }

  /** HEAD compatibility alias */
  async startWorkflowRun(versionNumber?: number): Promise<void> {
    await this.runWorkflow(versionNumber);
  }

  private schedulePoll() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (!this.run || TERMINAL_RUN_STATUSES.has(this.run.status as never)) return;
    this.pollTimer = setTimeout(async () => {
      try {
        if (this.run) this.run = await getRun(this.run.id);
      } catch (err) {
        this.reportError(err);
        return;
      }
      this.schedulePoll();
    }, 2000);
  }

  private reportError(err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    this.errorMessage = msg;
    this.actionError = msg;
  }
}
