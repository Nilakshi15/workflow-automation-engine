<script lang="ts">
  import { goto } from "$app/navigation";
  import { cancelRun, listRuns, listWorkflows, type RunSummary } from "$lib/api";
  import Toast from "$lib/components/Toast.svelte";
  import {
    RUN_STATUS_FILTERS,
    buildListRunsParams,
    countActiveRunFilters,
    createDefaultRunFilters,
    filterRunsClient,
    hasActiveRunFilters,
    type DatePreset,
    type RunFilterState,
  } from "$lib/run-filters";
  import { isTerminalRun } from "$lib/run-status";
  import { calculateDuration, formatTimelineDate, getStatusIcon, getStatusLabel } from "$lib/timeline";
  import { onMount } from "svelte";

  let runs = $state<RunSummary[]>([]);
  let nextCursor = $state<string | null>(null);
  let workflowsList = $state<Array<{ id: string; name: string }>>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let filters = $state<RunFilterState>(createDefaultRunFilters());
  let errorMessage = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");
  let autoRefresh = $state(true);

  // Cancellation confirmation modal
  let confirmingCancelRunId = $state<string | null>(null);
  let cancelling = $state(false);

  const workflowNamesById = $derived(
    new Map(workflowsList.map((w) => [w.id, w.name])),
  );

  const filteredRuns = $derived(
    filterRunsClient(runs, filters, workflowNamesById),
  );

  const filtersActive = $derived(hasActiveRunFilters(filters));
  const activeFilterCount = $derived(countActiveRunFilters(filters));
  const hasClientOnlyFilter = $derived(
    filters.search.trim() !== "" || filters.datePreset !== "all",
  );

  async function loadWorkflowMetadata() {
    try {
      const list = await listWorkflows();
      workflowsList = list.map((w) => ({ id: w.id, name: w.name }));
    } catch {
      // Non-blocking: runs table falls back to displaying workflowId
    }
  }

  async function loadRuns(options: { silent?: boolean } = {}) {
    const silent = options.silent ?? false;
    if (!silent) {
      loading = true;
      errorMessage = null;
    }

    try {
      const limit = silent ? Math.min(100, Math.max(25, runs.length)) : 25;
      const params = buildListRunsParams(filters, { limit });
      const res = await listRuns(params);
      runs = res.runs;
      nextCursor = res.nextCursor;
      errorMessage = null;
    } catch (err) {
      if (!silent || runs.length === 0) {
        errorMessage = err instanceof Error ? err.message : "Failed to load execution runs.";
      }
    } finally {
      if (!silent) {
        loading = false;
      }
    }
  }

  async function loadMoreRuns() {
    if (!nextCursor || loadingMore) return;
    loadingMore = true;
    try {
      const params = buildListRunsParams(filters, { limit: 25, cursor: nextCursor });
      const res = await listRuns(params);
      const seen = new Set(runs.map((r) => r.id));
      const appended = res.runs.filter((r) => !seen.has(r.id));
      runs = [...runs, ...appended];
      nextCursor = res.nextCursor;
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to load additional runs.";
      toastType = "error";
    } finally {
      loadingMore = false;
    }
  }

  function selectStatus(status: RunFilterState["status"]) {
    filters.status = status;
    loadRuns();
  }

  function handleWorkflowChange(event: Event) {
    filters.workflowId = (event.target as HTMLSelectElement).value;
    loadRuns();
  }

  function handleDatePresetChange(event: Event) {
    const preset = (event.target as HTMLSelectElement).value as DatePreset;
    filters.datePreset = preset;
    if (preset !== "custom") {
      filters.fromDate = "";
      filters.toDate = "";
    }
  }

  function resetFilters() {
    const hadServerFilters = filters.status !== "all" || filters.workflowId !== "";
    filters = createDefaultRunFilters();
    if (hadServerFilters) {
      loadRuns();
    }
  }

  onMount(() => {
    loadWorkflowMetadata();
    loadRuns();

    const interval = setInterval(() => {
      if (autoRefresh && !document.hidden && !loading && !loadingMore) {
        loadRuns({ silent: true });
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
      await loadRuns({ silent: true });
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to cancel run.";
      toastType = "error";
    } finally {
      cancelling = false;
    }
  }
</script>

<div class="runs-page">
  <div class="runs-page-header">
    <div>
      <h1 class="runs-page-title">Workflow Executions</h1>
      <p class="runs-page-subtitle">
        Full audit trail of run lifecycles, step attempts, and saga rollback compensations.
      </p>
    </div>

    <div class="runs-header-controls">
      <label class="polling-toggle">
        <input type="checkbox" bind:checked={autoRefresh} />
        <span>Live polling (2s)</span>
      </label>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        onclick={() => loadRuns()}
        disabled={loading}
      >
        <span aria-hidden="true">🔄</span>
        <span>Refresh</span>
      </button>
    </div>
  </div>

  {#if errorMessage}
    <div class="runs-error-banner" role="alert">
      <span><span aria-hidden="true">⚠️</span> {errorMessage}</span>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => loadRuns()}>
        Retry
      </button>
    </div>
  {/if}

  <!-- Filters Toolbar -->
  <section class="filters-panel" aria-label="Run history filters">
    <div class="status-filter-row" role="group" aria-label="Filter runs by execution status">
      {#each RUN_STATUS_FILTERS as status (status)}
        <button
          type="button"
          class="btn btn-sm {filters.status === status ? 'btn-primary' : 'btn-secondary'}"
          aria-pressed={filters.status === status}
          onclick={() => selectStatus(status)}
        >
          {status === "all" ? "All" : getStatusLabel(status)}
        </button>
      {/each}
    </div>

    <div class="filter-inputs-grid">
      <div class="filter-field">
        <label class="form-label" for="runs-search">Search Run ID or Workflow</label>
        <input
          id="runs-search"
          type="search"
          class="form-input"
          placeholder="Run ID, workflow name, or ID..."
          bind:value={filters.search}
        />
      </div>

      <div class="filter-field">
        <label class="form-label" for="runs-workflow-filter">Workflow</label>
        <select
          id="runs-workflow-filter"
          class="form-select"
          value={filters.workflowId}
          onchange={handleWorkflowChange}
        >
          <option value="">All workflows</option>
          {#each workflowsList as wf (wf.id)}
            <option value={wf.id}>{wf.name} ({wf.id})</option>
          {/each}
        </select>
      </div>

      <div class="filter-field">
        <label class="form-label" for="runs-date-preset">Timeframe (Loaded Runs)</label>
        <select
          id="runs-date-preset"
          class="form-select"
          value={filters.datePreset}
          onchange={handleDatePresetChange}
        >
          <option value="all">All dates</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="custom">Custom date range</option>
        </select>
      </div>

      {#if filters.datePreset === "custom"}
        <div class="filter-field">
          <label class="form-label" for="runs-date-from">From Date</label>
          <input
            id="runs-date-from"
            type="date"
            class="form-input"
            bind:value={filters.fromDate}
          />
        </div>

        <div class="filter-field">
          <label class="form-label" for="runs-date-to">To Date</label>
          <input
            id="runs-date-to"
            type="date"
            class="form-input"
            bind:value={filters.toDate}
          />
        </div>
      {/if}

      {#if filtersActive}
        <div class="filter-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={resetFilters}
          >
            Clear Filters ({activeFilterCount})
          </button>
        </div>
      {/if}
    </div>

    <div class="filters-meta">
      <span>
        Showing <strong>{filteredRuns.length}</strong> of <strong>{runs.length}</strong> loaded
        {runs.length === 1 ? "execution" : "executions"}
        {#if nextCursor}
          (more available)
        {/if}
      </span>
      {#if hasClientOnlyFilter && nextCursor}
        <span class="filters-meta-note">
          Search and date filters apply to loaded runs; load more below to inspect older history.
        </span>
      {/if}
    </div>
  </section>

  <!-- Runs Table -->
  <div class="data-table-wrap">
    {#if loading && runs.length === 0}
      <div class="runs-loading-state" role="status" aria-live="polite">
        Loading executions...
      </div>
    {:else if filteredRuns.length === 0}
      <div class="empty-state">
        <div class="empty-icon" aria-hidden="true">⏱</div>
        <h2 class="empty-title">
          {filtersActive ? "No matching executions" : "No executions found"}
        </h2>
        <p class="empty-desc">
          {filtersActive
            ? "No loaded runs match the selected status, workflow, search, or date criteria."
            : "Execute a published workflow to generate run history."}
        </p>
        {#if filtersActive}
          <button type="button" class="btn btn-primary btn-sm" onclick={resetFilters}>
            Reset Filters
          </button>
        {:else}
          <a href="/workflows" class="btn btn-primary btn-sm">Browse Workflows</a>
        {/if}
      </div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Run ID</th>
            <th>Workflow</th>
            <th>Status</th>
            <th>Version</th>
            <th>Duration</th>
            <th>Started At</th>
            <th style="text-align: right;">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each filteredRuns as run (run.id)}
            {@const wfName = workflowNamesById.get(run.workflowId)}
            <tr style="cursor: pointer;" onclick={() => goto(`/runs/${run.id}`)}>
              <td>
                <strong style="font-family: monospace; font-size: 12px;">{run.id}</strong>
                {#if run.cancelRequested && run.status !== "cancelled"}
                  <span style="font-size: 10px; color: var(--accent-primary); display: block;">
                    Cancel requested
                  </span>
                {/if}
              </td>
              <td>
                {#if wfName}
                  <div style="font-weight: 600; color: var(--text-primary); font-size: 12px;">{wfName}</div>
                {/if}
                <span style="font-family: monospace; font-size: 11px; color: var(--text-muted);">{run.workflowId}</span>
              </td>
              <td>
                <span class="badge badge-{run.status}">
                  <span aria-hidden="true">{getStatusIcon(run.status)}</span>
                  <span>{getStatusLabel(run.status)}</span>
                </span>
              </td>
              <td>
                <span style="font-family: monospace;">v{run.versionNumber}</span>
              </td>
              <td style="font-size: 11px; color: var(--text-secondary);">
                {calculateDuration(run.startedAt, run.finishedAt)}
              </td>
              <td style="font-size: 11px; color: var(--text-muted);">
                {formatTimelineDate(run.startedAt || run.createdAt)}
              </td>
              <td style="text-align: right;">
                <div style="display: inline-flex; gap: 8px;">
                  <a
                    href="/runs/{run.id}"
                    class="btn btn-secondary btn-sm"
                    onclick={(e) => e.stopPropagation()}
                    aria-label={`View details for run ${run.id}`}
                  >
                    View Details
                  </a>

                  {#if !isTerminalRun(run.status) && !run.cancelRequested}
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      onclick={(e) => promptCancel(run.id, e)}
                      aria-label={`Cancel run ${run.id}`}
                      title="Request cancellation"
                    >
                      Cancel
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

  {#if nextCursor}
    <div class="pagination-bar">
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        onclick={loadMoreRuns}
        disabled={loadingMore}
      >
        {loadingMore ? "Loading older runs..." : "Load More Runs"}
      </button>
    </div>
  {/if}
</div>

{#if confirmingCancelRunId}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="modal-cancel-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget && !cancelling) confirmingCancelRunId = null;
    }}
    onkeydown={(e) => {
      if (e.key === "Escape" && !cancelling) confirmingCancelRunId = null;
    }}
  >
    <div class="modal-dialog" style="max-width: 440px;">
      <div class="modal-header">
        <h2 id="modal-cancel-title" style="font-size: 16px; font-weight: 700; margin: 0; color: var(--text-primary);">
          Confirm Cancellation
        </h2>
        <button
          type="button"
          class="btn-icon"
          onclick={() => (confirmingCancelRunId = null)}
          disabled={cancelling}
          aria-label="Close cancellation confirmation dialog"
        >
          ✕
        </button>
      </div>

      <div class="modal-body">
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0;">
          Request cancellation of execution <code style="font-weight: 600;">{confirmingCancelRunId}</code>?
          The worker will halt execution safely at the next step boundary.
        </p>
      </div>

      <div class="modal-footer">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          onclick={() => (confirmingCancelRunId = null)}
          disabled={cancelling}
        >
          Keep Running
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          onclick={executeCancel}
          disabled={cancelling}
        >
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
  .runs-page {
    padding: 28px;
    max-width: 1300px;
    margin: 0 auto;
    width: 100%;
  }

  .runs-page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 20px;
  }

  .runs-page-title {
    font-size: 22px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 6px;
  }

  .runs-page-subtitle {
    font-size: 13px;
    color: var(--text-secondary);
    margin: 0;
  }

  .runs-header-controls {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .polling-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .runs-error-banner {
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
  }

  .filters-panel {
    background: var(--bg-surface);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 16px;
    margin-bottom: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .status-filter-row {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .filter-inputs-grid {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
  }

  .filter-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 180px;
    flex: 1 1 200px;
  }

  .filter-actions {
    display: flex;
    align-items: center;
    padding-bottom: 2px;
  }

  .filters-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 11px;
    color: var(--text-muted);
    border-top: 1px solid var(--border-color);
    padding-top: 10px;
  }

  .filters-meta-note {
    color: var(--text-secondary);
  }

  .runs-loading-state {
    padding: 40px;
    text-align: center;
    color: var(--text-muted);
    font-size: 13px;
  }

  .pagination-bar {
    margin-top: 16px;
    display: flex;
    justify-content: center;
  }

  @media (max-width: 768px) {
    .runs-page {
      padding: 16px;
    }
  }
</style>
