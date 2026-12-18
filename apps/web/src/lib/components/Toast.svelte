<script lang="ts">
  import type { ValidationResult } from "$lib/api";

  type Props = {
    validation?: ValidationResult | null;
    message?: string | null;
    type?: "success" | "error" | "info";
    ondismiss: () => void;
  };
  let { validation, message, type = "info", ondismiss }: Props = $props();

  const isSuccess = $derived(validation ? validation.valid : type === "success");
  const isError = $derived(validation ? !validation.valid : type === "error");
</script>

<div class="toast-container" role="status" aria-live="polite">
  <div class="toast {isSuccess ? 'success' : isError ? 'error' : 'info'}">
    <div style="font-size: 16px;" aria-hidden="true">
      {#if isSuccess}
        ✅
      {:else if isError}
        ⚠️
      {:else}
        ℹ️
      {/if}
    </div>

    <div style="flex: 1; min-width: 0;">
      <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); margin-bottom: 2px;">
        {#if validation}
          {validation.valid ? "Workflow is Valid" : "Workflow Validation Failed"}
        {:else if isSuccess}
          Action Succeeded
        {:else if isError}
          Action Failed
        {:else}
          Notification
        {/if}
      </div>

      <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.4;">
        {#if validation}
          {#if validation.valid}
            Graph acyclic and intact. {validation.nodeCount} steps ready for execution.
          {:else}
            <ul style="margin: 4px 0 0; padding-left: 16px;">
              {#each validation.issues as issue}
                <li>
                  <strong>{issue.code}:</strong> {issue.message}
                  {#if issue.nodeId} (Node: <code>{issue.nodeId}</code>){/if}
                  {#if issue.edgeId} (Edge: <code>{issue.edgeId}</code>){/if}
                </li>
              {/each}
            </ul>
          {/if}
        {:else if message}
          {message}
        {/if}
      </div>
    </div>

    <button
      class="btn-icon"
      style="width: 22px; height: 22px; font-size: 12px;"
      onclick={ondismiss}
      aria-label="Dismiss toast"
    >
      ✕
    </button>
  </div>
</div>
