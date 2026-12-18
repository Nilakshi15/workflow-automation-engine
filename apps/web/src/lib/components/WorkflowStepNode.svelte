<script lang="ts">
  import { Handle, Position, type NodeProps } from "@xyflow/svelte";
  import { getContext } from "svelte";
  import type { StepNodeData } from "$lib/sample";
  import { STEP_CATALOG } from "$lib/steps";
  import type { WorkflowEditor } from "$lib/editor.svelte";
  import { getStatusIcon, getStatusLabel } from "$lib/timeline";

  let { id, data, selected }: NodeProps = $props();

  const nodeData = $derived((data ?? {}) as StepNodeData);
  const stepMeta = $derived(STEP_CATALOG.find((s) => s.kind === nodeData.kind));
  const isTrigger = $derived(nodeData.kind === "trigger");

  const getEditor = getContext<(() => WorkflowEditor) | undefined>("getEditor");
  const editor = $derived(getEditor ? getEditor() : undefined);
  const stepExecution = $derived(editor?.getStepExecution(id));
  const stepStatus = $derived(stepExecution?.status);
  const attempts = $derived(stepExecution?.attempts ?? []);
  const isRetry = $derived(attempts.some((a) => a.kind === "execute" && a.attempt > 1));
  const isCompensated = $derived(stepStatus === "compensated" || attempts.some((a) => a.kind === "compensate"));
  const retryCount = $derived(attempts.filter((a) => a.kind === "execute").length);
  const latestError = $derived(attempts.slice().reverse().find((a) => a.error)?.error);
  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      editor?.selectNode(id);
    }
  }
</script>

<div
  class="flow-node-card {selected ? 'selected' : ''} {nodeData.hasError ? 'has-error' : ''} {stepStatus ? `status-${stepStatus}` : ''}"
  data-node-id={id}
  data-node-kind={nodeData.kind}
  data-execution-status={stepStatus}
  role="button"
  tabindex="0"
  onkeydown={handleKeyDown}
  aria-label={`${nodeData.label || id}${stepStatus ? `, status: ${getStatusLabel(stepStatus)}` : ""}`}
>
  {#if !isTrigger}
    <Handle
      type="target"
      position={Position.Left}
      style="width: 8px; height: 8px; background: #64748b; border: 2px solid #ffffff;"
    />
  {/if}

  <div class="node-header">
    <div
      class="step-icon icon-{stepMeta?.iconClass ?? 'custom-icon'}"
      style="width: 24px; height: 24px; min-width: 24px; font-size: 11px; border-radius: 6px;"
    >
      {stepMeta?.glyph ?? "⌘"}
    </div>
    <div style="flex: 1; min-width: 0;">
      <div class="node-title" title={nodeData.label || id}>
        {nodeData.label || id}
      </div>
      <div class="node-kind-tag">
        {nodeData.kind || "step"}
      </div>
    </div>
  </div>

  {#if stepStatus}
    <div class="node-execution-bar" style="margin-top: 6px; display: flex; align-items: center; justify-content: space-between; gap: 4px; flex-wrap: wrap;">
      <span class="badge badge-{stepStatus}" style="font-size: 9px; padding: 1px 5px; display: inline-flex; align-items: center; gap: 3px;">
        <span>{getStatusIcon(stepStatus)}</span>
        <span>{getStatusLabel(stepStatus)}</span>
      </span>

      {#if isRetry && retryCount > 1}
        <span class="attempt-pill attempt-execute" style="font-size: 9px; padding: 1px 4px;" title="Retried execution step">
          Retry #{retryCount}
        </span>
      {/if}

      {#if isCompensated}
        <span class="attempt-pill attempt-compensate" style="font-size: 9px; padding: 1px 4px;" title="Compensated rollback step">
          ↩ Undo
        </span>
      {/if}
    </div>
  {/if}

  {#if latestError}
    <div class="node-error-badge" title={latestError.message ?? "Step execution failed"}>
      ✕ {latestError.message ?? "Step failed"}
    </div>
  {:else if nodeData.hasError && nodeData.errorMessage}
    <div class="node-error-badge" title={nodeData.errorMessage}>
      ⚠️ {nodeData.errorMessage}
    </div>
  {/if}

  <Handle
    type="source"
    position={Position.Right}
    style="width: 8px; height: 8px; background: var(--accent-primary, #d94e1f); border: 2px solid #ffffff;"
  />
</div>
