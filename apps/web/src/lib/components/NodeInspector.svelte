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

  // Local state for editing fields with instant validation
  let currentNodeId = $state<string | null>(null);
  let labelInput = $state("");
  let idInput = $state("");
  let fieldErrors = $state<Record<string, string>>({});

  // Synchronize local form inputs whenever the selected node changes
  $effect(() => {
    if (selectedNode) {
      if (currentNodeId !== selectedNode.id) {
        currentNodeId = selectedNode.id;
        labelInput = selectedNode.data.label ?? "";
        idInput = selectedNode.id;
        fieldErrors = {};
      }
    } else {
      currentNodeId = null;
      labelInput = "";
      idInput = "";
      fieldErrors = {};
    }
  });

  function validateLabel(val: string): boolean {
    const trimmed = val.trim();
    if (!trimmed) {
      fieldErrors = { ...fieldErrors, label: "Step label is required." };
      return false;
    }
    if (trimmed.length > 200) {
      fieldErrors = { ...fieldErrors, label: "Step label cannot exceed 200 characters." };
      return false;
    }
    const { label: _, ...rest } = fieldErrors;
    fieldErrors = rest;
    return true;
  }

  function handleLabelInput(e: Event) {
    const val = (e.target as HTMLInputElement).value;
    labelInput = val;
    if (validateLabel(val) && selectedNode) {
      editor.updateNodeLabel(selectedNode.id, val.trim());
    }
  }

  function handleLabelBlur() {
    if (selectedNode && validateLabel(labelInput)) {
      editor.updateNodeLabel(selectedNode.id, labelInput.trim());
    }
  }

  function validateId(val: string): boolean {
    const trimmed = val.trim();
    if (!trimmed) {
      fieldErrors = { ...fieldErrors, id: "Step ID is required." };
      return false;
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
      fieldErrors = { ...fieldErrors, id: "Step ID can only contain letters, numbers, dashes, and underscores." };
      return false;
    }
    if (selectedNode && editor.nodes.some((n) => n.id === trimmed && n.id !== selectedNode.id)) {
      fieldErrors = { ...fieldErrors, id: `Step ID '${trimmed}' is already in use by another step.` };
      return false;
    }
    const { id: _, ...rest } = fieldErrors;
    fieldErrors = rest;
    return true;
  }

  function handleIdInput(e: Event) {
    const val = (e.target as HTMLInputElement).value;
    idInput = val;
    validateId(val);
  }

  function handleIdBlur() {
    if (selectedNode && validateId(idInput)) {
      const cleanId = idInput.trim();
      if (cleanId !== selectedNode.id) {
        editor.updateNodeId(selectedNode.id, cleanId);
        currentNodeId = cleanId;
      }
    } else if (selectedNode) {
      // Reset invalid input back to current node ID on blur
      idInput = selectedNode.id;
      const { id: _, ...rest } = fieldErrors;
      fieldErrors = rest;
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

  function validateHttpUrl(url: string) {
    if (!url.trim()) {
      fieldErrors = { ...fieldErrors, httpUrl: "Target URL is required for HTTP request step." };
    } else {
      const { httpUrl: _, ...rest } = fieldErrors;
      fieldErrors = rest;
    }
  }

  function validateHttpStatus(code: number) {
    if (!Number.isInteger(code) || code < 100 || code > 599) {
      fieldErrors = { ...fieldErrors, httpStatus: "Status code must be an integer between 100 and 599." };
    } else {
      const { httpStatus: _, ...rest } = fieldErrors;
      fieldErrors = rest;
    }
  }

  function validateWaitDuration(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) {
      fieldErrors = { ...fieldErrors, waitDuration: "Duration must be a positive number." };
    } else if (ms > 30000) {
      fieldErrors = { ...fieldErrors, waitDuration: "Duration cannot exceed 30,000 ms (safety cap)." };
    } else {
      const { waitDuration: _, ...rest } = fieldErrors;
      fieldErrors = rest;
    }
  }

  function validateTaskName(name: string) {
    if (!name.trim()) {
      fieldErrors = { ...fieldErrors, taskName: "Task name is required for custom task step." };
    } else {
      const { taskName: _, ...rest } = fieldErrors;
      fieldErrors = rest;
    }
  }
</script>

{#if selectedNode || selectedEdge}
  <aside class="inspector-panel" role="region" aria-label="Step and connection configuration">
    {#if selectedNode}
      <div class="inspector-header">
        <div>
          <h3 class="inspector-title">Step Configuration</h3>
          <span style="font-size: 10px; color: var(--text-muted); font-family: monospace;">{selectedNode.id}</span>
        </div>
        <button
          type="button"
          class="btn-icon"
          onclick={() => editor.selectNode(null)}
          aria-label="Close inspector"
        >
          ✕
        </button>
      </div>

      <!-- Step Label Field -->
      <div class="form-group">
        <label class="form-label" for="node-label">Step Label</label>
        <input
          id="node-label"
          class="form-input {fieldErrors.label ? 'has-error' : ''}"
          value={labelInput}
          oninput={handleLabelInput}
          onblur={handleLabelBlur}
          placeholder="Display name for this step"
          aria-invalid={Boolean(fieldErrors.label)}
          aria-describedby={fieldErrors.label ? "node-label-error" : undefined}
        />
        {#if fieldErrors.label}
          <div id="node-label-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.label}</div>
        {/if}
      </div>

      <!-- Step ID Field -->
      <div class="form-group">
        <label class="form-label" for="node-id">Step ID (Graph Identifier)</label>
        <input
          id="node-id"
          class="form-input {fieldErrors.id ? 'has-error' : ''}"
          value={idInput}
          oninput={handleIdInput}
          onblur={handleIdBlur}
          placeholder="step_unique_id"
          aria-invalid={Boolean(fieldErrors.id)}
          aria-describedby={fieldErrors.id ? "node-id-error" : "node-id-hint"}
        />
        {#if fieldErrors.id}
          <div id="node-id-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.id}</div>
        {:else}
          <span id="node-id-hint" class="form-hint">Unique key used in topological execution order and edges</span>
        {/if}
      </div>

      <!-- Step Kind Badge -->
      <div class="form-group">
        <span class="form-label">Step Kind</span>
        <div style="margin-top: 4px; display: flex; align-items: center; gap: 8px;">
          <span class="badge badge-draft" style="font-size: 11px; text-transform: uppercase;">{selectedNode.data.kind}</span>
          <span style="font-size: 11px; color: var(--text-muted);">
            {#if selectedNode.data.kind === "trigger"}Entry point{:else}Worker action{/if}
          </span>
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
            class="form-input {fieldErrors.httpUrl ? 'has-error' : ''}"
            value={config.url ?? ""}
            oninput={(e) => {
              const val = (e.target as HTMLInputElement).value;
              validateHttpUrl(val);
              handleConfigChange("url", val);
            }}
            placeholder="https://api.example.com/v1/..."
            aria-invalid={Boolean(fieldErrors.httpUrl)}
            aria-describedby={fieldErrors.httpUrl ? "http-url-error" : undefined}
          />
          {#if fieldErrors.httpUrl}
            <div id="http-url-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.httpUrl}</div>
          {/if}
        </div>

        <div class="form-group">
          <label class="form-label" for="http-mock-status">Simulated Status Code</label>
          <input
            id="http-mock-status"
            type="number"
            min="100"
            max="599"
            class="form-input {fieldErrors.httpStatus ? 'has-error' : ''}"
            value={config.mockStatus ?? 200}
            oninput={(e) => {
              const code = Number((e.target as HTMLInputElement).value);
              validateHttpStatus(code);
              handleConfigChange("mockStatus", code);
            }}
            aria-invalid={Boolean(fieldErrors.httpStatus)}
            aria-describedby={fieldErrors.httpStatus ? "http-status-error" : "http-status-hint"}
          />
          {#if fieldErrors.httpStatus}
            <div id="http-status-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.httpStatus}</div>
          {:else}
            <span id="http-status-hint" class="form-hint">Status &gt;= 400 triggers step failure and retry</span>
          {/if}
        </div>

        <div class="form-group" style="padding: 10px; background: var(--bg-subtle); border-radius: 6px; border: 1px solid var(--border-color);">
          <span style="font-size: 11px; font-weight: 700; color: var(--accent-primary);">Simulation Controls</span>
          <label class="checkbox-row" style="margin-top: 8px;">
            <input
              type="checkbox"
              checked={config.shouldFail === true}
              onchange={(e) => handleConfigChange("shouldFail", (e.target as HTMLInputElement).checked)}
            />
            <span>Simulate Request Failure</span>
          </label>

          {#if config.shouldFail}
            <div class="form-group" style="margin-top: 8px;">
              <label class="form-label" for="http-fail-msg">Failure Error Message</label>
              <input
                id="http-fail-msg"
                class="form-input"
                value={config.failureMessage ?? ""}
                oninput={(e) => handleConfigChange("failureMessage", (e.target as HTMLInputElement).value)}
                placeholder="Simulated HTTP gateway timeout"
              />
            </div>
          {/if}

          <label class="checkbox-row" style="margin-top: 8px;">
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
          <span class="form-hint">Descriptive logic expression for branch routing</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="cond-result">Branch Evaluation Result</label>
          <select
            id="cond-result"
            class="form-select"
            value={config.result === false ? "false" : "true"}
            onchange={(e) => handleConfigChange("result", (e.target as HTMLSelectElement).value === "true")}
          >
            <option value="true">True (Follow 'true' branch in simulation)</option>
            <option value="false">False (Follow 'false' branch in simulation)</option>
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
            class="form-input {fieldErrors.waitDuration ? 'has-error' : ''}"
            value={config.durationMs ?? 1000}
            oninput={(e) => {
              const ms = Number((e.target as HTMLInputElement).value);
              validateWaitDuration(ms);
              handleConfigChange("durationMs", ms);
            }}
            aria-invalid={Boolean(fieldErrors.waitDuration)}
            aria-describedby={fieldErrors.waitDuration ? "wait-ms-error" : "wait-ms-hint"}
          />
          {#if fieldErrors.waitDuration}
            <div id="wait-ms-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.waitDuration}</div>
          {:else}
            <span id="wait-ms-hint" class="form-hint">Worker enforces a 30,000ms safety cap</span>
          {/if}
        </div>

      {:else if selectedNode.data.kind === "custom_task"}
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="task-name">Task Name</label>
          <input
            id="task-name"
            class="form-input {fieldErrors.taskName ? 'has-error' : ''}"
            value={config.taskName ?? ""}
            oninput={(e) => {
              const val = (e.target as HTMLInputElement).value;
              validateTaskName(val);
              handleConfigChange("taskName", val);
            }}
            placeholder="e.g. reserve_inventory, charge_payment"
            aria-invalid={Boolean(fieldErrors.taskName)}
            aria-describedby={fieldErrors.taskName ? "task-name-error" : undefined}
          />
          {#if fieldErrors.taskName}
            <div id="task-name-error" class="form-error-msg" role="alert"><span aria-hidden="true">⚠️</span> {fieldErrors.taskName}</div>
          {/if}
        </div>

        <div class="form-group">
          <label class="form-label" for="comp-action">Compensation Action Name</label>
          <input
            id="comp-action"
            class="form-input"
            value={config.compensationAction ?? ""}
            oninput={(e) => handleConfigChange("compensationAction", (e.target as HTMLInputElement).value)}
            placeholder="e.g. undo_custom_task, refund_payment"
          />
          <span class="form-hint">Named undo action persisted in MongoDB attempt log</span>
        </div>

        <div class="form-group" style="padding: 10px; background: var(--bg-subtle); border-radius: 6px; border: 1px solid var(--border-color);">
          <span style="font-size: 11px; font-weight: 700; color: var(--accent-primary);">Saga Demo Controls</span>
          <p style="font-size: 10px; color: var(--text-muted); margin: 4px 0 8px;">
            Simulate failures to demonstrate automatic retry and reverse-order compensation.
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
        {@const config = selectedNode.data.config ?? {}}
        <div class="form-group">
          <label class="form-label" for="trigger-event">Trigger Event Type</label>
          <select
            id="trigger-event"
            class="form-select"
            value={config.event ?? "manual"}
            onchange={(e) => handleConfigChange("event", (e.target as HTMLSelectElement).value)}
          >
            <option value="manual">Manual Execution</option>
            <option value="webhook">Incoming Webhook</option>
            <option value="schedule">Scheduled Cron</option>
          </select>
        </div>
        <div style="padding: 8px 10px; background: var(--bg-subtle); border-radius: 6px; font-size: 11px; color: var(--text-secondary);">
          Entry point for the workflow. Run execution begins here.
        </div>
      {/if}

      <!-- Delete Node Action -->
      <div style="margin-top: auto; padding-top: 16px; border-top: 1px solid var(--border-color);">
        <button
          type="button"
          class="btn btn-danger btn-sm"
          style="width: 100%;"
          onclick={() => editor.deleteNode(selectedNode.id)}
        >
          🗑 Delete Step
        </button>
      </div>

    {:else if selectedEdge}
      <div class="inspector-header">
        <div>
          <h3 class="inspector-title">Connection Routing</h3>
          <span style="font-size: 10px; color: var(--text-muted); font-family: monospace;">{selectedEdge.id}</span>
        </div>
        <button
          type="button"
          class="btn-icon"
          onclick={() => editor.selectEdge(null)}
          aria-label="Close inspector"
        >
          ✕
        </button>
      </div>

      <div class="form-group">
        <span class="form-label">Connection Path</span>
        <div style="font-size: 12px; margin-top: 4px; padding: 10px; background: var(--bg-subtle); border-radius: 6px; border: 1px solid var(--border-color);">
          <div>
            <span style="font-weight: 700; color: var(--text-muted);">From:</span>
            <span style="font-weight: 600; color: var(--text-primary); margin-left: 6px;">
              {sourceNode?.data.label ?? selectedEdge.source}
            </span>
          </div>
          <div style="margin-top: 6px;">
            <span style="font-weight: 700; color: var(--text-muted);">To:</span>
            <span style="font-weight: 600; color: var(--text-primary); margin-left: 6px;">
              {targetNode?.data.label ?? selectedEdge.target}
            </span>
          </div>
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
            <option value="">Default (Follow unconditionally)</option>
            <option value="true">True branch (Follow when condition is true)</option>
            <option value="false">False branch (Follow when condition is false)</option>
          </select>
          <span class="form-hint">Determines which downstream branch executes based on condition output</span>
        </div>
      {/if}

      <div style="margin-top: auto; padding-top: 16px; border-top: 1px solid var(--border-color);">
        <button
          type="button"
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
