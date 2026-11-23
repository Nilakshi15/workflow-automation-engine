<script lang="ts">
  import { Handle, Position, type NodeProps } from "@xyflow/svelte";
  import type { StepNodeData } from "$lib/sample";
  import { STEP_CATALOG } from "$lib/steps";

  let { id, data, selected }: NodeProps = $props();

  const nodeData = $derived((data ?? {}) as StepNodeData);
  const stepMeta = $derived(STEP_CATALOG.find((s) => s.kind === nodeData.kind));
  const isTrigger = $derived(nodeData.kind === "trigger");
</script>

<div
  class="flow-node-card {selected ? 'selected' : ''} {nodeData.hasError ? 'has-error' : ''}"
  data-node-id={id}
  data-node-kind={nodeData.kind}
  role="button"
  tabindex="0"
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

  {#if nodeData.hasError && nodeData.errorMessage}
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
