<script lang="ts">
  import CanvasPanel from "$lib/components/CanvasPanel.svelte";
  import PageHeading from "$lib/components/PageHeading.svelte";
  import RunPanel from "$lib/components/RunPanel.svelte";
  import StepPalette from "$lib/components/StepPalette.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { WorkflowEditor } from "$lib/editor.svelte";

  const editor = new WorkflowEditor();
</script>

<PageHeading
  name={editor.name}
  busy={editor.busy}
  latestVersion={editor.latestVersion}
  onvalidate={() => editor.validate()}
  onsave={() => editor.saveDraft()}
  onpublish={() => editor.publish()}
  onrun={() => editor.startWorkflowRun()}
/>

<section class="editor-layout">
  <StepPalette onadd={(step) => editor.addStep(step)} />
  <CanvasPanel {editor} />
</section>
<section class="run-history" aria-labelledby="history-heading">
  <div class="history-header">
    <h2 id="history-heading">Run history</h2>

    <label for="history-status">Filter by status</label>
    <select
      id="history-status"
      value={editor.historyStatusFilter}
      onchange={(event) => {
        editor.historyStatusFilter = event.currentTarget.value as typeof editor.historyStatusFilter;
        void editor.loadRunHistory();
      }}
    >
      <option value="all">All statuses</option>
      <option value="pending">Pending</option>
      <option value="running">Running</option>
      <option value="succeeded">Succeeded</option>
      <option value="failed">Failed</option>
      <option value="compensating">Compensating</option>
      <option value="compensated">Compensated</option>
      <option value="cancelled">Cancelled</option>
    </select>

    <button type="button" onclick={() => editor.loadRunHistory()}>
      Refresh
    </button>
  </div>

  {#if editor.historyLoading}
    <p role="status">Loading run history...</p>
  {:else if editor.historyError}
    <p role="alert">{editor.historyError}</p>
  {:else if editor.runHistory.length === 0}
    <p>No runs found.</p>
  {:else}
    <ul>
      {#each editor.runHistory as item (item.id)}
        <li>
          <button type="button" onclick={() => editor.openRun(item.id)}>
            <span>{item.status}</span>
            <span>Version {item.versionNumber}</span>
            <span>{new Date(item.createdAt).toLocaleString()}</span>
            <span>{item.id.slice(0, 8)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if editor.run}
  <RunPanel run={editor.run} error={editor.actionError} />
{:else if editor.actionError}
  <section class="run-panel"><p class="run-error">{editor.actionError}</p></section>
{/if}

{#if editor.validation}
  <Toast validation={editor.validation} ondismiss={() => editor.clearValidation()} />
{/if}
<style>
.run-history {
  margin: 0 28px 24px;
  padding: 20px;
  border: 1px solid #e5e9ef;
  border-radius: 12px;
  background: #fff;
}

.history-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.history-header h2 {
  margin: 0;
  margin-right: auto;
  font-size: 18px;
}

.history-header label {
  font-size: 13px;
  font-weight: 600;
}

.history-header select,
.history-header button {
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid #d7deea;
  border-radius: 6px;
  background: #fff;
  font: inherit;
}

.history-header button {
  cursor: pointer;
  font-weight: 600;
}

.history-header button:hover {
  background: #f1f4f9;
}

.run-history ul {
  list-style: none;
  padding: 0;
  margin: 0;
}

.run-history li {
  border-top: 1px solid #edf0f4;
}

.run-history li button {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  padding: 14px 8px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.run-history li button:hover {
  background: #f6f8fb;
}

.run-history li button:focus-visible,
.history-header button:focus-visible,
.history-header select:focus-visible {
  outline: 3px solid #6955ee;
  outline-offset: 3px;
}

@media (max-width: 600px) {
  .run-history {
    margin: 0 12px 20px;
    padding: 14px;
  }

  .history-header {
    align-items: flex-start;
  }

  .history-header h2 {
    width: 100%;
  }
}
</style>