<script lang="ts">
  import { goto } from "$app/navigation";
  import { cancelRun, listRuns, type RunSummary } from "$lib/api";
  import Toast from "$lib/components/Toast.svelte";
  import { getStatusIcon, getStatusLabel } from "$lib/timeline";
  import { onMount } from "svelte";

  let runs = $state<RunSummary[]>([]);
  let loading = $state(true);
  let statusFilter = $state<string>("all");
  let workflowFilter = $state<string>("");
  let errorMessage = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");
  let autoRefresh = $state(true);

  // Cancellation confirmation modal
  let confirmingCancelRunId = $state<string | null>(null);
  let cancelling = $state(false);

  async function loadRuns() {
    loading = true;
    errorMessage = null;
    try {
      const params: { status?: string; workflowId?: string; limit?: number } = { limit: 50 };
      if (statusFilter !== "all") params.status = statusFilter;
      if (workflowFilter.trim()) params.workflowId = workflowFilter.trim();

      const res = await listRuns(params);
      runs = res.runs;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Failed to load execution runs.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loadRuns();

    const interval = setInterval(() => {
      if (autoRefresh && !document.hidden) {
        loadRuns();
      }
    }, 2000);

    return () => clearInterval(interval);
  });

  function promptCancel(runId: string, event: MouseEvent) {
    event.stopPropagation();
    confirmingCancelRunId = runId;
  }

  async function executeCancel() {
    if (!confirmingCancelRunId || cancelling) return;
    const runId = confirmingCancelRunId;
    cancelling = true;

    try {
      await cancelRun(runId);
      toastMessage = `Cancellation requested for run ${runId.slice(0, 8)}...`;
      toastType = "info";
      confirmingCancelRunId = null;
      await loadRuns();
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to cancel run.";
      toastType = "error";
    } finally {
      cancelling = false;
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
        second: "2-digit",
      });
    } catch {
      return isoStr;
    }
  }

  function calculateDuration(start: string | null, finish: string | null): string {
    if (!start) return "-";
    const startTime = new Date(start).getTime();
    const finishTime = finish ? new Date(finish).getTime() : Date.now();
    const diff = Math.max(0, finishTime - startTime);
    if (diff < 1000) return `${diff}ms`;
    if (diff < 60000) return `${(diff / 1000).toFixed(1)}s`;
    return `${Math.floor(diff / 60000)}m ${Math.floor((diff % 60000) / 1000)}s`;
  }
</script>

<div style="padding: 28px; max-width: 1300px; margin: 0 auto; width: 100%;">
  <div style="display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 24px;">
    <div>
      <h1 style="font-size: 22px; font-weight: 700; color: var(--text-primary); margin: 0 0 6px;">
        Workflow Executions
      </h1>
      <p style="font-size: 13px; color: var(--text-secondary); margin: 0;">
        Full audit trail of run lifecycles, step attempts, and saga rollback compensations.
      </p>
    </div>

    <div style="display: flex; align-items: center; gap: 12px;">
      <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-secondary); cursor: pointer;">
        <input type="checkbox" bind:checked={autoRefresh} />
        <span>Live polling (3s)</span>
      </label>
      <button class="btn btn-secondary btn-sm" onclick={loadRuns} disabled={loading}>
        <span>🔄</span>
        <span>Refresh</span>
      </button>
    </div>
  </div>

  {#if errorMessage}
    <div style="padding: 12px 16px; background: #fff0eb; border: 1px solid #ffd4c7; border-radius: 8px; margin-bottom: 20px; color: #b03814; font-size: 12px;">
      ⚠️ {errorMessage}
    </div>
  {/if}

  <!-- Filters Toolbar -->
  <div style="display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px;">
    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
      {#each ["all", "running", "succeeded", "failed", "compensating", "compensated", "cancelled"] as status}
        <button
          class="btn btn-sm {statusFilter === status ? 'btn-primary' : 'btn-secondary'}"
          onclick={() => {
            statusFilter = status;
            loadRuns();
          }}
        >
          {status}
        </button>
      {/each}
    </div>

    <div style="width: 250px;">
      <input
        class="form-input"
        style="width: 100%; height: 32px; font-size: 12px;"
        placeholder="Filter by Workflow ID..."
        bind:value={workflowFilter}
        onchange={loadRuns}
      />
    </div>
  </div>

  <!-- Runs Table -->
  <div class="data-table-wrap">
    {#if loading && runs.length === 0}
      <div style="padding: 40px; text-align: center; color: var(--text-muted); font-size: 13px;">
        Loading executions...
      </div>
    {:else if runs.length === 0}
      <div class="empty-state">
        <div class="empty-icon">⏱</div>
        <h3 class="empty-title">No executions found</h3>
        <p class="empty-desc">
          {statusFilter !== "all" || workflowFilter
            ? "No runs match the specified filter criteria."
            : "Execute a published workflow to generate run history."}
        </p>
      </div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Run ID</th>
            <th>Workflow ID</th>
            <th>Status</th>
            <th>Version</th>
            <th>Duration</th>
            <th>Started At</th>
            <th style="text-align: right;">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each runs as run}
            <tr style="cursor: pointer;" onclick={() => goto(`/runs/${run.id}`)}>
              <td>
                <strong style="font-family: monospace; font-size: 12px;">{run.id}</strong>
                {#if run.cancelRequested}
                  <span style="font-size: 10px; color: var(--accent-primary); display: block;">(Cancel requested)</span>
                {/if}
              </td>
              <td>
                <span style="font-family: monospace; font-size: 11px; color: var(--text-secondary);">{run.workflowId}</span>
              </td>
              <td>
                <span class="badge badge-{run.status}">
                  {run.status}
                </span>
              </td>
              <td>
                <span style="font-family: monospace;">v{run.versionNumber}</span>
              </td>
              <td style="font-size: 11px; color: var(--text-secondary);">
                {calculateDuration(run.startedAt, run.finishedAt)}
              </td>
              <td style="font-size: 11px; color: var(--text-muted);">
                {formatDate(run.startedAt || run.createdAt)}
              </td>
              <td style="text-align: right;">
                <div style="display: inline-flex; gap: 8px;">
                  <a
                    href="/runs/{run.id}"
                    class="btn btn-secondary btn-sm"
                    onclick={(e) => e.stopPropagation()}
                  >
                    View Details
                  </a>

                  {#if run.status === "running" || run.status === "pending" || run.status === "compensating"}
                    {#if !run.cancelRequested}
                      <button
                        class="btn btn-danger btn-sm"
                        onclick={(e) => promptCancel(run.id, e)}
                        title="Request cancellation"
                      >
                        Cancel
                      </button>
                    {/if}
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

{#if confirmingCancelRunId}
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-cancel-title">
    <div class="modal-card">
      <h3 id="modal-cancel-title" style="font-size: 16px; font-weight: 700; margin: 0 0 10px; color: var(--text-primary);">
        Confirm Cancellation
      </h3>
      <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0 0 18px;">
        Request cancellation of execution <code style="font-weight: 600;">{confirmingCancelRunId}</code>?
        The worker will halt execution safely at the next step boundary.
      </p>

      <div style="display: flex; justify-content: flex-end; gap: 10px;">
        <button class="btn btn-secondary btn-sm" onclick={() => (confirmingCancelRunId = null)} disabled={cancelling}>
          Keep Running
        </button>
        <button class="btn btn-danger btn-sm" onclick={executeCancel} disabled={cancelling}>
          {cancelling ? "Requesting..." : "Confirm Cancellation"}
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
  .modal-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    padding: 20px;
  }

  .modal-card {
    background: var(--bg-surface, #ffffff);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 24px;
    max-width: 440px;
    width: 100%;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
  }
</style>
