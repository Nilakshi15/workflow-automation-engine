<script lang="ts">
  import type { RunDetail } from "$lib/api";
  import { getStatusIcon, getStatusLabel } from "$lib/timeline";

  type Props = {
    run: RunDetail;
    error?: string | null;
    onrefresh?: () => void;
    oncancel?: () => void;
  };

  let { run, error = null, onrefresh, oncancel }: Props = $props();

  const isTerminal = $derived(
    ["succeeded", "failed", "compensated", "cancelled"].includes(run.status),
  );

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

<section class="run-panel" aria-label="Run execution monitoring panel">
  <div class="run-panel-head">
    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
      <h2>
        Execution <span class="run-id" title={run.id}>{run.id.slice(0, 8)}...</span>
      </h2>
      <span class="badge badge-{run.status}" aria-label={`Run status: ${getStatusLabel(run.status)}`}>
        {getStatusIcon(run.status)} {getStatusLabel(run.status)}
      </span>
      <span class="run-meta">v{run.versionNumber}</span>
      {#if run.cancelRequested && run.status !== "cancelled"}
        <span class="badge badge-draft">Cancellation Requested</span>
      {/if}
    </div>

    <div style="display: flex; align-items: center; gap: 8px;">
      {#if onrefresh}
        <button class="btn btn-secondary btn-sm" onclick={onrefresh} title="Manual refresh">
          🔄 Refresh
        </button>
      {/if}
      {#if oncancel && !isTerminal && !run.cancelRequested}
        <button class="btn btn-danger btn-sm" onclick={oncancel} title="Cancel execution">
          Cancel
        </button>
      {/if}
      <a href="/runs/{run.id}" class="btn btn-secondary btn-sm" style="text-decoration: none;">
        Full Details →
      </a>
    </div>
  </div>

  {#if !isTerminal}
    <div class="polling-indicator">
      <span class="save-dot saving"></span>
      <span>Execution in progress · Polling live updates every 2s</span>
    </div>
  {/if}

  {#if run.error}
    <div class="run-error" role="alert">
      <strong>Run Failure:</strong> {run.error.message ?? JSON.stringify(run.error)}
    </div>
  {/if}
  {#if error}
    <div class="run-error" role="alert">
      <strong>Alert:</strong> {error}
    </div>
  {/if}

  <ol class="run-steps">
    {#each run.steps as step, idx (step.nodeId)}
      <li class="run-step step-status-{step.status}">
        <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;">
          <span class="run-step-icon">{getStatusIcon(step.status)}</span>
          <span class="step-num">#{idx + 1}</span>
          <span class="run-step-label">{step.label}</span>
          <code class="run-step-kind">{step.kind}</code>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          {#if step.attempts && step.attempts.length > 0}
            <div class="attempts-mini-list">
              {#each step.attempts as attempt}
                <span
                  class="attempt-pill attempt-{attempt.kind}"
                  title={`${attempt.kind === 'execute' ? 'Execution' : 'Compensation'} Attempt #${attempt.attempt}: ${attempt.status} (${calculateDuration(attempt.startedAt, attempt.finishedAt)})`}
                >
                  {attempt.kind === "execute" ? "Exec" : "Undo"} #{attempt.attempt}
                  <span class="attempt-status-indicator">{getStatusIcon(attempt.status)}</span>
                </span>
              {/each}
            </div>
          {/if}

          <span class="badge badge-{step.status}">
            {getStatusIcon(step.status)} {getStatusLabel(step.status)}
          </span>
        </div>
      </li>
    {/each}
  </ol>
</section>

<style>
  .run-panel {
    margin: 0 28px 28px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    padding: 16px 20px;
    background: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
  }

  .run-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }

  .run-panel-head h2 {
    font-size: 14px;
    margin: 0;
    font-weight: 700;
  }

  .run-id {
    color: var(--text-muted);
    font-weight: 500;
    font-family: monospace;
  }

  .run-meta {
    font-size: 11px;
    color: var(--text-muted);
    font-weight: 500;
  }

  .polling-indicator {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--accent-primary);
    margin-bottom: 12px;
    background: var(--bg-subtle);
    padding: 6px 10px;
    border-radius: 6px;
    width: fit-content;
  }

  .run-error {
    color: #991b1b;
    background: #fef2f2;
    border: 1px solid #fecaca;
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 11px;
    margin-bottom: 12px;
  }

  .run-steps {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .run-step {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: center;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg-subtle);
    font-size: 12px;
  }

  .run-step-icon {
    font-size: 11px;
    font-weight: 700;
  }

  .step-num {
    font-family: monospace;
    font-size: 10px;
    color: var(--text-muted);
  }

  .run-step-label {
    font-weight: 600;
    color: var(--text-primary);
  }

  .run-step-kind {
    color: var(--text-muted);
    font-size: 10px;
    background: #ffffff;
    padding: 1px 4px;
    border-radius: 3px;
    border: 1px solid var(--border-color);
  }

  .attempts-mini-list {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .attempt-status-indicator {
    font-weight: 700;
    margin-left: 2px;
  }
</style>
