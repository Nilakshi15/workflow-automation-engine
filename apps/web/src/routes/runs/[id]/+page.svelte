<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import {
    cancelRun,
    getRun,
    getWorkflow,
    listRunEvents,
    startWorkflowRun,
    type RunDetail,
    type RunTraceEvent,
  } from "$lib/api";
  import ExecutionTimeline from "$lib/components/ExecutionTimeline.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { isTerminalRun, shouldPollRun } from "$lib/run-status";
  import { calculateDuration, formatTimelineDate, getStatusIcon, getStatusLabel } from "$lib/timeline";
  import { onDestroy, onMount } from "svelte";

  const runId = $derived($page.params.id);

  let run = $state<RunDetail | null>(null);
  let workflowName = $state<string | null>(null);
  let loading = $state(true);
  let refreshing = $state(false);
  let error = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");

  // Active detail tab: timeline vs audit trace events
  let activeTab = $state<"timeline" | "events">("timeline");

  // Audit trace events state (GET /api/runs/:id/events)
  let events = $state<RunTraceEvent[]>([]);
  let eventsTotal = $state(0);
  let eventsCursor = $state<string | null>(null);
  let eventsLoading = $state(false);
  let eventsLoadingMore = $state(false);
  let eventsError = $state<string | null>(null);

  // Cancellation modal & state
  let showCancelModal = $state(false);
  let cancelling = $state(false);

  // Polling state
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;
  let pollSequence = 0;
  let isPolling = $state(false);
  let visibilityListener: (() => void) | null = null;

  async function loadWorkflowName(wfId: string) {
    if (workflowName) return;
    try {
      const wf = await getWorkflow(wfId);
      workflowName = wf.name;
    } catch {
      // Non-blocking: fall back to displaying workflowId
    }
  }

  async function fetchRunEvents(options: { silent?: boolean } = {}) {
    if (!runId) return;
    const silent = options.silent ?? false;
    if (!silent) {
      eventsLoading = true;
      eventsError = null;
    }

    try {
      const limit = silent ? Math.min(500, Math.max(100, events.length)) : 100;
      const res = await listRunEvents(runId, { limit });
      events = res.events;
      eventsTotal = res.total;
      eventsCursor = res.nextCursor;
      eventsError = null;
    } catch (err) {
      if (!silent || events.length === 0) {
        eventsError = err instanceof Error ? err.message : "Failed to load trace events.";
      }
    } finally {
      if (!silent) {
        eventsLoading = false;
      }
    }
  }

  async function loadMoreEvents() {
    if (!runId || !eventsCursor || eventsLoadingMore) return;
    eventsLoadingMore = true;
    try {
      const res = await listRunEvents(runId, { limit: 100, cursor: eventsCursor });
      const seen = new Set(events.map((e) => e.id));
      events = [...events, ...res.events.filter((e) => !seen.has(e.id))];
      eventsTotal = res.total;
      eventsCursor = res.nextCursor;
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to load more trace events.";
      toastType = "error";
    } finally {
      eventsLoadingMore = false;
    }
  }

  async function fetchRunDetail(isManual = false) {
    if (!runId) return;
    if (pollInFlight && !isManual) return;

    if (isManual) refreshing = true;
    pollInFlight = true;
    const currentSeq = ++pollSequence;

    try {
      const data = await getRun(runId);
      if (currentSeq >= pollSequence) {
        run = data;
        error = null;
        loadWorkflowName(data.workflowId);

        if (!shouldPollRun(data.status)) {
          stopPolling();
        }
      }
      fetchRunEvents({ silent: true });
    } catch (err) {
      // Temporary network failure handling: keep existing data if available
      if (!run) {
        error = err instanceof Error ? err.message : "Failed to load execution details.";
        stopPolling();
      }
    } finally {
      pollInFlight = false;
      loading = false;
      if (isManual) refreshing = false;
    }
  }

  function startPolling() {
    stopPolling();
    if (!runId) return;
    if (run && !shouldPollRun(run.status)) return;

    isPolling = true;
    scheduleNextPoll();
  }

  function scheduleNextPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }

    if (run && !shouldPollRun(run.status)) {
      stopPolling();
      return;
    }

    pollTimer = setTimeout(async () => {
      // Skip polling cycle if document is hidden (inactive tab)
      if (typeof document !== "undefined" && document.hidden) {
        scheduleNextPoll();
        return;
      }

      await fetchRunDetail();
      scheduleNextPoll();
    }, 2000);
  }

  function stopPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    isPolling = false;
    pollInFlight = false;
  }

  let mounted = $state(false);
  let loadedRunParam = $state<string | undefined>(undefined);

  function loadRunForParam(targetRunId: string | undefined) {
    stopPolling();
    run = null;
    workflowName = null;
    events = [];
    eventsTotal = 0;
    eventsCursor = null;
    eventsError = null;
    error = null;
    loading = true;
    if (!targetRunId) {
      loading = false;
      return;
    }
    fetchRunEvents();
    fetchRunDetail().then(() => {
      startPolling();
    });
  }

  $effect(() => {
    const id = runId;
    if (mounted && id !== loadedRunParam) {
      loadedRunParam = id;
      loadRunForParam(id);
    }
  });

  onMount(() => {
    mounted = true;
    loadedRunParam = runId;
    loadRunForParam(runId);

    // Inactive-page handling: pause when hidden, immediately refresh & resume when visible
    visibilityListener = () => {
      if (!document.hidden && run && shouldPollRun(run.status)) {
        fetchRunDetail(true).then(() => {
          scheduleNextPoll();
        });
      }
    };
    document.addEventListener("visibilitychange", visibilityListener);
  });

  onDestroy(() => {
    stopPolling();
    if (typeof document !== "undefined" && visibilityListener) {
      document.removeEventListener("visibilitychange", visibilityListener);
      visibilityListener = null;
    }
  });

  function openCancelModal() {
    if (!run || isTerminalRun(run.status) || run.cancelRequested) return;
    showCancelModal = true;
  }

  function closeCancelModal() {
    if (!cancelling) {
      showCancelModal = false;
    }
  }

  async function confirmCancel() {
    if (!run || cancelling) return;
    cancelling = true;

    try {
      const summary = await cancelRun(run.id);
      run = {
        ...run,
        cancelRequested: summary.cancelRequested,
        status: summary.status,
      };
      toastMessage = "Cancellation requested. The worker will halt execution at the next checkpoint.";
      toastType = "info";
      showCancelModal = false;
      await fetchRunDetail(true);
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to cancel execution.";
      toastType = "error";
    } finally {
      cancelling = false;
    }
  }

  async function handleRerun() {
    if (!run) return;
    try {
      const idempotencyKey = crypto.randomUUID();
      const newRun = await startWorkflowRun(run.workflowId, {
        versionNumber: run.versionNumber,
        idempotencyKey,
      });
      goto(`/runs/${newRun.id}`);
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to start rerun.";
      toastType = "error";
    }
  }

  const isTerminal = $derived(run ? isTerminalRun(run.status) : false);
  const totalAttempts = $derived(
    run?.steps?.reduce((acc, step) => acc + (step.attempts?.length ?? 0), 0) ?? 0,
  );
  const hasCompensations = $derived(
    run?.steps?.some((step) => step.attempts?.some((a) => a.kind === "compensate")) ?? false,
  );
  const hasRetries = $derived(
    run?.steps?.some((step) => step.attempts?.some((a) => a.kind === "execute" && a.attempt > 1)) ?? false,
  );
</script>

<div class="run-detail-page">
  <!-- Back navigation breadcrumb -->
  <nav aria-label="Breadcrumb" class="run-breadcrumb">
    <a href="/runs">← All Executions</a>
    <span aria-hidden="true">/</span>
    <span style="font-family: monospace; color: var(--text-primary);">{runId}</span>
  </nav>

  {#if loading && !run}
    <div class="run-loading-box" role="status" aria-live="polite">
      <div style="font-size: 32px; margin-bottom: 8px;" aria-hidden="true">⏱</div>
      <div>Loading execution details...</div>
    </div>
  {:else if error && !run}
    <div class="run-not-found-box" role="alert">
      <h1 style="font-size: 18px; margin: 0 0 6px;">Execution not found</h1>
      <p style="font-size: 12px; margin: 0 0 16px;">{error}</p>
      <a href="/runs" class="btn btn-secondary btn-sm">Return to executions</a>
    </div>
  {:else if run}
    <!-- Run Overview Header Card -->
    <section class="run-overview-card" aria-label="Execution summary">
      <div class="run-overview-head">
        <div>
          <div class="run-badges-row">
            <h1 class="run-title-id">
              {run.id}
            </h1>
            <span class="badge badge-{run.status}" aria-label={`Run status: ${getStatusLabel(run.status)}`}>
              <span aria-hidden="true">{getStatusIcon(run.status)}</span>
              <span>{getStatusLabel(run.status)}</span>
            </span>
            {#if run.cancelRequested && run.status !== "cancelled"}
              <span class="badge badge-draft" title="Worker received cancellation request">
                Cancellation Requested
              </span>
            {/if}
            {#if hasCompensations}
              <span class="attempt-pill attempt-compensate" title="Contains compensated saga steps">
                ↩ Saga Compensated
              </span>
            {/if}
            {#if hasRetries}
              <span class="attempt-pill attempt-execute" title="Contains retried steps">
                ↻ Retried
              </span>
            {/if}
          </div>

          <div class="run-meta-row">
            <span>
              <strong>Workflow:</strong>
              <a href="/workflows/{run.workflowId}" style="color: var(--accent-primary); text-decoration: none; margin-left: 4px; font-weight: 600;">
                {workflowName ? `${workflowName} (${run.workflowId})` : run.workflowId} (v{run.versionNumber})
              </a>
            </span>
            <span aria-hidden="true">·</span>
            <span><strong>Created:</strong> {formatTimelineDate(run.createdAt)}</span>
            {#if run.startedAt}
              <span aria-hidden="true">·</span>
              <span><strong>Started:</strong> {formatTimelineDate(run.startedAt)}</span>
            {/if}
            {#if run.finishedAt}
              <span aria-hidden="true">·</span>
              <span><strong>Finished:</strong> {formatTimelineDate(run.finishedAt)}</span>
            {/if}
            <span aria-hidden="true">·</span>
            <span><strong>Duration:</strong> {calculateDuration(run.startedAt || run.createdAt, run.finishedAt)}</span>
          </div>
        </div>

        <!-- Action Controls -->
        <div class="run-actions-row">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={() => fetchRunDetail(true)}
            disabled={refreshing}
            title="Manual refresh of execution state"
          >
            <span aria-hidden="true">{refreshing ? "..." : "🔄"}</span>
            <span>Refresh</span>
          </button>

          {#if !isTerminal && !run.cancelRequested}
            <button
              type="button"
              class="btn btn-danger btn-sm"
              onclick={openCancelModal}
              title="Request cooperative cancellation"
            >
              Cancel Execution
            </button>
          {/if}

          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={handleRerun}
            title="Start a new run for this workflow version"
          >
            <span aria-hidden="true">▶</span>
            <span>Re-run</span>
          </button>

          <a href="/workflows/{run.workflowId}" class="btn btn-primary btn-sm">
            Open in Studio
          </a>
        </div>
      </div>

      {#if run.error}
        <div class="run-failure-summary" role="alert">
          <strong>Failure Summary:</strong> {run.error.message ?? JSON.stringify(run.error)}
        </div>
      {/if}
    </section>

    <!-- Live execution updates banner -->
    {#if !isTerminal}
      <div class="run-polling-banner" role="status" aria-live="polite">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="save-dot saving" aria-hidden="true"></span>
          <span><strong>Execution active:</strong> Polling updates every 2 seconds</span>
        </div>
        <div style="color: var(--text-muted);">
          {run.steps.length} steps · {totalAttempts} attempts
        </div>
      </div>
    {:else}
      <div class="run-terminal-banner" role="status" aria-live="polite">
        <span aria-hidden="true">✓</span>
        <span>Execution reached terminal state: <strong>{getStatusLabel(run.status)}</strong></span>
        <span aria-hidden="true">·</span>
        <span>Polling stopped</span>
      </div>
    {/if}

    <!-- Detail View Switcher: Execution Timeline vs Audit Trace Events -->
    <div class="detail-tabs" role="tablist" aria-label="Execution inspection views">
      <button
        type="button"
        role="tab"
        id="tab-timeline"
        aria-selected={activeTab === "timeline"}
        aria-controls="panel-timeline"
        class="detail-tab-btn {activeTab === 'timeline' ? 'active' : ''}"
        onclick={() => (activeTab = "timeline")}
      >
        Execution Timeline ({run.steps.length} steps)
      </button>
      <button
        type="button"
        role="tab"
        id="tab-events"
        aria-selected={activeTab === "events"}
        aria-controls="panel-events"
        class="detail-tab-btn {activeTab === 'events' ? 'active' : ''}"
        onclick={() => (activeTab = "events")}
      >
        Audit Trace Events ({eventsTotal || events.length})
      </button>
    </div>

    {#if activeTab === "timeline"}
      <div id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline">
        <ExecutionTimeline {run} />
      </div>
    {:else}
      <div
        id="panel-events"
        role="tabpanel"
        aria-labelledby="tab-events"
        class="trace-events-panel"
      >
        <div class="trace-events-header">
          <div>
            <h2 style="font-size: 15px; font-weight: 700; margin: 0; color: var(--text-primary);">
              Audit Trace Events
            </h2>
            <p style="font-size: 11px; color: var(--text-muted); margin: 2px 0 0;">
              Persisted run lifecycle &amp; step events recorded by the API and worker orchestrator.
            </p>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={() => fetchRunEvents()}
            disabled={eventsLoading}
          >
            <span aria-hidden="true">🔄</span>
            <span>Refresh Trace</span>
          </button>
        </div>

        {#if eventsLoading && events.length === 0}
          <div class="runs-loading-state" role="status" aria-live="polite">
            Loading audit trace events...
          </div>
        {:else if eventsError && events.length === 0}
          <div class="run-failure-summary" role="alert">
            <strong>Unable to load trace events:</strong> {eventsError}
          </div>
        {:else if events.length === 0}
          <div class="empty-state">
            <div class="empty-icon" aria-hidden="true">📜</div>
            <h3 class="empty-title">No trace events recorded yet</h3>
            <p class="empty-desc">
              Audit events appear as the run transitions through queued, started, step attempts, and completion states.
            </p>
          </div>
        {:else}
          <ol class="trace-event-list">
            {#each events as evt (evt.id)}
              <li class="trace-event-item">
                <div class="trace-event-top">
                  <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <code class="trace-event-type">{evt.type}</code>
                    <span class="trace-event-actor">Actor: {evt.actorId}</span>
                  </div>
                  <span class="trace-event-time">{formatTimelineDate(evt.createdAt)}</span>
                </div>
                {#if evt.payload && Object.keys(evt.payload).length > 0}
                  <pre class="trace-event-payload">{JSON.stringify(evt.payload, null, 2)}</pre>
                {/if}
              </li>
            {/each}
          </ol>

          {#if eventsCursor}
            <div style="margin-top: 14px; display: flex; justify-content: center;">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onclick={loadMoreEvents}
                disabled={eventsLoadingMore}
              >
                {eventsLoadingMore ? "Loading..." : "Load More Trace Events"}
              </button>
            </div>
          {/if}
        {/if}
      </div>
    {/if}
  {/if}
</div>

<!-- Cancellation Confirmation Modal -->
{#if showCancelModal && run}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cancel-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) closeCancelModal();
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") closeCancelModal();
    }}
  >
    <div class="modal-dialog" style="max-width: 440px;">
      <div class="modal-header">
        <h2 id="cancel-modal-title" style="font-size: 16px; font-weight: 700; margin: 0; color: var(--text-primary);">
          Cancel Execution?
        </h2>
        <button
          type="button"
          class="btn-icon"
          onclick={closeCancelModal}
          disabled={cancelling}
          aria-label="Close cancel execution dialog"
        >
          ✕
        </button>
      </div>

      <div class="modal-body">
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0;">
          Are you sure you want to cancel run <code style="font-weight: 600;">{run.id}</code>?
          The worker execution engine will halt execution gracefully at the next safe step boundary.
        </p>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary btn-sm" onclick={closeCancelModal} disabled={cancelling}>
          Keep Running
        </button>
        <button type="button" class="btn btn-danger btn-sm" onclick={confirmCancel} disabled={cancelling}>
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
  .run-detail-page {
    padding: 28px;
    max-width: 1150px;
    margin: 0 auto;
    width: 100%;
  }

  .run-breadcrumb {
    margin-bottom: 16px;
    font-size: 11px;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .run-breadcrumb a {
    color: inherit;
    text-decoration: none;
  }

  .run-breadcrumb a:hover {
    text-decoration: underline;
  }

  .run-loading-box {
    padding: 60px;
    text-align: center;
    color: var(--text-muted);
  }

  .run-not-found-box {
    padding: 30px;
    background: #fff0eb;
    border: 1px solid #ffd4c7;
    border-radius: 8px;
    color: #991b1b;
    text-align: center;
  }

  .run-overview-card {
    background: var(--bg-surface);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 22px 24px;
    margin-bottom: 20px;
  }

  .run-overview-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 20px;
    flex-wrap: wrap;
  }

  .run-badges-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
    flex-wrap: wrap;
  }

  .run-title-id {
    font-size: 20px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: monospace;
    word-break: break-all;
  }

  .run-meta-row {
    font-size: 12px;
    color: var(--text-secondary);
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: center;
  }

  .run-actions-row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .run-failure-summary {
    margin-top: 16px;
    padding: 12px 14px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    border-radius: 6px;
    font-size: 12px;
    color: #991b1b;
  }

  .run-polling-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 18px;
    padding: 10px 14px;
    background: var(--bg-surface);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    font-size: 11px;
    color: var(--text-secondary);
  }

  .run-terminal-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 18px;
    font-size: 11px;
    color: var(--text-muted);
  }

  .detail-tabs {
    display: inline-flex;
    gap: 4px;
    background: var(--bg-subtle);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 3px;
    margin-bottom: 18px;
  }

  .detail-tab-btn {
    border: none;
    background: transparent;
    padding: 6px 12px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .detail-tab-btn.active {
    background: #ffffff;
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }

  .trace-events-panel {
    background: var(--bg-surface);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 18px 20px;
  }

  .trace-events-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border-color);
    margin-bottom: 14px;
  }

  .trace-event-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .trace-event-item {
    border: 1px solid var(--border-color);
    background: var(--bg-canvas);
    border-radius: 6px;
    padding: 10px 12px;
  }

  .trace-event-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .trace-event-type {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent-primary);
    background: var(--accent-subtle);
    padding: 2px 6px;
    border-radius: 4px;
  }

  .trace-event-actor {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .trace-event-time {
    font-size: 11px;
    color: var(--text-muted);
  }

  .trace-event-payload {
    margin: 8px 0 0;
    padding: 8px 10px;
    background: #ffffff;
    border: 1px solid var(--border-color);
    border-radius: 4px;
    font-size: 11px;
    color: var(--text-secondary);
    overflow-x: auto;
  }

  .runs-loading-state {
    padding: 30px;
    text-align: center;
    color: var(--text-muted);
    font-size: 12px;
  }

  @media (max-width: 768px) {
    .run-detail-page {
      padding: 16px;
    }

    .run-overview-card {
      padding: 16px;
    }
  }
</style>
