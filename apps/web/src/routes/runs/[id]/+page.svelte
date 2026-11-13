<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { cancelRun, getRun, startWorkflowRun, type RunDetail } from "$lib/api";
  import Toast from "$lib/components/Toast.svelte";
  import { onDestroy, onMount } from "svelte";

  const runId = $derived($page.params.id);

  let run = $state<RunDetail | null>(null);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  const TERMINAL_STATUSES = new Set(["succeeded", "failed", "compensated", "cancelled"]);

  async function fetchRunDetail() {
    if (!runId) return;
    try {
      const data = await getRun(runId);
      run = data;

      if (TERMINAL_STATUSES.has(data.status)) {
        stopPolling();
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Failed to load run details.";
      stopPolling();
    } finally {
      loading = false;
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      fetchRunDetail();
    }, 2000);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  onMount(() => {
    fetchRunDetail();
    startPolling();
  });

  onDestroy(() => {
    stopPolling();
  });

  async function handleCancel() {
    if (!run) return;
    try {
      await cancelRun(run.id);
      toastMessage = "Cancellation requested. The worker will finalize cancellation at the next checkpoint.";
      toastType = "info";
      await fetchRunDetail();
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to cancel run.";
      toastType = "error";
    }
  }

  async function handleRerun() {
    if (!run) return;
    try {
      const newRun = await startWorkflowRun(run.workflowId, {
        versionNumber: run.versionNumber,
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

<div style="padding: 28px; max-width: 1100px; margin: 0 auto; width: 100%;">
  <!-- Back navigation breadcrumb -->
  <div style="margin-bottom: 16px; font-size: 11px; color: var(--text-muted); display: flex; align-items: center; gap: 8px;">
    <a href="/runs" style="color: inherit; text-decoration: none;">← All Executions</a>
    <span>/</span>
    <span style="font-family: monospace;">{runId}</span>
  </div>

  {#if loading && !run}
    <div style="padding: 60px; text-align: center; color: var(--text-muted);">
      <div style="font-size: 32px; margin-bottom: 8px;">⏱</div>
      <div>Loading execution details...</div>
    </div>
  {:else if error && !run}
    <div style="padding: 30px; background: #fff0eb; border: 1px solid #ffd4c7; border-radius: 8px; color: #b03814; text-align: center;">
      <h3 style="margin: 0 0 6px;">Execution not found</h3>
      <p style="font-size: 12px; margin: 0 0 16px;">{error}</p>
      <a href="/runs" class="btn btn-secondary btn-sm">Return to executions</a>
    </div>
  {:else if run}
    <!-- Run Overview Header Card -->
    <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: 8px; padding: 22px 24px; margin-bottom: 24px;">
      <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 20px;">
        <div>
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
            <h1 style="font-size: 20px; font-weight: 700; color: var(--text-primary); margin: 0; font-family: monospace;">
              {run.id}
            </h1>
            <span class="badge badge-{run.status}">
              {run.status}
            </span>
            {#if run.cancelRequested}
              <span class="badge badge-draft">Cancellation Requested</span>
            {/if}
          </div>

          <div style="font-size: 12px; color: var(--text-secondary); display: flex; gap: 16px; flex-wrap: wrap;">
            <span>
              <strong>Workflow:</strong>
              <a href="/workflows/{run.workflowId}" style="color: var(--accent-primary); text-decoration: none; margin-left: 4px;">
                {run.workflowId} (v{run.versionNumber})
              </a>
            </span>
            <span>·</span>
            <span><strong>Started:</strong> {formatDate(run.startedAt || run.createdAt)}</span>
            <span>·</span>
            <span><strong>Duration:</strong> {calculateDuration(run.startedAt, run.finishedAt)}</span>
          </div>
        </div>

        <div style="display: flex; gap: 8px;">
          {#if !TERMINAL_STATUSES.has(run.status) && !run.cancelRequested}
            <button class="btn btn-danger btn-sm" onclick={handleCancel}>
              Cancel Execution
            </button>
          {/if}

          <button class="btn btn-secondary btn-sm" onclick={handleRerun}>
            🔄 Re-run
          </button>

          <a href="/workflows/{run.workflowId}" class="btn btn-primary btn-sm">
            Open in Studio
          </a>
        </div>
      </div>

      {#if run.error}
        <div style="margin-top: 16px; padding: 12px 14px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; font-size: 12px; color: #991b1b;">
          <strong>Error:</strong> {run.error.message ?? JSON.stringify(run.error)}
        </div>
      {/if}
    </div>

    <!-- Live execution polling indicator -->
    {#if !TERMINAL_STATUSES.has(run.status)}
      <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px; font-size: 11px; color: var(--accent-primary);">
        <span class="save-dot saving"></span>
        <span>Execution in progress · Polling live updates every 2s</span>
      </div>
    {/if}

    <!-- Step Timeline (DAG Execution Order) -->
    <div style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;">
      <h2 style="font-size: 16px; font-weight: 700; color: var(--text-primary); margin: 0;">
        Step Execution Timeline
      </h2>
      <span style="font-size: 11px; color: var(--text-muted);">
        {run.steps.length} {run.steps.length === 1 ? "step" : "steps"} in DAG execution order
      </span>
    </div>

    <div class="timeline-list">
      {#each run.steps as step, idx}
        <div class="timeline-card {step.status}">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-family: monospace; font-size: 11px; color: var(--text-muted); width: 22px;">
                #{idx + 1}
              </span>
              <strong style="font-size: 13px; color: var(--text-primary);">
                {step.label}
              </strong>
              <span style="font-size: 10px; color: var(--text-muted); font-family: monospace;">
                ({step.nodeId})
              </span>
              <span class="badge badge-draft" style="font-size: 10px;">
                {step.kind}
              </span>
            </div>

            <span class="badge badge-{step.status}">
              {step.status}
            </span>
          </div>

          <!-- Attempts list (Execution & Compensation) -->
          {#if step.attempts && step.attempts.length > 0}
            <div style="margin-top: 6px; border-top: 1px solid var(--border-color); padding-top: 8px;">
              <div style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 700; color: var(--text-muted); margin-bottom: 6px;">
                Attempts ({step.attempts.length})
              </div>

              <div style="display: flex; flex-direction: column; gap: 6px;">
                {#each step.attempts as attempt}
                  <div style="display: flex; align-items: center; justify-content: space-between; font-size: 11px; padding: 6px 10px; background: var(--bg-subtle); border-radius: 6px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <span class="attempt-pill attempt-{attempt.kind}">
                        {attempt.kind === "execute" ? "Execute" : "Compensate (Undo)"}
                      </span>
                      <span>Attempt #{attempt.attempt}</span>
                      <span class="badge badge-{attempt.status}" style="font-size: 9px; padding: 1px 5px;">
                        {attempt.status}
                      </span>
                    </div>

                    <div style="display: flex; align-items: center; gap: 12px; font-size: 11px; color: var(--text-secondary);">
                      {#if attempt.error}
                        <span style="color: var(--accent-red); font-weight: 500;">
                          {attempt.error.message ?? "Attempt failed"}
                        </span>
                      {/if}
                      <span>{calculateDuration(attempt.startedAt, attempt.finishedAt)}</span>
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if toastMessage}
  <Toast
    message={toastMessage}
    type={toastType}
    ondismiss={() => (toastMessage = null)}
  />
{/if}
