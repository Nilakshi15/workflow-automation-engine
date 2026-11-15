<script lang="ts">
  import type { WorkflowEditor } from "$lib/editor.svelte";

  type Props = { editor: WorkflowEditor };
  let { editor }: Props = $props();

  const selectedNode = $derived(editor.selectedNode);
  const selectedEdge = $derived(editor.selectedEdge);

  const sourceNode = $derived(
    selectedEdge ? editor.nodes.find((n) => n.id === selectedEdge.source) : null,
  );
  const targetNode = $derived(
    selectedEdge ? editor.nodes.find((n) => n.id === selectedEdge.target) : null,
  );
  const isSourceCondition = $derived(sourceNode?.data.kind === "condition");

  let labelInput = $state("");
  let idInput = $state("");

  $effect(() => {
    if (selectedNode) {
      labelInput = selectedNode.data.label;
      idInput = selectedNode.id;
    }
  });

  function handleLabelBlur() {
    if (selectedNode && labelInput.trim() && labelInput !== selectedNode.data.label) {
      editor.updateNodeLabel(selectedNode.id, labelInput.trim());
    }
  }

  function handleIdBlur() {
    if (selectedNode && idInput.trim() && idInput !== selectedNode.id) {
      editor.updateNodeId(selectedNode.id, idInput.trim());
    }
  }

  function handleConfigChange(key: string, value: unknown) {
    if (selectedNode) {
      editor.updateNodeConfig(selectedNode.id, key, value);
    }
  }

  function handleBranchChange(event: Event) {
    const val = (event.target as HTMLSelectElement).value;
    if (selectedEdge) {
      editor.updateEdgeBranch(
        selectedEdge.id,
        val === "true" || val === "false" ? val : undefined,
      );
    }
  }
</script>

{#if selectedNode || selectedEdge}
  <aside class="inspector-panel">
    {#if selectedNode}
      <div class="inspector-header">
        <h3 class="inspector-title">Step Inspector</h3>
        <button
          class="btn-icon"
          onclick={() => editor.selectNode(null)}
          aria-label="Close inspector"
        >
          ✕
        </button>
      </div>

      <div class="form-group">
        <label class="form-label" for="node-label">Step Label</label>
        <input
          id="node-label"
          class="form-input"
          bind:value={labelInput}
          onblur={handleLabelBlur}
          placeholder="Step display name"
        />
      </div>

      <div class="form-group">
        <label class="form-label" for="node-id">Step ID (Graph Identifier)</label>
        <input
          id="node-id"
          class="form-input"
          bind:value={idInput}
          onblur={handleIdBlur}
          placeholder="step_id"
        />
        <span class="form-hint">Used in execution order and edge routing</span>
      </div>

      <div class="form-group">
        <span class="form-label">Step Kind</span>
        <div style="margin-top: 4px;">
          <span class="badge badge-draft">{selectedNode.data.kind}</span>
        </div>
      </div>

      <!-- Kind-specific configuration -->
      {#if selectedNode.data.kind === "http_request"}
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="http-method">HTTP Method</label>
          <select
            id="http-method"
            class="form-select"
            value={config.method ?? "GET"}
            onchange={(e) => handleConfigChange("method", (e.target as HTMLSelectElement).value)}
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
            <option value="PATCH">PATCH</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="http-url">Target URL</label>
          <input
            id="http-url"
            class="form-input"
            value={config.url ?? ""}
            oninput={(e) => handleConfigChange("url", (e.target as HTMLInputElement).value)}
            placeholder="https://api.example.com/v1/..."
          />
        </div>

        <div class="form-group">
          <label class="form-label" for="http-mock-status">Simulated Status Code</label>
          <input
            id="http-mock-status"
            type="number"
            class="form-input"
            value={config.mockStatus ?? 200}
            oninput={(e) => handleConfigChange("mockStatus", Number((e.target as HTMLInputElement).value))}
          />
        </div>

        <div class="form-group">
          <label class="checkbox-row">
            <input
              type="checkbox"
              checked={config.shouldFail === true}
              onchange={(e) => handleConfigChange("shouldFail", (e.target as HTMLInputElement).checked)}
            />
            <span>Simulate Request Failure</span>
          </label>
        </div>

        {#if config.shouldFail}
          <div class="form-group">
            <label class="form-label" for="http-fail-msg">Error Message</label>
            <input
              id="http-fail-msg"
              class="form-input"
              value={config.failureMessage ?? ""}
              oninput={(e) => handleConfigChange("failureMessage", (e.target as HTMLInputElement).value)}
              placeholder="Simulated HTTP error"
            />
          </div>
        {/if}

        <div class="form-group">
          <label class="checkbox-row">
            <input
              type="checkbox"
              checked={config.compensateShouldFail === true}
              onchange={(e) => handleConfigChange("compensateShouldFail", (e.target as HTMLInputElement).checked)}
            />
            <span>Simulate Compensation Failure</span>
          </label>
        </div>

      {:else if selectedNode.data.kind === "condition"}
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="cond-expr">Condition Rule / Expression</label>
          <input
            id="cond-expr"
            class="form-input"
            value={config.expression ?? ""}
            oninput={(e) => handleConfigChange("expression", (e.target as HTMLInputElement).value)}
            placeholder="context.order.total > 100"
          />
        </div>

        <div class="form-group">
          <label class="form-label" for="cond-result">Branch Evaluation Result</label>
          <select
            id="cond-result"
            class="form-select"
            value={config.result === false ? "false" : "true"}
            onchange={(e) => handleConfigChange("result", (e.target as HTMLSelectElement).value === "true")}
          >
            <option value="true">True (Follow 'true' branch)</option>
            <option value="false">False (Follow 'false' branch)</option>
          </select>
        </div>

      {:else if selectedNode.data.kind === "wait"}
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="wait-ms">Duration (milliseconds)</label>
          <input
            id="wait-ms"
            type="number"
            min="0"
            max="30000"
            step="500"
            class="form-input"
            value={config.durationMs ?? 1000}
            oninput={(e) => handleConfigChange("durationMs", Number((e.target as HTMLInputElement).value))}
          />
          <span class="form-hint">Worker enforces a 30,000ms safety cap</span>
        </div>

      {:else if selectedNode.data.kind === "custom_task"}
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="task-name">Task Name</label>
          <input
            id="task-name"
            class="form-input"
            value={config.taskName ?? ""}
            oninput={(e) => handleConfigChange("taskName", (e.target as HTMLInputElement).value)}
            placeholder="reserve_inventory / charge_payment"
          />
        </div>

        <div class="form-group" style="padding: 10px; background: var(--bg-subtle); border-radius: 6px;">
          <span style="font-size: 11px; font-weight: 700; color: var(--accent-primary);">Saga Demo Controls</span>
          <p style="font-size: 10px; color: var(--text-muted); margin: 4px 0 8px;">
            Toggle to test automatic retry and backward compensation.
          </p>
          <label class="checkbox-row" style="margin-bottom: 6px;">
            <input
              type="checkbox"
              checked={config.shouldFail === true}
              onchange={(e) => handleConfigChange("shouldFail", (e.target as HTMLInputElement).checked)}
            />
            <span>Simulate Task Failure</span>
          </label>

          {#if config.shouldFail}
            <div class="form-group" style="margin-top: 6px;">
              <label class="form-label" for="task-fail-msg">Failure Error Message</label>
              <input
                id="task-fail-msg"
                class="form-input"
                value={config.failureMessage ?? ""}
                oninput={(e) => handleConfigChange("failureMessage", (e.target as HTMLInputElement).value)}
                placeholder="Payment gateway timed out"
              />
            </div>
          {/if}

          <label class="checkbox-row">
            <input
              type="checkbox"
              checked={config.compensateShouldFail === true}
              onchange={(e) => handleConfigChange("compensateShouldFail", (e.target as HTMLInputElement).checked)}
            />
            <span>Simulate Compensation Failure</span>
          </label>
        </div>

      {:else if selectedNode.data.kind === "trigger"}
        <div style="padding: 10px; background: var(--bg-subtle); border-radius: 6px; font-size: 11px; color: var(--text-secondary);">
          Entry point for the workflow. Run automatically begins here.
        </div>
      {/if}

      <div style="margin-top: auto; padding-top: 16px; border-top: 1px solid var(--border-color);">
        <button
          class="btn btn-danger btn-sm"
          style="width: 100%;"
          onclick={() => editor.deleteNode(selectedNode.id)}
        >
          🗑 Delete Step
        </button>
      </div>

    {:else if selectedEdge}
      <div class="inspector-header">
        <h3 class="inspector-title">Connection</h3>
        <button
          class="btn-icon"
          onclick={() => editor.selectEdge(null)}
          aria-label="Close inspector"
        >
          ✕
        </button>
      </div>

      <div class="form-group">
        <span class="form-label">Connection Routing</span>
        <div style="font-size: 12px; margin-top: 4px; padding: 8px; background: var(--bg-subtle); border-radius: 6px;">
          <div><strong>From:</strong> {sourceNode?.data.label ?? selectedEdge.source}</div>
          <div style="margin-top: 4px;"><strong>To:</strong> {targetNode?.data.label ?? selectedEdge.target}</div>
        </div>
      </div>

      {#if isSourceCondition}
        <div class="form-group">
          <label class="form-label" for="edge-branch">Condition Branch Rule</label>
          <select
            id="edge-branch"
            class="form-select"
            value={selectedEdge.data?.branch ?? ""}
            onchange={handleBranchChange}
          >
            <option value="">Default (No branch constraint)</option>
            <option value="true">True branch</option>
            <option value="false">False branch</option>
          </select>
          <span class="form-hint">Determines when this path is executed by the worker</span>
        </div>
      {/if}

      <div style="margin-top: auto; padding-top: 16px; border-top: 1px solid var(--border-color);">
        <button
          class="btn btn-danger btn-sm"
          style="width: 100%;"
          onclick={() => editor.deleteEdge(selectedEdge.id)}
        >
          🗑 Delete Connection
        </button>
      </div>
    {/if}
  </aside>
{/if}
