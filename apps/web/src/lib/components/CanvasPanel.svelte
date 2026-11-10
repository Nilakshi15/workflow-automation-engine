<script lang="ts">
  import { Background, Controls, MiniMap, SvelteFlow } from "@xyflow/svelte";
  import type { WorkflowEditor } from "$lib/editor.svelte";

  type Props = { editor: WorkflowEditor };
  let { editor }: Props = $props();
</script>

<div class="canvas-wrap">
  <div class="canvas-toolbar">
    <div class="canvas-tabs">
      <button class="tab active">Workflow</button>
      <button class="tab">Run history</button>
    </div>
    <div class="canvas-tools">
      <span class="canvas-hint">Drag to move · Connect the handles</span>
      <button class="icon-button" aria-label="Canvas settings">⚙</button>
      <button class="icon-button" aria-label="More canvas actions">···</button>
    </div>
  </div>

  <div class="canvas-area">
    <SvelteFlow
      bind:nodes={editor.nodes}
      bind:edges={editor.edges}
      fitView
      minZoom={0.25}
      maxZoom={1.5}
      proOptions={{ hideAttribution: true }}
      onconnect={() => editor.clearValidation()}
      ondelete={() => editor.clearValidation()}
    >
      <Background bgColor="#fbfcfe" patternColor="#d9dfeb" gap={22} size={1} />
      <MiniMap pannable zoomable />
      <Controls />
    </SvelteFlow>
  </div>

  <div class="canvas-footer">
    <span>
      <i class="status-dot"></i> {editor.nodes.length} steps <span class="footer-divider">·</span>
      {editor.edges.length} connections
    </span>
    <span>Version 1 <span class="footer-divider">·</span> Edited just now</span>
  </div>
</div>
