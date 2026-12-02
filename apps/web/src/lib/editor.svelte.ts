import type { Edge, Node } from "@xyflow/svelte";
import type { RunStatus, WorkflowDefinition } from "@workflow/shared";
import {

  ApiError,
  TERMINAL_RUN_STATUSES,
  createWorkflow,
  getRun,
  listRuns,
  publishWorkflow,
  saveWorkflow,
  startRun,
  validateWorkflow,
  type RunDetail,
  type RunSummary,
  type ValidationResult,
} from "./api";
import { horizontal, sampleEdges, sampleNodes, type StepNodeData } from "./sample";
import type { StepDefinition } from "./steps";

/** Reactive state for the workflow editor page (nodes, edges, validation feedback). */
export class WorkflowEditor {
  name = "Order fulfillment";
  nodes = $state.raw<Node<StepNodeData>[]>(sampleNodes);
  edges = $state.raw<Edge[]>(sampleEdges);
  validation = $state<ValidationResult | null>(null);
  busy = $state(false);
  /** Server-side workflow id once the draft has been saved (Week 2). */
  workflowId = $state<string | null>(null);
  latestVersion = $state<number | null>(null);
  /** Latest run detail, polled every 2s until terminal (contract Section 8). */
  run = $state<RunDetail | null>(null);
    runHistory = $state<RunSummary[]>([]);
  historyStatusFilter = $state<RunStatus | "all">("all");
  historyLoading = $state(false);
  historyError = $state<string | null>(null);
  actionError = $state<string | null>(null);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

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

    async loadRunHistory(): Promise<void> {
    this.historyLoading = true;
    this.historyError = null;

    try {
      const params =
        this.historyStatusFilter === "all"
          ? {}
          : { status: this.historyStatusFilter };

      const response = await listRuns(params);
      this.runHistory = response.runs;
    } catch (error) {
      this.historyError =
        error instanceof Error ? error.message : "Unable to load run history.";
    } finally {
      this.historyLoading = false;
    }
  }

    async openRun(runId: string): Promise<void> {
    this.historyError = null;

    try {
      this.run = (await getRun(runId)).run;
      this.schedulePoll();
    } catch (error) {
      this.historyError =
        error instanceof Error ? error.message : "Unable to load this run.";
    }
  }

  toDefinition(): WorkflowDefinition {
    return {
      name: this.name,
      nodes: this.nodes.map((node) => ({
        id: node.id,
        type: node.data.kind,
        label: node.data.label,
        position: node.position,
        config: {},
      })),
      edges: this.edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target })),
    };
  }

  private reportError(error: unknown) {
    this.actionError =
      error instanceof ApiError || error instanceof Error ? error.message : "Something went wrong.";
  }

  /** Save the draft (create on first save, then full-replacement PUT). */
  async saveDraft(): Promise<boolean> {
    this.busy = true;
    this.actionError = null;
    try {
      const definition = this.toDefinition();
      const { workflow } = this.workflowId
        ? await saveWorkflow(this.workflowId, definition)
        : await createWorkflow(definition);
      this.workflowId = workflow.id;
      this.latestVersion = workflow.latestVersion;
      return true;
    } catch (error) {
      this.reportError(error);
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Contract 4.6: save first, then publish what is saved on the server. */
  async publish(): Promise<boolean> {
    if (!(await this.saveDraft())) return false;
    this.busy = true;
    try {
      const { workflow, version } = await publishWorkflow(this.workflowId!);
      this.latestVersion = version.versionNumber;
      void workflow;
      return true;
    } catch (error) {
      this.reportError(error);
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Publish if needed, start a run, then poll its timeline to completion. */
  async startWorkflowRun(): Promise<void> {
    if (this.latestVersion === null && !(await this.publish())) return;
    this.busy = true;
    this.actionError = null;
    try {
      const { run } = await startRun(this.workflowId!, crypto.randomUUID());
      this.run = run;
void this.loadRunHistory();
this.schedulePoll();

    } catch (error) {
      this.reportError(error);
    } finally {
      this.busy = false;
    }
  }

  private schedulePoll() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (!this.run || TERMINAL_RUN_STATUSES.has(this.run.status)) return;
    // Contract Section 8: poll every 2 seconds until a terminal status.
    this.pollTimer = setTimeout(async () => {
      try {
        if (this.run) this.run = (await getRun(this.run.id)).run;
      } catch (error) {
        this.reportError(error);
        return;
      }
      this.schedulePoll();
    }, 2000);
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
