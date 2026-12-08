<script lang="ts">
  import type { ClientValidationIssue, ClientValidationResult } from "$lib/validation";

  type Props = {
    result: ClientValidationResult;
    onselectnode?: (nodeId: string) => void;
    ondismiss?: () => void;
  };

  let { result, onselectnode, ondismiss }: Props = $props();

  let filter = $state<"all" | "errors" | "warnings">("all");

  const displayedIssues = $derived(
    result.issues.filter((issue) => {
      if (filter === "errors") return issue.severity === "error";
      if (filter === "warnings") return issue.severity === "warning";
      return true;
    }),
  );
</script>

<div
  class="validation-panel-container"
  role="region"
  aria-label="Workflow validation summary"
  style="margin-bottom: 12px; border-radius: 8px; border: 1px solid {result.valid ? 'var(--accent-sage, #10b981)' : 'var(--accent-red, #dc2626)'}; background: {result.valid ? 'var(--accent-sage-subtle, #ecfdf5)' : '#fffafa'}; padding: 12px 16px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);"
>
  <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px;">
    <div style="display: flex; align-items: center; gap: 10px;">
      <span style="font-size: 18px;">
        {result.valid ? (result.hasWarnings ? "⚠️" : "✅") : "❌"}
      </span>
      <div>
        <h4 style="margin: 0; font-size: 13px; font-weight: 700; color: var(--text-primary);">
          {#if result.valid}
            {result.hasWarnings ? "Validation Passed with Warnings" : "Workflow Graph Valid"}
          {:else}
            Validation Failed ({result.errors.length} {result.errors.length === 1 ? "error" : "errors"})
          {/if}
        </h4>
        <p style="margin: 2px 0 0; font-size: 11px; color: var(--text-secondary);">
          {#if result.valid}
            DAG is acyclic. {result.nodeCount} steps ready for execution.
          {:else}
            Resolve the following issues before publishing:
          {/if}
        </p>
      </div>
    </div>

    <div style="display: flex; align-items: center; gap: 8px;">
      {#if result.issues.length > 0}
        <div class="tabs" style="display: flex; gap: 4px; background: rgba(0,0,0,0.05); padding: 2px; border-radius: 6px;">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            style="font-size: 10px; padding: 2px 6px; height: 22px; {filter === 'all' ? 'background: #fff; font-weight: 700;' : ''}"
            onclick={() => (filter = "all")}
          >
            All ({result.issues.length})
          </button>
          {#if result.hasErrors}
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              style="font-size: 10px; padding: 2px 6px; height: 22px; color: var(--accent-red); {filter === 'errors' ? 'background: #fff; font-weight: 700;' : ''}"
              onclick={() => (filter = "errors")}
            >
              Errors ({result.errors.length})
            </button>
          {/if}
          {#if result.hasWarnings}
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              style="font-size: 10px; padding: 2px 6px; height: 22px; color: var(--accent-amber); {filter === 'warnings' ? 'background: #fff; font-weight: 700;' : ''}"
              onclick={() => (filter = "warnings")}
            >
              Warnings ({result.warnings.length})
            </button>
          {/if}
        </div>
      {/if}

      {#if ondismiss}
        <button
          type="button"
          class="btn-icon"
          style="width: 24px; height: 24px; font-size: 12px;"
          onclick={ondismiss}
          aria-label="Dismiss validation summary"
        >
          ✕
        </button>
      {/if}
    </div>
  </div>

  {#if displayedIssues.length > 0}
    <ul style="margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px;">
      {#each displayedIssues as issue}
        <li
          style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; font-size: 11px; padding: 6px 10px; background: rgba(255, 255, 255, 0.8); border-radius: 6px; border-left: 3px solid {issue.severity === 'error' ? 'var(--accent-red)' : 'var(--accent-amber)'};"
        >
          <div style="flex: 1; min-width: 0;">
            <span style="font-weight: 700; color: {issue.severity === 'error' ? 'var(--accent-red)' : 'var(--accent-amber)'}; text-transform: uppercase; font-size: 9px; margin-right: 6px;">
              {issue.severity}:
            </span>
            <span style="color: var(--text-primary);">{issue.message}</span>
            {#if issue.nodeId}
              <span style="font-family: monospace; font-size: 10px; background: var(--bg-subtle); padding: 1px 4px; border-radius: 3px; margin-left: 4px;">
                Node: {issue.nodeId}
              </span>
            {/if}
          </div>

          {#if issue.nodeId && onselectnode}
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="padding: 2px 8px; font-size: 10px; height: 22px; flex-shrink: 0;"
              onclick={() => onselectnode?.(issue.nodeId!)}
            >
              Inspect Step →
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
