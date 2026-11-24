<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { cancelRun, getRun, startWorkflowRun, type RunDetail } from "$lib/api";
  import ExecutionTimeline from "$lib/components/ExecutionTimeline.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { getStatusIcon, getStatusLabel } from "$lib/timeline";
  import { onDestroy, onMount } from "svelte";

  const runId = $derived($page.params.id);

  let run = $state<RunDetail | null>(null);
  let loading = $state(true);
  let refreshing = $state(false);
  let error = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");

  // Cancellation modal & state
  let showCancelModal = $state(false);
  let cancelling = $state(false);

  // Polling state
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;
  let pollSequence = 0;
  let isPolling = $state(false);
  let visibilityListener: (() => void) | null = null;

  const TERMINAL_STATUSES = new Set(["succeeded", "failed", "compensated", "cancelled"]);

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

        if (TERMINAL_STATUSES.has(data.status)) {
          stopPolling();
        }
      }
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
    if (run && TERMINAL_STATUSES.has(run.status)) return;

    isPolling = true;
    scheduleNextPoll();
  }

  function scheduleNextPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }

    if (run && TERMINAL_STATUSES.has(run.status)) {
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

  onMount(() => {
    fetchRunDetail().then(() => {
      startPolling();
    });

    // Inactive-page handling: pause when hidden, immediately refresh & resume when visible
    visibilityListener = () => {
      if (!document.hidden && run && !TERMINAL_STATUSES.has(run.status)) {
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
    if (!run || TERMINAL_STATUSES.has(run.status) || run.cancelRequested) return;
    showCancelModal = true;
  }

  function closeCancelModal() {
    showCancelModal = false;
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

  function formatDate(isoStr: string | null): string {
    if (!isoStr) return "-";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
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
    try {
      const startTime = new Date(start).getTime();
      if (isNaN(startTime)) return "-";
      const finishTime = finish ? new Date(finish).getTime() : Date.now();
      if (isNaN(finishTime)) return "-";
      const diff = Math.max(0, finishTime - startTime);
      if (diff < 1000) return `${diff}ms`;
      if (diff < 60000) return `${(diff / 1000).toFixed(1)}s`;
      return `${Math.floor(diff / 60000)}m ${Math.floor((diff % 60000) / 1000)}s`;
    } catch {
      return "-";
    }
  }

  const isTerminal = $derived(run ? TERMINAL_STATUSES.has(run.status) : false);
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

<div style="padding: 28px; max-width: 1150px; margin: 0 auto; width: 100%;">
  <!-- Back navigation breadcrumb -->
  <nav aria-label="Breadcrumb" style="margin-bottom: 16px; font-size: 11px; color: var(--text-muted); display: flex; align-items: center; gap: 8px;">
    <a href="/runs" style="color: inherit; text-decoration: none;">← All Executions</a>
    <span>/</span>
    <span style="font-family: monospace; color: var(--text-primary);">{runId}</span>
  </nav>

  {#if loading && !run}
    <div style="padding: 60px; text-align: center; color: var(--text-muted);">
      <div style="font-size: 32px; margin-bottom: 8px;">⏱</div>
      <div>Loading execution details...</div>
    </div>
  {:else if error && !run}
    <div style="padding: 30px; background: #fff0eb; border: 1px solid #ffd4c7; border-radius: 8px; color: #b03814; text-align: center;" role="alert">
      <h3 style="margin: 0 0 6px;">Execution not found</h3>
      <p style="font-size: 12px; margin: 0 0 16px;">{error}</p>
      <a href="/runs" class="btn btn-secondary btn-sm">Return to executions</a>
    </div>
  {:else if run}
    <!-- Run Overview Header Card -->
    <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: 8px; padding: 22px 24px; margin-bottom: 24px;">
      <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; flex-wrap: wrap;">
        <div>
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px; flex-wrap: wrap;">
            <h1 style="font-size: 20px; font-weight: 700; color: var(--text-primary); margin: 0; font-family: monospace;">
              {run.id}
            </h1>
            <span class="badge badge-{run.status}" aria-label={`Run status: ${getStatusLabel(run.status)}`}>
              {getStatusIcon(run.status)} {getStatusLabel(run.status)}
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

          <div style="font-size: 12px; color: var(--text-secondary); display: flex; gap: 14px; flex-wrap: wrap; align-items: center;">
            <span>
              <strong>Workflow:</strong>
              <a href="/workflows/{run.workflowId}" style="color: var(--accent-primary); text-decoration: none; margin-left: 4px;">
                {run.workflowId} (v{run.versionNumber})
              </a>
            </span>
            <span>·</span>
            <span><strong>Created:</strong> {formatDate(run.createdAt)}</span>
            {#if run.startedAt}
              <span>·</span>
              <span><strong>Started:</strong> {formatDate(run.startedAt)}</span>
            {/if}
            {#if run.finishedAt}
              <span>·</span>
              <span><strong>Finished:</strong> {formatDate(run.finishedAt)}</span>
            {/if}
            <span>·</span>
            <span><strong>Duration:</strong> {calculateDuration(run.startedAt || run.createdAt, run.finishedAt)}</span>
          </div>
        </div>

        <!-- Action Controls -->
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button
            class="btn btn-secondary btn-sm"
            onclick={() => fetchRunDetail(true)}
            disabled={refreshing}
            title="Manual refresh of execution state"
          >
            <span>{refreshing ? "..." : "🔄"}</span>
            <span>Refresh</span>
          </button>

          {#if !isTerminal && !run.cancelRequested}
            <button
              class="btn btn-danger btn-sm"
              onclick={openCancelModal}
              title="Request cooperative cancellation"
            >
              Cancel Execution
            </button>
          {/if}

          <button
            class="btn btn-secondary btn-sm"
            onclick={handleRerun}
            title="Start a new run for this workflow version"
          >
            ▶ Re-run
          </button>

          <a href="/workflows/{run.workflowId}" class="btn btn-primary btn-sm">
            Open in Studio
          </a>
        </div>
      </div>

      {#if run.error}
        <div style="margin-top: 16px; padding: 12px 14px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; font-size: 12px; color: #991b1b;" role="alert">
          <strong>Failure Summary:</strong> {run.error.message ?? JSON.stringify(run.error)}
        </div>
      {/if}
    </div>

    <!-- Live execution updates banner -->
    {#if !isTerminal}
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 20px; padding: 10px 14px; background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: 6px; font-size: 11px; color: var(--text-secondary);">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="save-dot saving"></span>
          <span><strong>Execution active:</strong> Polling updates every 2 seconds</span>
        </div>
        <div style="color: var(--text-muted);">
          {run.steps.length} steps · {totalAttempts} attempts
        </div>
      </div>
    {:else}
      <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 20px; font-size: 11px; color: var(--text-muted);">
        <span>✓ Execution reached terminal state: <strong>{getStatusLabel(run.status)}</strong></span>
        <span>·</span>
        <span>Polling stopped</span>
      </div>
    {/if}

    <!-- Timeline Component -->
    <ExecutionTimeline {run} />
  {/if}
</div>

<!-- Cancellation Confirmation Modal -->
{#if showCancelModal && run}
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cancel-modal-title">
    <div class="modal-card">
      <h3 id="cancel-modal-title" style="font-size: 16px; font-weight: 700; margin: 0 0 10px; color: var(--text-primary);">
        Cancel Execution?
      </h3>
      <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0 0 18px;">
        Are you sure you want to cancel run <code style="font-weight: 600;">{run.id}</code>?
        The worker execution engine will halt execution gracefully at the next safe step boundary.
      </p>

      <div style="display: flex; justify-content: flex-end; gap: 10px;">
        <button class="btn btn-secondary btn-sm" onclick={closeCancelModal} disabled={cancelling}>
          Keep Running
        </button>
        <button class="btn btn-danger btn-sm" onclick={confirmCancel} disabled={cancelling}>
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
