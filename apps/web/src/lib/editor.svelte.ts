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
  updateWorkflow,
  validateWorkflow,
  cancelRun,
  ApiError,
  TERMINAL_RUN_STATUSES,
  type RunDetail,
  type StepExecutionDetail,
  type ValidationResult,
  type WorkflowDetail,
} from "./api";
import { horizontal, sampleEdges, sampleNodes, type StepNodeData, type WorkflowEdgeData } from "./sample";
import { getDefaultConfig, type StepDefinition } from "./steps";
import { validateWorkflowClient, type ClientValidationResult } from "./validation";

export type FlowConnection = Connection | {
  source: string | null;
  target: string | null;
  sourceHandle?: string | null;
  targetHandle?: string | null;
};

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
  clientValidation = $state<ClientValidationResult | null>(null);
  busy = $state(false);
  saveStatus = $state<"saved" | "unsaved" | "saving" | "error">("saved");
  errorMessage = $state<string | null>(null);

  /** Latest run detail, polled every 2s until terminal (API contract Section 8). */
  run = $state<RunDetail | null>(null);
  activeRunId = $state<string | null>(null);
  lastIdempotencyKey = $state<string | null>(null);
  isPolling = $state(false);

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollInFlight = false;
  private pollSequence = 0;
  private visibilityHandler: (() => void) | null = null;
  private mutationCounter = 0;

  /**
   * Execution state mapping keyed by step nodeId.
   * Completely decoupled from editable workflow graph state to avoid mutating
   * node configuration, positions, or saved workflow data.
   */
  get stepExecutionMap(): Map<string, StepExecutionDetail> {
    const map = new Map<string, StepExecutionDetail>();
    if (this.run?.steps) {
      for (const step of this.run.steps) {
        map.set(step.nodeId, step);
      }
    }
    return map;
  }

  getStepExecution(nodeId: string): StepExecutionDetail | undefined {
    return this.stepExecutionMap.get(nodeId);
  }

  getStepStatus(nodeId: string): StepExecutionDetail["status"] | undefined {
    return this.stepExecutionMap.get(nodeId)?.status;
  }

  // Compatibility getters/setters for workflowId and actionError
  get workflowId(): string | null {
    return this.id;
  }
  set workflowId(val: string | null) {
    this.id = val;
  }

  get actionError(): string | null {
    return this.errorMessage;
  }
  set actionError(val: string | null) {
    this.errorMessage = val;
  }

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
    this.stopPolling();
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
    this.run = null;
    this.activeRunId = null;
    this.lastIdempotencyKey = null;
    this.mutationCounter++;
  }

  /** Reset editor for creating a new workflow */
  resetNewWorkflow(initialName = "Untitled Workflow") {
    this.stopPolling();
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
    this.run = null;
    this.activeRunId = null;
    this.lastIdempotencyKey = null;
    this.mutationCounter++;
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

  /** Connect two nodes with graph contract validation */
  connectNodes(connection: FlowConnection): boolean {
    if (!connection.source || !connection.target) {
      return false;
    }

    if (connection.source === connection.target) {
      this.errorMessage = "A step cannot connect to itself (self-loops are not allowed).";
      return false;
    }

    const sourceNode = this.nodes.find((n) => n.id === connection.source);
    const targetNode = this.nodes.find((n) => n.id === connection.target);

    if (!sourceNode || !targetNode) {
      this.errorMessage = "Cannot connect steps: source or target step not found.";
      return false;
    }

    if (targetNode.data.kind === "trigger") {
      this.errorMessage = "Trigger steps are entry points and cannot receive incoming connections.";
      return false;
    }

    const id = `e-${connection.source}-${connection.target}`;
    if (
      this.edges.some(
        (e) => e.id === id || (e.source === connection.source && e.target === connection.target),
      )
    ) {
      this.errorMessage = `A connection already exists between '${sourceNode.data.label}' and '${targetNode.data.label}'.`;
      return false;
    }

    const isCondition = sourceNode.data.kind === "condition";
    const existingFromSource = this.edges.filter((e) => e.source === connection.source);

    let branch: "true" | "false" | undefined;
    if (isCondition) {
      const hasTrue = existingFromSource.some((e) => e.data?.branch === "true");
      const hasFalse = existingFromSource.some((e) => e.data?.branch === "false");

      if (hasTrue && hasFalse) {
        this.errorMessage = `Condition step '${sourceNode.data.label}' already has both true and false branches.`;
        return false;
      }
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
    this.errorMessage = null;
    this.markDirty();
    return true;
  }

  /** Reconnect an existing edge to a new source or target handle */
  reconnectEdge(oldEdge: Edge<WorkflowEdgeData>, newConnection: FlowConnection): boolean {
    if (!newConnection.source || !newConnection.target) {
      return false;
    }

    if (newConnection.source === newConnection.target) {
      this.errorMessage = "A step cannot connect to itself.";
      return false;
    }

    const targetNode = this.nodes.find((n) => n.id === newConnection.target);
    if (targetNode?.data.kind === "trigger") {
      this.errorMessage = "Trigger steps cannot receive incoming connections.";
      return false;
    }

    // Check if new target would duplicate an existing connection (excluding oldEdge)
    const otherEdges = this.edges.filter((e) => e.id !== oldEdge.id);
    if (otherEdges.some((e) => e.source === newConnection.source && e.target === newConnection.target)) {
      this.errorMessage = "Connection already exists between these steps.";
      return false;
    }

    // Remove old edge and add new connection
    this.edges = otherEdges;
    return this.connectNodes(newConnection);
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
    this.mutationCounter++;
    this.saveStatus = "unsaved";
    this.clearValidation();
  }

  clearValidation() {
    this.validation = null;
    this.clientValidation = null;
    this.errorMessage = null;
    this.nodes = this.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        hasError: false,
        errorMessage: undefined,
      },
    }));
  }

  /** Run client-side graph and config validation */
  validateClient(isPublish = false): ClientValidationResult {
    const draft = this.toDraft();
    const result = validateWorkflowClient(draft, { isPublish });
    this.clientValidation = result;

    const errorNodeMap = new Map<string, string>();
    for (const issue of result.issues) {
      if (issue.nodeId && !errorNodeMap.has(issue.nodeId)) {
        errorNodeMap.set(issue.nodeId, issue.message);
      }
    }

    this.nodes = this.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        hasError: errorNodeMap.has(node.id),
        errorMessage: errorNodeMap.get(node.id),
      },
    }));

    return result;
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

  /** Validate graph using client validation + authoritative backend endpoint */
  async validate(): Promise<boolean> {
    this.busy = true;
    this.errorMessage = null;

    // 1. Instant client-side validation
    const clientResult = this.validateClient(false);
    if (clientResult.hasErrors) {
      this.busy = false;
      this.errorMessage = clientResult.errors[0].message;
      return false;
    }

    // 2. Authoritative backend validation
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
          data: {
            ...node.data,
            hasError: errorNodes.has(node.id),
            errorMessage: issueByNode.get(node.id),
          },
        }));
      }

      return res.valid;
    } catch (err) {
      if (err instanceof ApiError && err.errors && err.errors.length > 0) {
        this.validation = {
          valid: false,
          issues: err.errors.map((e) => ({
            code: (e.code as any) ?? "invalid_workflow_graph",
            message: e.message,
            nodeId: e.nodeId,
            edgeId: e.edgeId,
          })),
        };
        const errorNodes = new Set(err.errors.map((i) => i.nodeId).filter(Boolean));
        const issueByNode = new Map<string, string>();
        for (const issue of err.errors) {
          if (issue.nodeId && !issueByNode.has(issue.nodeId)) {
            issueByNode.set(issue.nodeId, issue.message);
          }
        }
        this.nodes = this.nodes.map((node) => ({
          ...node,
          data: {
            ...node.data,
            hasError: errorNodes.has(node.id),
            errorMessage: issueByNode.get(node.id),
          },
        }));
      }
      this.errorMessage = err instanceof Error ? err.message : "Validation error.";
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Save current state as draft to backend */
  async saveDraft(): Promise<boolean> {
    if (this.busy && this.saveStatus === "saving") return false;
    this.busy = true;
    this.saveStatus = "saving";
    this.errorMessage = null;

    const currentSeq = this.mutationCounter;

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

      // Only mark as cleanly saved if no edits occurred while the request was in-flight
      if (this.mutationCounter === currentSeq) {
        this.saveStatus = "saved";
      }
      return true;
    } catch (err) {
      this.saveStatus = "error";
      this.errorMessage = err instanceof Error ? err.message : "Failed to save draft.";
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Publish an immutable version with client and authoritative backend validation */
  async publish(): Promise<{ versionNumber: number } | null> {
    if (this.busy) return null;
    this.busy = true;
    this.errorMessage = null;

    try {
      // 1. Client-side validation: must have valid DAG, trigger, required configs
      const clientCheck = this.validateClient(true);
      if (!clientCheck.valid) {
        this.errorMessage = clientCheck.errors[0]?.message ?? "Workflow validation failed. Please fix errors before publishing.";
        return null;
      }

      // 2. Ensure draft is saved first (contract 4.6)
      const saved = await this.saveDraft();
      if (!saved || !this.id) {
        return null;
      }

      // 3. Publish version via backend endpoint
      const result = await publishWorkflow(this.id);
      this.status = result.workflow.status;
      this.latestVersion = result.version.versionNumber;
      this.saveStatus = "saved";
      this.clearValidation();
      return { versionNumber: result.version.versionNumber };
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.errors.length > 0) {
        this.validation = {
          valid: false,
          issues: err.errors.map((e) => ({
            code: (e.code as any) ?? "invalid_workflow_graph",
            message: e.message,
            nodeId: e.nodeId,
            edgeId: e.edgeId,
          })),
        };
        const errorNodes = new Set(err.errors.map((i) => i.nodeId).filter(Boolean));
        const issueByNode = new Map<string, string>();
        for (const issue of err.errors) {
          if (issue.nodeId && !issueByNode.has(issue.nodeId)) {
            issueByNode.set(issue.nodeId, issue.message);
          }
        }
        this.nodes = this.nodes.map((node) => ({
          ...node,
          data: {
            ...node.data,
            hasError: errorNodes.has(node.id),
            errorMessage: issueByNode.get(node.id),
          },
        }));
      }
      this.errorMessage = err instanceof Error ? err.message : "Failed to publish workflow.";
      return null;
    } finally {
      this.busy = false;
    }
  }

  /**
   * Start a run for the current published workflow and monitor its execution.
   * Requirements (Week 3 Section 3):
   * - Start runs only from published workflows.
   * - Use actual published workflow version.
   * - Include required Idempotency-Key header.
   * - Reuse the same key when retrying the same logical request.
   * - Generate a new unique key for separate requests.
   * - Prevent accidental double submissions while request is in progress.
   */
  async startWorkflowRun(
    options: { versionNumber?: number; idempotencyKey?: string; isRetry?: boolean } | number = {},
  ): Promise<string | null> {
    if (this.busy) return null;

    const opts = typeof options === "number" ? { versionNumber: options } : options;

    if (this.latestVersion === null || this.latestVersion === 0) {
      this.errorMessage = "Workflow must be published before starting a run.";
      return null;
    }

    if (!this.id) {
      this.errorMessage = "Please save and publish the workflow before running.";
      return null;
    }

    this.busy = true;
    this.errorMessage = null;

    // Idempotency: Reuse stable key on retry of the same logical request, generate new key otherwise
    let idempotencyKey: string;
    if (opts.idempotencyKey) {
      idempotencyKey = opts.idempotencyKey;
    } else if (opts.isRetry && this.lastIdempotencyKey) {
      idempotencyKey = this.lastIdempotencyKey;
    } else {
      idempotencyKey = crypto.randomUUID();
    }
    this.lastIdempotencyKey = idempotencyKey;

    try {
      const versionNumber = opts.versionNumber ?? this.latestVersion;
      const runSummary = await startWorkflowRun(this.id, {
        versionNumber,
        idempotencyKey,
      });

      this.activeRunId = runSummary.id;

      // Fetch full initial run details and schedule polling
      try {
        this.run = await getRun(runSummary.id);
      } catch {
        this.run = {
          ...runSummary,
          error: null,
          steps: [],
        };
      }

      this.startPolling();
      return runSummary.id;
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : "Failed to start workflow run.";
      return null;
    } finally {
      this.busy = false;
    }
  }

  /** Retries the last logical run request using the preserved idempotency key */
  async retryLastRun(): Promise<string | null> {
    if (!this.lastIdempotencyKey) {
      return this.startWorkflowRun();
    }
    return this.startWorkflowRun({ isRetry: true, idempotencyKey: this.lastIdempotencyKey });
  }

  /** Alias for startWorkflowRun to preserve caller compatibility */
  async runWorkflow(versionNumber?: number): Promise<string | null> {
    return this.startWorkflowRun(versionNumber !== undefined ? { versionNumber } : {});
  }

  /**
   * Start live execution updates via 2-second periodic polling (contract Section 8).
   * Implements no overlapping requests, stale response protection, inactive page handling,
   * and terminal-state detection.
   */
  startPolling() {
    this.stopPolling();
    if (!this.run || TERMINAL_RUN_STATUSES.has(this.run.status)) return;

    this.isPolling = true;
    this.setupVisibilityListener();
    this.scheduleNextPoll();
  }

  private scheduleNextPoll() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    if (!this.run || TERMINAL_RUN_STATUSES.has(this.run.status)) {
      this.stopPolling();
      return;
    }

    this.pollTimer = setTimeout(async () => {
      // Inactive-page handling: pause polling cycle when tab is hidden
      if (typeof document !== "undefined" && document.hidden) {
        this.scheduleNextPoll();
        return;
      }

      // No overlapping requests
      if (this.pollInFlight) {
        this.scheduleNextPoll();
        return;
      }

      this.pollInFlight = true;
      const currentSeq = ++this.pollSequence;

      try {
        if (this.run) {
          const updated = await getRun(this.run.id);
          // Stale-response protection: discard if an out-of-order earlier poll or newer request intervened
          if (currentSeq >= this.pollSequence && this.run && this.run.id === updated.id) {
            this.run = updated;
            if (TERMINAL_RUN_STATUSES.has(updated.status)) {
              this.stopPolling();
              return;
            }
          }
        }
      } catch {
        // Temporary network failure: retain run state, do not overwrite with empty or fail destructively
      } finally {
        this.pollInFlight = false;
      }

      this.scheduleNextPoll();
    }, 2000);
  }

  /** Manual refresh of current run status */
  async refreshRun(): Promise<RunDetail | null> {
    if (!this.run?.id) return null;
    const currentSeq = ++this.pollSequence;

    try {
      const updated = await getRun(this.run.id);
      if (currentSeq >= this.pollSequence && this.run && this.run.id === updated.id) {
        this.run = updated;
        if (TERMINAL_RUN_STATUSES.has(updated.status)) {
          this.stopPolling();
        }
      }
      return updated;
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : "Failed to refresh run status.";
      return null;
    }
  }

  /** Request cancellation of current active run */
  async cancelCurrentRun(): Promise<boolean> {
    if (!this.run || TERMINAL_RUN_STATUSES.has(this.run.status) || this.run.cancelRequested) {
      return false;
    }

    try {
      const summary = await cancelRun(this.run.id);
      if (this.run) {
        this.run = {
          ...this.run,
          cancelRequested: summary.cancelRequested,
          status: summary.status,
        };
      }
      await this.refreshRun();
      return true;
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : "Failed to cancel run.";
      return false;
    }
  }

  /** Setup listener to pause polling when page is hidden and resume immediately when visible */
  private setupVisibilityListener() {
    if (typeof document === "undefined" || this.visibilityHandler) return;

    this.visibilityHandler = () => {
      if (!document.hidden && this.run && !TERMINAL_RUN_STATUSES.has(this.run.status)) {
        this.refreshRun().then(() => {
          this.scheduleNextPoll();
        });
      }
    };

    document.addEventListener("visibilitychange", this.visibilityHandler);
  }

  /** Stops polling timer and cleans up listeners */
  stopPolling() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.isPolling = false;
    this.pollInFlight = false;

    if (typeof document !== "undefined" && this.visibilityHandler) {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }

  /** Cleanup on unmount */
  destroy() {
    this.stopPolling();
  }
}
