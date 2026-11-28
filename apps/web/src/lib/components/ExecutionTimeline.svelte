<script lang="ts">
  import type { RunDetail } from "$lib/api";
  import {
    buildExecutionTimeline,
    getStatusIcon,
    getStatusLabel,
    type TimelineItem,
  } from "$lib/timeline";

  type Props = {
    run: RunDetail;
    viewMode?: "chronological" | "steps";
  };

  let { run, viewMode = "chronological" }: Props = $props();

  let activeMode = $state<"chronological" | "steps">("chronological");

  $effect(() => {
    activeMode = viewMode;
  });

  const timelineItems = $derived(buildExecutionTimeline(run));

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

<div class="execution-timeline-container" role="region" aria-label="Workflow execution timeline">
  <!-- Mode Switcher & Stats Header -->
  <div class="timeline-header">
    <div class="timeline-title-group">
      <h3 class="timeline-heading">
        Execution Progress & Timeline
      </h3>
      <span class="timeline-subheading">
        {timelineItems.length} {timelineItems.length === 1 ? "event" : "events"} recorded
      </span>
    </div>

    <div class="view-mode-toggle" role="group" aria-label="Timeline view mode">
      <button
        class="toggle-btn {activeMode === 'chronological' ? 'active' : ''}"
        onclick={() => (activeMode = "chronological")}
        aria-pressed={activeMode === "chronological"}
      >
        <span>⏱ Chronological</span>
      </button>
      <button
        class="toggle-btn {activeMode === 'steps' ? 'active' : ''}"
        onclick={() => (activeMode = "steps")}
        aria-pressed={activeMode === "steps"}
      >
        <span>🔀 By DAG Step</span>
      </button>
    </div>
  </div>

  {#if timelineItems.length === 0}
    <div class="timeline-empty-state">
      <div class="empty-icon">⏳</div>
      <div class="empty-title">No execution events recorded yet</div>
      <p class="empty-desc">
        The execution has been initialized and is awaiting worker dispatch.
      </p>
    </div>
  {:else if activeMode === "chronological"}
    <!-- Chronological Timeline Stream -->
    <ol class="chronological-stream" aria-label="Chronological events stream">
      {#each timelineItems as item (item.id)}
        <li class="stream-item item-{item.kind} item-status-{item.status}">
          <div class="stream-bullet" aria-hidden="true">
            <span class="status-symbol">{getStatusIcon(item.status)}</span>
          </div>

          <div class="stream-content">
            <div class="stream-header-row">
              <div class="stream-title-group">
                <span class="stream-title">{item.title}</span>
                {#if item.isRetry}
                  <span class="attempt-pill attempt-execute" title="Retry attempt">
                    Retry #{item.attemptNumber}
                  </span>
                {/if}
                {#if item.isCompensation}
                  <span class="attempt-pill attempt-compensate" title="Compensation saga rollback">
                    ↩ Compensate
                  </span>
                {/if}
              </div>

              <div class="stream-badges">
                <span class="badge badge-{item.status}" aria-label={`Status: ${getStatusLabel(item.status)}`}>
                  {getStatusIcon(item.status)} {getStatusLabel(item.status)}
                </span>
              </div>
            </div>

            {#if item.subtitle}
              <div class="stream-subtitle">{item.subtitle}</div>
            {/if}

            <div class="stream-meta-row">
              <span class="stream-time" title={item.timestamp ?? "No timestamp available"}>
                <strong>Time:</strong> {item.formattedTime}
              </span>
              {#if item.duration}
                <span class="stream-sep">·</span>
                <span class="stream-duration">
                  <strong>Duration:</strong> {item.duration}
                </span>
              {/if}
              {#if item.nodeId}
                <span class="stream-sep">·</span>
                <span class="stream-node-id">
                  <strong>Step ID:</strong> <code>{item.nodeId}</code>
                </span>
              {/if}
            </div>

            {#if item.error}
              <div class="stream-error-box" role="alert">
                <strong>Failure Detail:</strong> {item.error.message ?? JSON.stringify(item.error)}
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  {:else}
    <!-- Step-by-Step DAG Grouped View -->
    <div class="steps-grouped-view">
      {#if !run.steps || run.steps.length === 0}
        <div class="timeline-empty-state">
          <p>No step definitions available for this execution.</p>
        </div>
      {:else}
        {#each run.steps as step, idx (step.nodeId)}
          <div class="timeline-card {step.status}" data-node-id={step.nodeId}>
            <div class="step-card-header">
              <div class="step-meta-left">
                <span class="step-order-badge">#{idx + 1}</span>
                <span class="step-label">{step.label}</span>
                <code class="step-node-id">({step.nodeId})</code>
                <span class="badge badge-draft">{step.kind}</span>
              </div>

              <div class="step-meta-right">
                <span class="badge badge-{step.status}">
                  {getStatusIcon(step.status)} {getStatusLabel(step.status)}
                </span>
              </div>
            </div>

            <!-- Attempts for this step -->
            {#if step.attempts && step.attempts.length > 0}
              <div class="step-attempts-block">
                <div class="attempts-header">
                  <span>Attempts History ({step.attempts.length})</span>
                </div>

                <div class="attempts-list">
                  {#each step.attempts as attempt (attempt.kind + '-' + attempt.attempt)}
                    <div class="attempt-row attempt-kind-{attempt.kind} attempt-status-{attempt.status}">
                      <div class="attempt-col-info">
                        <span class="attempt-pill attempt-{attempt.kind}">
                          {attempt.kind === "execute" ? "Execute" : "Compensate (Undo)"}
                        </span>
                        <span class="attempt-number">Attempt #{attempt.attempt}</span>
                        <span class="badge badge-{attempt.status}">
                          {getStatusIcon(attempt.status)} {getStatusLabel(attempt.status)}
                        </span>
                      </div>

                      <div class="attempt-col-meta">
                        {#if attempt.error}
                          <span class="attempt-error" title={attempt.error.message ?? "Attempt failed"}>
                            ✕ {attempt.error.message ?? "Attempt failed"}
                          </span>
                        {/if}
                        <span class="attempt-duration">
                          {calculateDuration(attempt.startedAt, attempt.finishedAt)}
                        </span>
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            {:else}
              <div class="step-no-attempts">
                <span style="font-size: 11px; color: var(--text-muted);">
                  Step has not started executing yet ({getStatusLabel(step.status)}).
                </span>
              </div>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .execution-timeline-container {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .timeline-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border-color);
  }

  .timeline-title-group {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }

  .timeline-heading {
    font-size: 15px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .timeline-subheading {
    font-size: 11px;
    color: var(--text-muted);
  }

  .view-mode-toggle {
    display: inline-flex;
    background: var(--bg-subtle);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 2px;
  }

  .toggle-btn {
    border: none;
    background: transparent;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
    border-radius: 4px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .toggle-btn.active {
    background: #ffffff;
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }

  .timeline-empty-state {
    padding: 40px 20px;
    text-align: center;
    background: var(--bg-surface);
    border: 1px dashed var(--border-color);
    border-radius: 8px;
  }

  .empty-icon {
    font-size: 28px;
    margin-bottom: 6px;
  }

  .empty-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    margin-bottom: 4px;
  }

  .empty-desc {
    font-size: 11px;
    color: var(--text-muted);
    margin: 0;
  }

  /* Chronological Stream */
  .chronological-stream {
    list-style: none;
    margin: 0;
    padding: 0 0 0 16px;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .chronological-stream::before {
    content: "";
    position: absolute;
    top: 6px;
    bottom: 6px;
    left: 23px;
    width: 2px;
    background: #e6e2da;
  }

  .stream-item {
    display: flex;
    gap: 14px;
    position: relative;
  }

  .stream-bullet {
    width: 16px;
    height: 16px;
    min-width: 16px;
    border-radius: 50%;
    background: #ffffff;
    border: 2px solid var(--border-color);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 9px;
    margin-top: 2px;
    z-index: 1;
  }

  .item-status-succeeded .stream-bullet {
    border-color: #10b981;
    color: #10b981;
  }

  .item-status-failed .stream-bullet {
    border-color: #ef4444;
    color: #ef4444;
  }

  .item-status-running .stream-bullet {
    border-color: #3b82f6;
    color: #3b82f6;
    background: #eff6ff;
  }

  .item-status-compensated .stream-bullet,
  .item-status-compensating .stream-bullet {
    border-color: #f59e0b;
    color: #f59e0b;
  }

  .stream-content {
    flex: 1;
    background: var(--bg-surface);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 12px 14px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
  }

  .stream-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 4px;
  }

  .stream-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .stream-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
  }

  .stream-subtitle {
    font-size: 11px;
    color: var(--text-secondary);
    margin-bottom: 8px;
  }

  .stream-meta-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--text-muted);
    flex-wrap: wrap;
  }

  .stream-meta-row code {
    background: var(--bg-subtle);
    padding: 1px 4px;
    border-radius: 3px;
    color: var(--text-secondary);
  }

  .stream-error-box {
    margin-top: 10px;
    padding: 8px 12px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    border-radius: 6px;
    font-size: 11px;
    color: #991b1b;
  }

  /* Steps Grouped View */
  .steps-grouped-view {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .step-card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .step-meta-left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .step-order-badge {
    font-family: monospace;
    font-size: 11px;
    color: var(--text-muted);
    font-weight: 600;
  }

  .step-label {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
  }

  .step-node-id {
    font-size: 11px;
    color: var(--text-muted);
  }

  .step-attempts-block {
    margin-top: 6px;
    border-top: 1px solid var(--border-color);
    padding-top: 8px;
  }

  .attempts-header {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    font-weight: 700;
    color: var(--text-muted);
    margin-bottom: 6px;
  }

  .attempts-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .attempt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 10px;
    background: var(--bg-subtle);
    border-radius: 6px;
    font-size: 11px;
    flex-wrap: wrap;
  }

  .attempt-col-info {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .attempt-col-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-secondary);
  }

  .attempt-error {
    color: var(--accent-red);
    font-weight: 500;
  }
</style>
