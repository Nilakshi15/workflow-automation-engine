<script lang="ts">
  import { goto } from "$app/navigation";
  import {
    cancelRun,
    createWorkflow,
    getRun,
    listRuns,
    listWorkflows,
    startWorkflowRun,
    TERMINAL_RUN_STATUSES,
    type RunDetail,
    type RunSummary,
    type WorkflowSummary,
  } from "$lib/api";
  import { sampleNodes, sampleEdges } from "$lib/sample";
  import { getStatusIcon, getStatusLabel } from "$lib/timeline";
  import RunPanel from "$lib/components/RunPanel.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { onDestroy, onMount } from "svelte";

  let workflows = $state<WorkflowSummary[]>([]);
  let runs = $state<RunSummary[]>([]);
  let loading = $state(true);
  let errorMessage = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");

  // Live run monitoring panel state (integrated from origin/dev)
  let monitoredRun = $state<RunDetail | null>(null);
  let monitoredRunError = $state<string | null>(null);
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;
  let pollSeq = 0;

  // Create workflow modal
  let showCreateModal = $state(false);
  let newWorkflowName = $state("");
  let selectedTemplate = $state<"empty" | "order_saga" | "condition_branch">("empty");
  let creating = $state(false);

  async function loadData() {
    loading = true;
    errorMessage = null;
    try {
      // Do not swallow errors; let genuine API failures surface to the user
      const [wfList, runRes] = await Promise.all([
        listWorkflows(),
        listRuns({ limit: 10 }),
      ]);
      workflows = wfList;
      runs = runRes.runs;
    } catch (err) {
      console.error("Dashboard failed to load data:", err);
      errorMessage = err instanceof Error ? err.message : "Failed to load dashboard data.";
    } finally {
      loading = false;
    }
  }

  function stopRunPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function scheduleRunPoll(runId: string) {
    stopRunPolling();
    if (!monitoredRun || TERMINAL_RUN_STATUSES.has(monitoredRun.status)) return;

    pollTimer = setTimeout(async () => {
      if (typeof document !== "undefined" && document.hidden) {
        scheduleRunPoll(runId);
        return;
      }
      if (pollInFlight) {
        scheduleRunPoll(runId);
        return;
      }
      pollInFlight = true;
      const currentSeq = ++pollSeq;

      try {
        const updated = await getRun(runId);
        if (currentSeq >= pollSeq && monitoredRun?.id === runId) {
          monitoredRun = updated;
          if (TERMINAL_RUN_STATUSES.has(updated.status)) {
            stopRunPolling();
            return;
          }
        }
        // Refresh dashboard runs table quietly
        listRuns({ limit: 10 }).then((res) => {
          runs = res.runs;
        }).catch(() => {});
      } catch (err) {
        monitoredRunError = err instanceof Error ? err.message : "Failed to poll run.";
        return;
      } finally {
        pollInFlight = false;
      }
      scheduleRunPoll(runId);
    }, 2000);
  }

  async function inspectRun(runId: string) {
    stopRunPolling();
    monitoredRunError = null;
    try {
      monitoredRun = await getRun(runId);
      scheduleRunPoll(runId);
    } catch (err) {
      monitoredRunError = err instanceof Error ? err.message : "Failed to load run details.";
    }
  }

  onMount(() => {
    loadData();
  });

  onDestroy(() => {
    stopRunPolling();
  });

  const publishedCount = $derived(workflows.filter((w) => w.status === "published").length);
  const draftCount = $derived(workflows.filter((w) => w.status === "draft").length);
  const successRuns = $derived(runs.filter((r) => r.status === "succeeded").length);
  const successRateLabel = $derived(
    runs.length > 0 ? `${Math.round((successRuns / runs.length) * 100)}%` : "—",
  );

  async function handleCancelMonitoredRun() {
    if (!monitoredRun || TERMINAL_RUN_STATUSES.has(monitoredRun.status) || monitoredRun.cancelRequested) {
      return;
    }
    try {
      const updated = await cancelRun(monitoredRun.id);
      monitoredRun = {
        ...monitoredRun,
        cancelRequested: updated.cancelRequested,
        status: updated.status,
      };
      toastMessage = `Cancellation requested for run ${monitoredRun.id.slice(0, 8)}...`;
      toastType = "info";
      await inspectRun(monitoredRun.id);
    } catch (err) {
      monitoredRunError = err instanceof Error ? err.message : "Failed to cancel run.";
    }
  }

  async function handleCreateWorkflow() {
    if (!newWorkflowName.trim()) return;
    creating = true;
    try {
      let initialNodes: any[] = [];
      let initialEdges: any[] = [];

      if (selectedTemplate === "order_saga") {
        initialNodes = sampleNodes.map((n) => ({
          id: n.id,
          type: n.data.kind,
          label: n.data.label,
          position: n.position,
          config: n.data.config ?? {},
        }));
        initialEdges = sampleEdges.map((e) => ({
          id: e.id,
          from: e.source,
          to: e.target,
        }));
      } else if (selectedTemplate === "condition_branch") {
        initialNodes = [
          {
            id: "trigger",
            type: "trigger",
            label: "Webhook Event",
            position: { x: 80, y: 150 },
            config: {},
          },
          {
            id: "check_fraud",
            type: "condition",
            label: "Check Risk Score",
            position: { x: 340, y: 150 },
            config: { result: true },
          },
          {
            id: "approve",
            type: "custom_task",
            label: "Approve Order",
            position: { x: 600, y: 80 },
            config: { taskName: "approve_order" },
          },
          {
            id: "review",
            type: "custom_task",
            label: "Manual Review",
            position: { x: 600, y: 220 },
            config: { taskName: "manual_review" },
          },
        ];
        initialEdges = [
          { id: "e-trig-cond", from: "trigger", to: "check_fraud" },
          { id: "e-cond-appr", from: "check_fraud", to: "approve", branch: "true" },
          { id: "e-cond-rev", from: "check_fraud", to: "review", branch: "false" },
        ];
      }

      const created = await createWorkflow({
        name: newWorkflowName.trim(),
        nodes: initialNodes,
        edges: initialEdges,
      });

      showCreateModal = false;
      newWorkflowName = "";
      goto(`/workflows/${created.id}`);
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to create workflow.";
      toastType = "error";
    } finally {
      creating = false;
    }
  }

  async function handleQuickRun(workflowId: string, event: MouseEvent) {
    event.stopPropagation();
    try {
      const run = await startWorkflowRun(workflowId);
      toastMessage = `Execution ${run.id.slice(0, 8)} started!`;
      toastType = "success";
      await inspectRun(run.id);
      await loadData();
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to trigger run.";
      toastType = "error";
    }
  }

  function formatDate(isoStr: string | null): string {
    if (!isoStr) return "-";
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  }
</script>

<div class="dashboard-page">
  <!-- Dashboard Top Banner -->
  <div class="dashboard-header">
    <div>
      <h1 class="dashboard-title">
        Workflow Engine Dashboard
      </h1>
      <p class="dashboard-subtitle">
        Orchestration health, workflow definitions, and real-time execution statistics.
      </p>
    </div>

    <div class="dashboard-header-actions">
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadData} disabled={loading}>
        <span aria-hidden="true">🔄</span>
        <span>Refresh</span>
      </button>
      <button type="button" class="btn btn-primary btn-sm" onclick={() => (showCreateModal = true)}>
        <span aria-hidden="true">+</span>
        <span>Create Workflow</span>
      </button>
    </div>
  </div>

  {#if errorMessage}
    <div class="dashboard-error-banner" role="alert">
      <span><span aria-hidden="true">⚠️</span> {errorMessage} (Ensure the API server is running and reachable.)</span>
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadData}>Retry</button>
    </div>
  {/if}

  <!-- Metrics Grid -->
  <div class="metric-grid">
    <div class="metric-card">
      <span class="metric-label">Total Workflows</span>
      <span class="metric-value">{workflows.length}</span>
      <span class="metric-desc">Registered across tenant</span>
    </div>

    <div class="metric-card">
      <span class="metric-label">Published Versions</span>
      <span class="metric-value" style="color: var(--accent-sage);">{publishedCount}</span>
      <span class="metric-desc">Immutable runnable graphs</span>
    </div>

    <div class="metric-card">
      <span class="metric-label">Active Drafts</span>
      <span class="metric-value" style="color: var(--accent-primary);">{draftCount}</span>
      <span class="metric-desc">In-progress definitions</span>
    </div>

    <div class="metric-card">
      <span class="metric-label">Success Rate</span>
      <span class="metric-value">{successRateLabel}</span>
      <span class="metric-desc">{runs.length} recent {runs.length === 1 ? "run" : "runs"}</span>
    </div>
  </div>

  <!-- Content Sections: Workflows & Recent Runs -->
  <div class="dashboard-split-grid">
    <!-- Workflows Summary Card -->
    <div>
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
        <h2 style="font-size: 15px; font-weight: 700; color: var(--text-primary); margin: 0;">
          Workflows
        </h2>
        <a href="/workflows" style="font-size: 12px; color: var(--accent-primary); font-weight: 600; text-decoration: none;">
          View all →
        </a>
      </div>

      <div class="data-table-wrap">
        {#if loading && workflows.length === 0}
          <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 12px;">
            Loading workflows...
          </div>
        {:else if errorMessage && workflows.length === 0}
          <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 12px;">
            Unable to display workflows due to an API error.
          </div>
        {:else if workflows.length === 0}
          <div class="empty-state">
            <div class="empty-icon">🔀</div>
            <h3 class="empty-title">No workflows defined yet</h3>
            <p class="empty-desc">Create your first DAG workflow or start with a sample template.</p>
            <button class="btn btn-primary btn-sm" onclick={() => (showCreateModal = true)}>
              + Create Workflow
            </button>
          </div>
        {:else}
          <table class="data-table">
            <thead>
              <tr>
                <th>Workflow Name</th>
                <th>Status</th>
                <th>Version</th>
                <th style="text-align: right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each workflows.slice(0, 5) as wf}
                <tr style="cursor: pointer;" onclick={() => goto(`/workflows/${wf.id}`)}>
                  <td>
                    <strong>{wf.name}</strong>
                    <div style="font-size: 10px; color: var(--text-muted);">ID: {wf.id}</div>
                  </td>
                  <td>
                    {#if wf.status === "published"}
                      <span class="badge badge-published">Published</span>
                    {:else}
                      <span class="badge badge-draft">Draft</span>
                    {/if}
                  </td>
                  <td>
                    {wf.latestVersion ? `v${wf.latestVersion}` : "-"}
                  </td>
                  <td style="text-align: right;">
                    <div style="display: inline-flex; gap: 6px;">
                      <a href="/workflows/{wf.id}" class="btn btn-secondary btn-sm" onclick={(e) => e.stopPropagation()}>
                        Edit
                      </a>
                      {#if wf.latestVersion}
                        <button
                          class="btn btn-primary btn-sm"
                          onclick={(e) => handleQuickRun(wf.id, e)}
                          title="Execute published version"
                        >
                          ▶ Run
                        </button>
                      {/if}
                    </div>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>

    <!-- Recent Executions Card -->
    <div>
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
        <h2 style="font-size: 15px; font-weight: 700; color: var(--text-primary); margin: 0;">
          Recent Executions
        </h2>
        <a href="/runs" style="font-size: 12px; color: var(--accent-primary); font-weight: 600; text-decoration: none;">
          View all runs →
        </a>
      </div>

      <div class="data-table-wrap">
        {#if loading && runs.length === 0}
          <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 12px;">
            Loading executions...
          </div>
        {:else if errorMessage && runs.length === 0}
          <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 12px;">
            Unable to display executions due to an API error.
          </div>
        {:else if runs.length === 0}
          <div class="empty-state">
            <div class="empty-icon">⏱</div>
            <h3 class="empty-title">No executions recorded</h3>
            <p class="empty-desc">Publish a workflow and trigger a run to see execution results and saga rollbacks.</p>
          </div>
        {:else}
          <table class="data-table">
            <thead>
              <tr>
                <th>Run ID</th>
                <th>Status</th>
                <th>Version</th>
                <th>Created</th>
                <th style="text-align: right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each runs.slice(0, 5) as run}
                <tr style="cursor: pointer;" onclick={() => inspectRun(run.id)}>
                  <td>
                    <strong><code>{run.id.slice(0, 8)}...</code></strong>
                    <div style="font-size: 10px; color: var(--text-muted);">{run.workflowId}</div>
                  </td>
                  <td>
                    <span class="badge badge-{run.status}">
                      <span aria-hidden="true">{getStatusIcon(run.status)}</span>
                      <span>{getStatusLabel(run.status)}</span>
                    </span>
                  </td>
                  <td>v{run.versionNumber}</td>
                  <td style="font-size: 11px; color: var(--text-muted);">
                    {formatDate(run.createdAt)}
                  </td>
                  <td style="text-align: right;">
                    <button
                      class="btn btn-secondary btn-sm"
                      onclick={(e) => {
                        e.stopPropagation();
                        inspectRun(run.id);
                      }}
                      title="Inspect live timeline on dashboard"
                    >
                      Inspect
                    </button>
                    <a
                      href="/runs/{run.id}"
                      class="btn btn-secondary btn-sm"
                      onclick={(e) => e.stopPropagation()}
                    >
                      View →
                    </a>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>
  </div>

  <!-- Live Run Monitoring Panel (Integrated from origin/dev) -->
  {#if monitoredRun}
    <div style="margin-top: 24px; position: relative;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
        <h3 style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin: 0;">
          Live Execution Timeline
        </h3>
        <div style="display: flex; gap: 8px;">
          <a href="/runs/{monitoredRun.id}" class="btn btn-secondary btn-sm">
            Open Full View ↗
          </a>
          <button
            class="btn btn-secondary btn-sm"
            onclick={() => {
              stopRunPolling();
              monitoredRun = null;
            }}
          >
            ✕ Close
          </button>
        </div>
      </div>
      <RunPanel
        run={monitoredRun}
        error={monitoredRunError}
        onrefresh={() => monitoredRun && inspectRun(monitoredRun.id)}
        oncancel={handleCancelMonitoredRun}
      />
    </div>
  {:else if monitoredRunError}
    <div style="margin-top: 24px; padding: 16px; background: #fff0eb; border: 1px solid #ffd4c7; border-radius: 8px; color: #991b1b; font-size: 12px; display: flex; align-items: center; justify-content: space-between;">
      <span><span aria-hidden="true">⚠️</span> {monitoredRunError}</span>
      <button type="button" class="btn btn-secondary btn-sm" aria-label="Dismiss run monitoring error" onclick={() => (monitoredRunError = null)}>✕</button>
    </div>
  {/if}
</div>

<!-- Create Workflow Modal -->
{#if showCreateModal}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="dashboard-create-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) showCreateModal = false;
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") showCreateModal = false;
    }}
  >
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 id="dashboard-create-modal-title" style="margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary);">
          Create New Workflow
        </h3>
        <button type="button" class="btn-icon" aria-label="Close create workflow dialog" onclick={() => (showCreateModal = false)}>✕</button>
      </div>

      <div class="modal-body">
        <div class="form-group">
          <label class="form-label" for="wf-name">Workflow Name</label>
          <input
            id="wf-name"
            class="form-input"
            bind:value={newWorkflowName}
            placeholder="e.g. Order Processing & Fulfillment"
          />
        </div>

        <div class="form-group" style="margin-top: 14px;">
          <span class="form-label">Starter Template</span>
          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 6px;">
            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'empty' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'empty' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="empty" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Blank Canvas</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Empty workflow ready to design from scratch</span>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'order_saga' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'order_saga' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="order_saga" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Order Fulfillment Saga (Demo)</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Trigger → Reserve Inventory → Charge Payment → Ship (with failure & rollback simulation)</span>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'condition_branch' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'condition_branch' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="condition_branch" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Branching & Risk Assessment</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Trigger → Condition Check → True/False branch routing</span>
              </div>
            </label>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary btn-sm" onclick={() => (showCreateModal = false)}>Cancel</button>
        <button
          class="btn btn-primary btn-sm"
          onclick={handleCreateWorkflow}
          disabled={!newWorkflowName.trim() || creating}
        >
          {creating ? "Creating..." : "Create & Open Studio"}
        </button>
      </div>
    </div>
  </div>
{/if}

{#if toastMessage}
  <Toast
    message={toastMessage}
    type={toastType}
    ondismiss={() => (toastMessage = null)}
  />
{/if}

<style>
  .dashboard-page {
    padding: 28px;
    max-width: 1300px;
    margin: 0 auto;
    width: 100%;
  }

  .dashboard-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 24px;
  }

  .dashboard-title {
    font-size: 22px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 6px;
  }

  .dashboard-subtitle {
    font-size: 13px;
    color: var(--text-secondary);
    margin: 0;
  }

  .dashboard-header-actions {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .dashboard-error-banner {
    padding: 12px 16px;
    background: #fff0eb;
    border: 1px solid #ffd4c7;
    border-radius: 8px;
    margin-bottom: 20px;
    color: #991b1b;
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  @media (max-width: 768px) {
    .dashboard-page {
      padding: 16px;
    }
  }
</style>
