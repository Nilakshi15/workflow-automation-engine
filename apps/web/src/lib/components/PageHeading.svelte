<script lang="ts">
  import { goto } from "$app/navigation";
  import type { WorkflowEditor } from "$lib/editor.svelte";

  type Props = {
    editor: WorkflowEditor;
    onpublishsuccess?: (versionNumber: number) => void;
  };
  let { editor, onpublishsuccess }: Props = $props();

  let nameValue = $state("");

  $effect(() => {
    nameValue = editor.name;
  });

  function handleNameBlur() {
    if (nameValue.trim() && nameValue !== editor.name) {
      editor.name = nameValue.trim();
      editor.markDirty();
    }
  }

  async function handlePublish() {
    const res = await editor.publish();
    if (res && onpublishsuccess) {
      onpublishsuccess(res.versionNumber);
    }
  }

  async function handleRun() {
    const runId = await editor.runWorkflow();
    if (runId) {
      goto(`/runs/${runId}`);
    }
  }
</script>

<section class="page-header">
  <div class="header-titles">
    <div class="header-breadcrumb">
      <a href="/workflows" style="color: inherit; text-decoration: none;">Workflows</a>
      <span>/</span>
      <span>{editor.name || "Untitled"}</span>
    </div>

    <div class="header-title-row">
      <input
        class="header-title-input"
        bind:value={nameValue}
        onblur={handleNameBlur}
        placeholder="Enter workflow name..."
      />

      {#if editor.status === "published" && editor.latestVersion}
        <span class="badge badge-published">Published v{editor.latestVersion}</span>
      {:else}
        <span class="badge badge-draft">Draft</span>
      {/if}

      <div class="save-indicator">
        <span class="save-dot {editor.saveStatus}"></span>
        <span>
          {#if editor.saveStatus === "saving"}
            Saving draft...
          {:else if editor.saveStatus === "unsaved"}
            Unsaved changes
          {:else if editor.saveStatus === "error"}
            Save failed
          {:else}
            Saved
          {/if}
        </span>
      </div>
    </div>
  </div>

  <div class="header-actions">
    <!-- Validate button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={() => editor.validate()}
      disabled={editor.busy}
      title="Check workflow graph integrity (DAG, missing refs, cycles)"
    >
      <span>✓</span>
      <span>{editor.busy ? "Checking..." : "Validate"}</span>
    </button>

    <!-- Save Draft button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={() => editor.saveDraft()}
      disabled={editor.busy || editor.saveStatus === "saved"}
      title="Save draft to backend"
    >
      <span>💾</span>
      <span>Save draft</span>
    </button>

    <!-- Publish button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={handlePublish}
      disabled={editor.busy || editor.nodes.length === 0}
      title="Publish immutable version"
    >
      <span>🚀</span>
      <span>Publish</span>
    </button>

    <!-- Run button -->
    <button
      class="btn btn-primary btn-sm"
      onclick={handleRun}
      disabled={editor.busy || (!editor.latestVersion && editor.status !== "published")}
      title={!editor.latestVersion ? "Publish before executing" : "Execute latest published version"}
    >
      <span>▶</span>
      <span>Run workflow</span>
    </button>
  </div>
</section>
