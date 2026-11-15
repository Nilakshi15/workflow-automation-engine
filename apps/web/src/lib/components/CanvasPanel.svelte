<script lang="ts">
  import { Background, Controls, MiniMap, SvelteFlow, type Connection } from "@xyflow/svelte";
  import type { WorkflowEditor } from "$lib/editor.svelte";
  import NodeInspector from "./NodeInspector.svelte";

  type Props = { editor: WorkflowEditor };
  let { editor }: Props = $props();

  function handleConnect(connection: Connection) {
    editor.connectNodes(connection);
  }

  function handleNodeClick(event: { node: { id: string } }) {
    editor.selectNode(event.node.id);
  }

  function handleEdgeClick(event: { edge: { id: string } }) {
    editor.selectEdge(event.edge.id);
  }

  function handlePaneClick() {
    editor.selectNode(null);
    editor.selectEdge(null);
  }

  function handleDelete({ nodes, edges }: { nodes: { id: string }[]; edges: { id: string }[] }) {
    for (const node of nodes) {
      editor.deleteNode(node.id);
    }
    for (const edge of edges) {
      editor.deleteEdge(edge.id);
    }
  }

  const execOrder = $derived(editor.executionOrder);
</script>

<div class="canvas-panel" role="region" aria-label="Workflow canvas. Drag steps to arrange, click a step to configure it, press Backspace to delete the selected step.">
  <!-- Canvas Sub-header / Execution order indicator -->
  <div class="canvas-topbar">
    <div class="canvas-metrics">
      <span>
        <strong>{editor.nodes.length}</strong> {editor.nodes.length === 1 ? "step" : "steps"}
      </span>
      <span style="color: var(--border-color);">|</span>
      <span>
        <strong>{editor.edges.length}</strong> connections
      </span>

      {#if execOrder && execOrder.length > 0}
        <span style="color: var(--border-color);">|</span>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 10px; text-transform: uppercase; font-weight: 700; color: var(--text-muted);">
            Execution DAG:
          </span>
          <div style="display: flex; align-items: center; gap: 4px; overflow-x: auto; max-width: 450px;">
            {#each execOrder as stepId, idx}
              {@const node = editor.nodes.find((n) => n.id === stepId)}
              <span class="order-tag">
                {idx + 1}. {node?.data.label ?? stepId}
              </span>
              {#if idx < execOrder.length - 1}
                <span style="color: var(--text-muted); font-size: 10px;">→</span>
              {/if}
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <div style="font-size: 11px; color: var(--text-muted);">
      Drag steps · Click to inspect · Delete with backspace
    </div>
  </div>

  <!-- SvelteFlow Visual Canvas -->
  <div style="flex: 1; position: relative;">
    <SvelteFlow
      bind:nodes={editor.nodes}
      bind:edges={editor.edges}
      fitView
      minZoom={0.25}
      maxZoom={1.5}
      proOptions={{ hideAttribution: true }}
      onconnect={handleConnect}
      onnodeclick={handleNodeClick}
      onedgeclick={handleEdgeClick}
      onpaneclick={handlePaneClick}
      ondelete={handleDelete}
    >
      <Background bgColor="#faf8f5" patternColor="#ded8cd" gap={24} size={1.2} />
      <MiniMap pannable zoomable />
      <Controls />
    </SvelteFlow>
  </div>
</div>

<!-- Node & Edge Inspector Panel -->
<NodeInspector {editor} />
