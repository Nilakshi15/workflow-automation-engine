<script lang="ts">
  import type { RunDetail } from "$lib/api";

  type Props = { run: RunDetail; error: string | null };
  let { run, error }: Props = $props();

  const statusIcon: Record<string, string> = {
    pending: "○",
    running: "◐",
    succeeded: "✓",
    failed: "✕",
    compensating: "↩",
    compensated: "↩",
    cancelled: "■",
    skipped: "»",
  };
</script>

<section class="run-panel" aria-label="Run timeline">
  <div class="run-panel-head">
    <h2>Run <span class="run-id">{run.id.slice(0, 8)}</span></h2>
    <span class="run-status run-status-{run.status}">{statusIcon[run.status] ?? "○"} {run.status}</span>
    <span class="run-meta">version {run.versionNumber}</span>
    {#if run.cancelRequested}<span class="run-meta">cancellation requested</span>{/if}
  </div>

  {#if run.error}
    <p class="run-error">{run.error.message}</p>
  {/if}
  {#if error}
    <p class="run-error">{error}</p>
  {/if}

  <ol class="run-steps">
    {#each run.steps as step (step.nodeId)}
      <li class="run-step">
        <span class="run-step-icon">{statusIcon[step.status] ?? "○"}</span>
        <span class="run-step-label">{step.label}</span>
        <span class="run-step-kind">{step.kind}</span>
        <span class="run-step-status">{step.status}</span>
        {#if step.attempts.length > 0}
          <span class="run-step-attempts">
            {step.attempts.map((a) => `${a.kind} #${a.attempt}: ${a.status}`).join(" · ")}
          </span>
        {/if}
      </li>
    {/each}
  </ol>
</section>

<style>
  .run-panel {
    margin: 0 28px 28px;
    border: 1px solid #e5e9ef;
    border-radius: 10px;
    padding: 16px 20px;
    background: #fff;
  }
  .run-panel-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .run-panel-head h2 {
    font-size: 14px;
    margin: 0;
  }
  .run-id {
    color: #8a94a6;
    font-weight: 500;
  }
  .run-status {
    font-size: 11px;
    font-weight: 700;
    text-transform: capitalize;
  }
  .run-status-succeeded { color: #1c9d61; }
  .run-status-failed { color: #d64545; }
  .run-status-running, .run-status-compensating { color: #6955ee; }
  .run-status-compensated { color: #b7791f; }
  .run-meta { font-size: 11px; color: #8a94a6; }
  .run-error { color: #d64545; font-size: 12px; }
  .run-steps { list-style: none; margin: 12px 0 0; padding: 0; }
  .run-step {
    display: flex;
    gap: 10px;
    align-items: baseline;
    padding: 6px 0;
    border-top: 1px solid #f0f3f7;
    font-size: 12px;
  }
  .run-step-label { font-weight: 600; }
  .run-step-kind, .run-step-attempts { color: #8a94a6; }
  .run-step-status { margin-left: auto; text-transform: capitalize; }
</style>
