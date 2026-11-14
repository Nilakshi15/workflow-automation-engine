<script lang="ts">
  import { goto } from "$app/navigation";
  import {
    createWorkflow,
    listWorkflows,
    startWorkflowRun,
    type WorkflowSummary,
  } from "$lib/api";
  import { sampleNodes, sampleEdges } from "$lib/sample";
  import Toast from "$lib/components/Toast.svelte";
  import { onMount } from "svelte";

  let workflows = $state<WorkflowSummary[]>([]);
  let loading = $state(true);
  let statusFilter = $state<"all" | "published" | "draft">("all");
  let searchQuery = $state("");
  let errorMessage = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");

  // Create workflow modal
  let showCreateModal = $state(false);
  let newWorkflowName = $state("");
  let selectedTemplate = $state<"empty" | "order_saga" | "condition_branch">("empty");
  let creating = $state(false);

  async function loadWorkflows() {
    loading = true;
    errorMessage = null;
    try {
      workflows = await listWorkflows();
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Failed to load workflows.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loadWorkflows();
  });

  const filteredWorkflows = $derived(
    workflows.filter((wf) => {
      if (statusFilter !== "all" && wf.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        return wf.name.toLowerCase().includes(query) || wf.id.toLowerCase().includes(query);
      }
      return true;
    }),
  );

  async function handleCreate() {
    if (!newWorkflowName.trim()) return;
    creating = true;
    try {
      let initialNodes: any[] = [];
      let initialEdges: any[] = [];

      if (selectedTemplate === "order_saga") {
        initialNodes = sampleNodes.map((n) => ({
          id: n.id,
          type: n.data.kind,
          label: n.data.label,
          position: n.position,
          config: n.data.config ?? {},
        }));
        initialEdges = sampleEdges.map((e) => ({
          id: e.id,
          from: e.source,
          to: e.target,
        }));
      } else if (selectedTemplate === "condition_branch") {
        initialNodes = [
          { id: "trigger", type: "trigger", label: "Webhook Event", position: { x: 80, y: 150 }, config: {} },
          { id: "check_fraud", type: "condition", label: "Check Risk Score", position: { x: 340, y: 150 }, config: { result: true } },
          { id: "approve", type: "custom_task", label: "Approve Order", position: { x: 600, y: 80 }, config: { taskName: "approve_order" } },
          { id: "review", type: "custom_task", label: "Manual Review", position: { x: 600, y: 220 }, config: { taskName: "manual_review" } },
        ];
        initialEdges = [
          { id: "e-trig-cond", from: "trigger", to: "check_fraud" },
          { id: "e-cond-appr", from: "check_fraud", to: "approve", branch: "true" },
          { id: "e-cond-rev", from: "check_fraud", to: "review", branch: "false" },
        ];
      }

      const created = await createWorkflow({
        name: newWorkflowName.trim(),
        nodes: initialNodes,
        edges: initialEdges,
      });

      showCreateModal = false;
      newWorkflowName = "";
      goto(`/workflows/${created.id}`);
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to create workflow.";
      toastType = "error";
    } finally {
      creating = false;
    }
  }

  async function handleQuickRun(workflowId: string, event: MouseEvent) {
    event.stopPropagation();
    try {
      const run = await startWorkflowRun(workflowId);
      goto(`/runs/${run.id}`);
    } catch (err) {
      toastMessage = err instanceof Error ? err.message : "Failed to trigger run.";
      toastType = "error";
    }
  }

  function formatDate(isoStr: string | null): string {
    if (!isoStr) return "-";
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  }
</script>

<div style="padding: 28px; max-width: 1300px; margin: 0 auto; width: 100%;">
  <div style="display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 24px;">
    <div>
      <h1 style="font-size: 22px; font-weight: 700; color: var(--text-primary); margin: 0 0 6px;">
        Workflows
      </h1>
      <p style="font-size: 13px; color: var(--text-secondary); margin: 0;">
        Design, version, and manage multi-step DAG workflow definitions.
      </p>
    </div>

    <div style="display: flex; gap: 10px;">
      <button class="btn btn-secondary btn-sm" onclick={loadWorkflows} disabled={loading}>
        <span>🔄</span>
        <span>Refresh</span>
      </button>
      <button class="btn btn-primary btn-sm" onclick={() => (showCreateModal = true)}>
        <span>+</span>
        <span>New Workflow</span>
      </button>
    </div>
  </div>

  {#if errorMessage}
    <div style="padding: 12px 16px; background: #fff0eb; border: 1px solid #ffd4c7; border-radius: 8px; margin-bottom: 20px; color: #b03814; font-size: 12px;">
      ⚠️ {errorMessage}
    </div>
  {/if}

  <!-- Filters and Search Toolbar -->
  <div style="display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px;">
    <div style="display: flex; gap: 6px;">
      <button
        class="btn btn-sm {statusFilter === 'all' ? 'btn-primary' : 'btn-secondary'}"
        onclick={() => (statusFilter = "all")}
      >
        All ({workflows.length})
      </button>
      <button
        class="btn btn-sm {statusFilter === 'published' ? 'btn-primary' : 'btn-secondary'}"
        onclick={() => (statusFilter = "published")}
      >
        Published ({workflows.filter((w) => w.status === "published").length})
      </button>
      <button
        class="btn btn-sm {statusFilter === 'draft' ? 'btn-primary' : 'btn-secondary'}"
        onclick={() => (statusFilter = "draft")}
      >
        Drafts ({workflows.filter((w) => w.status === "draft").length})
      </button>
    </div>

    <div style="width: 280px;">
      <input
        class="form-input"
        style="width: 100%; height: 32px; font-size: 12px;"
        placeholder="Filter by name or ID..."
        bind:value={searchQuery}
      />
    </div>
  </div>

  <!-- Workflows Table -->
  <div class="data-table-wrap">
    {#if loading && workflows.length === 0}
      <div style="padding: 40px; text-align: center; color: var(--text-muted); font-size: 13px;">
        Loading workflows...
      </div>
    {:else if filteredWorkflows.length === 0}
      <div class="empty-state">
        <div class="empty-icon">📂</div>
        <h3 class="empty-title">
          {searchQuery ? "No matching workflows" : "No workflows created yet"}
        </h3>
        <p class="empty-desc">
          {searchQuery
            ? "Try adjusting your search query or filter"
            : "Get started by creating your first workflow definition"}
        </p>
        {#if !searchQuery}
          <button class="btn btn-primary btn-sm" onclick={() => (showCreateModal = true)}>
            + Create Workflow
          </button>
        {/if}
      </div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Workflow</th>
            <th>Status</th>
            <th>Latest Version</th>
            <th>Last Updated</th>
            <th style="text-align: right;">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each filteredWorkflows as wf}
            <tr style="cursor: pointer;" onclick={() => goto(`/workflows/${wf.id}`)}>
              <td>
                <strong style="font-size: 13px;">{wf.name}</strong>
                <div style="font-size: 11px; color: var(--text-muted); font-family: monospace;">
                  {wf.id}
                </div>
              </td>
              <td>
                {#if wf.status === "published"}
                  <span class="badge badge-published">Published</span>
                {:else}
                  <span class="badge badge-draft">Draft</span>
                {/if}
              </td>
              <td>
                {#if wf.latestVersion}
                  <span style="font-weight: 600; font-family: monospace;">v{wf.latestVersion}</span>
                {:else}
                  <span style="color: var(--text-muted);">-</span>
                {/if}
              </td>
              <td style="font-size: 11px; color: var(--text-secondary);">
                {formatDate(wf.updatedAt)}
              </td>
              <td style="text-align: right;">
                <div style="display: inline-flex; gap: 8px;">
                  <a
                    href="/workflows/{wf.id}"
                    class="btn btn-secondary btn-sm"
                    onclick={(e) => e.stopPropagation()}
                  >
                    Open Studio
                  </a>
                  {#if wf.latestVersion}
                    <button
                      class="btn btn-primary btn-sm"
                      onclick={(e) => handleQuickRun(wf.id, e)}
                      title="Execute published version"
                    >
                      ▶ Run
                    </button>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<!-- Create Workflow Modal -->
{#if showCreateModal}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) showCreateModal = false;
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") showCreateModal = false;
    }}
  >
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 style="margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary);">
          Create New Workflow
        </h3>
        <button class="btn-icon" onclick={() => (showCreateModal = false)}>✕</button>
      </div>

      <div class="modal-body">
        <div class="form-group">
          <label class="form-label" for="wf-modal-name">Workflow Name</label>
          <input
            id="wf-modal-name"
            class="form-input"
            bind:value={newWorkflowName}
            placeholder="e.g. Payment Gateway Orchestration"
          />
        </div>

        <div class="form-group" style="margin-top: 14px;">
          <span class="form-label">Choose Template</span>
          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 6px;">
            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'empty' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'empty' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="empty" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Blank Canvas</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Start with an empty workflow</span>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'order_saga' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'order_saga' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="order_saga" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Order Fulfillment Saga (Demo)</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Trigger → Reserve → Charge → Ship with rollback</span>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; background: {selectedTemplate === 'condition_branch' ? 'var(--accent-subtle)' : 'var(--bg-surface)'}; border-color: {selectedTemplate === 'condition_branch' ? 'var(--accent-primary)' : 'var(--border-color)'};">
              <input type="radio" bind:group={selectedTemplate} value="condition_branch" />
              <div>
                <strong style="font-size: 12px; color: var(--text-primary); display: block;">Branching & Risk Assessment</strong>
                <span style="font-size: 10px; color: var(--text-muted);">Condition-based routing with True and False branches</span>
              </div>
            </label>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary btn-sm" onclick={() => (showCreateModal = false)}>Cancel</button>
        <button
          class="btn btn-primary btn-sm"
          onclick={handleCreate}
          disabled={!newWorkflowName.trim() || creating}
        >
          {creating ? "Creating..." : "Create & Open Studio"}
        </button>
      </div>
    </div>
  </div>
{/if}

{#if toastMessage}
  <Toast
    message={toastMessage}
    type={toastType}
    ondismiss={() => (toastMessage = null)}
  />
{/if}
