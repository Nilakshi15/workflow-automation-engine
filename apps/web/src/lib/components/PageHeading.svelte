<script lang="ts">
  import { goto } from "$app/navigation";
  import type { WorkflowEditor } from "$lib/editor.svelte";

  type Props = {
    editor?: WorkflowEditor;
    onpublishsuccess?: (versionNumber: number) => void;
    name?: string;
    busy?: boolean;
    latestVersion?: number | null;
    onvalidate?: () => void;
    onsave?: () => void;
    onpublish?: () => void;
    onrun?: () => void;
  };
  let {
    editor,
    onpublishsuccess,
    name: propName,
    busy: propBusy,
    latestVersion: propVersion,
    onvalidate: propValidate,
    onsave: propSave,
    onpublish: propPublish,
    onrun: propRun,
  }: Props = $props();

  const isEditorMode = $derived(!!editor);
  const activeName = $derived(editor ? editor.name : propName ?? "Order fulfillment");
  const isBusy = $derived(editor ? editor.busy : propBusy ?? false);
  const latestVer = $derived(editor ? editor.latestVersion : propVersion ?? null);
  const isPublished = $derived(editor ? editor.status === "published" : latestVer !== null);

  let nameValue = $state("");

  $effect(() => {
    nameValue = activeName;
  });

  function handleNameBlur() {
    if (editor && nameValue.trim() && nameValue !== editor.name) {
      editor.name = nameValue.trim();
      editor.markDirty();
    }
  }

  async function handleValidate() {
    if (editor) {
      await editor.validate();
    } else if (propValidate) {
      propValidate();
    }
  }

  async function handleSave() {
    if (editor) {
      await editor.saveDraft();
    } else if (propSave) {
      propSave();
    }
  }

  async function handlePublish() {
    if (editor) {
      const res = await editor.publish();
      if (res && onpublishsuccess) {
        onpublishsuccess(res.versionNumber);
      }
    } else if (propPublish) {
      propPublish();
    }
  }

  async function handleRun() {
    if (editor) {
      const runId = await editor.runWorkflow();
      if (runId) {
        goto(`/runs/${runId}`);
      }
    } else if (propRun) {
      propRun();
    }
  }
</script>

<section class="page-header">
  <div class="header-titles">
    <div class="header-breadcrumb">
      <a href="/workflows" style="color: inherit; text-decoration: none;">Workflows</a>
      <span>/</span>
      <span>{activeName || "Untitled"}</span>
    </div>

    <div class="header-title-row">
      {#if isEditorMode}
        <input
          class="header-title-input"
          bind:value={nameValue}
          onblur={handleNameBlur}
          placeholder="Enter workflow name..."
        />
      {:else}
        <h1 class="header-title">{activeName}</h1>
      {/if}

      {#if isPublished && latestVer}
        <span class="badge badge-published">Published v{latestVer}</span>
      {:else}
        <span class="badge badge-draft">Draft</span>
      {/if}

      {#if editor}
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
      {/if}
    </div>
  </div>

  <div class="header-actions">
    <!-- Validate button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={handleValidate}
      disabled={isBusy}
      title="Check workflow graph integrity (DAG, missing refs, cycles)"
    >
      <span>✓</span>
      <span>{isBusy ? "Checking..." : "Validate"}</span>
    </button>

    <!-- Save Draft button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={handleSave}
      disabled={isBusy || (editor ? editor.saveStatus === "saved" : false)}
      title="Save draft to backend"
    >
      <span>💾</span>
      <span>Save draft</span>
    </button>

    <!-- Publish button -->
    <button
      class="btn btn-secondary btn-sm"
      onclick={handlePublish}
      disabled={isBusy || (editor ? editor.nodes.length === 0 : false)}
      title="Publish immutable version"
    >
      <span>🚀</span>
      <span>Publish</span>
    </button>

    <!-- Run button -->
    <button
      class="btn btn-primary btn-sm"
      onclick={handleRun}
      disabled={isBusy || !latestVer}
      title={!latestVer ? "Publish before executing" : "Execute latest published version"}
    >
      <span>▶</span>
      <span>Run workflow</span>
    </button>
  </div>
</section>
