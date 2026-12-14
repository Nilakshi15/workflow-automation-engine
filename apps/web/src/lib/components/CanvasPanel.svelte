<script lang="ts">
  import { Background, Controls, MiniMap, SvelteFlow, type Connection, type Edge } from "@xyflow/svelte";
  import type { WorkflowEditor } from "$lib/editor.svelte";
  import { setContext } from "svelte";
  import NodeInspector from "./NodeInspector.svelte";
  import WorkflowStepNode from "./WorkflowStepNode.svelte";
  import ValidationPanel from "./ValidationPanel.svelte";

  type Props = { editor: WorkflowEditor };
  let { editor }: Props = $props();

  setContext("getEditor", () => editor);

  const nodeTypes = {
    default: WorkflowStepNode,
    input: WorkflowStepNode,
    output: WorkflowStepNode,
    stepNode: WorkflowStepNode,
  };

  function handleConnect(connection: Connection) {
    editor.connectNodes(connection);
  }

  function handleReconnect(oldEdge: Edge, newConnection: Connection) {
    editor.reconnectEdge(oldEdge, newConnection);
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

  function handleNodeDragStop() {
    editor.markDirty();
  }

  const execOrder = $derived(editor.executionOrder);
</script>

<div class="canvas-panel" role="region" aria-label="Workflow interactive editor canvas">
  <!-- Canvas Sub-header / Execution order indicator -->
  <div class="canvas-topbar" style="height: auto; min-height: 42px; padding: 6px 16px; gap: 10px; flex-wrap: wrap;">
    <div class="canvas-metrics" style="flex-wrap: wrap;">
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

  <!-- Inline Client Validation Panel if validation issues exist -->
  {#if editor.clientValidation}
    <div style="padding: 10px 14px 0;">
      <ValidationPanel
        result={editor.clientValidation}
        onselectnode={(id) => editor.selectNode(id)}
        ondismiss={() => editor.clearValidation()}
      />
    </div>
  {/if}

  <!-- SvelteFlow Visual Canvas -->
  <div style="flex: 1; position: relative;">
    <SvelteFlow
      bind:nodes={editor.nodes}
      bind:edges={editor.edges}
      {nodeTypes}
      fitView
      minZoom={0.25}
      maxZoom={1.5}
      proOptions={{ hideAttribution: true }}
      onconnect={handleConnect}
      onreconnect={handleReconnect}
      onnodedragstop={handleNodeDragStop}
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
