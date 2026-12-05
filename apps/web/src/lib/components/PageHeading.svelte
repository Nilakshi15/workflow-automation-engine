<script lang="ts">
  import { goto } from "$app/navigation";
  import type { WorkflowEditor } from "$lib/editor.svelte";

  type Props = {
    editor?: WorkflowEditor;
    name?: string;
    busy?: boolean;
    latestVersion?: number | null;
    onvalidate?: () => void;
    onsave?: () => void;
    onpublish?: () => void;
    onrun?: () => void;
    onpublishsuccess?: (versionNumber: number) => void;
  };

  let {
    editor,
    name,
    busy = false,
    latestVersion = null,
    onvalidate,
    onsave,
    onpublish,
    onrun,
    onpublishsuccess,
  }: Props = $props();

  let nameValue = $state("");

  $effect(() => {
    nameValue = editor ? editor.name : (name ?? "Order fulfillment");
  });

  function handleNameBlur() {
    if (editor && nameValue.trim() && nameValue !== editor.name) {
      editor.name = nameValue.trim();
      editor.markDirty();
    }
  }

  const effectiveBusy = $derived(editor ? editor.busy : busy);
  const effectiveLatestVersion = $derived(editor ? editor.latestVersion : latestVersion);
  const effectiveStatus = $derived(
    editor ? editor.status : effectiveLatestVersion ? "published" : "draft",
  );

  async function handleValidate() {
    if (editor) {
      await editor.validate();
    } else if (onvalidate) {
      onvalidate();
    }
  }

  async function handleSave() {
    if (editor) {
      await editor.saveDraft();
    } else if (onsave) {
      onsave();
    }
  }

  async function handlePublish() {
    if (editor) {
      const res = await editor.publish();
      if (res && onpublishsuccess) {
        onpublishsuccess(res.versionNumber);
      }
    } else if (onpublish) {
      onpublish();
    }
  }

  async function handleRun() {
    if (editor) {
      const runId = await editor.runWorkflow();
      if (runId) {
        goto(`/runs/${runId}`);
      }
    } else if (onrun) {
      onrun();
    }
  }
</script>

<section class="page-header page-heading">
  <div class="header-titles">
    <div class="header-breadcrumb breadcrumb">
      <a href="/workflows" style="color: inherit; text-decoration: none;">Workflows</a>
      <span>/</span>
      <span>{nameValue || "Untitled"}</span>
    </div>

    <div class="header-title-row">
      <input
        class="header-title-input"
        bind:value={nameValue}
        onblur={handleNameBlur}
        placeholder="Enter workflow name..."
        aria-label="Workflow Name"
      />

      {#if effectiveLatestVersion !== null && effectiveLatestVersion > 0}
        <span class="badge badge-published draft-badge">Published v{effectiveLatestVersion}</span>
      {:else}
        <span class="badge badge-draft draft-badge">Draft</span>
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

  <div class="header-actions heading-actions">
    <!-- Validate button -->
    <button
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handleValidate}
      disabled={effectiveBusy}
      title="Check workflow graph integrity (DAG, missing refs, cycles)"
    >
      <span>✓</span>
      <span>{effectiveBusy ? "Checking..." : "Validate"}</span>
    </button>

    <!-- Save Draft button -->
    <button
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handleSave}
      disabled={effectiveBusy || (editor ? editor.saveStatus === "saved" : false)}
      title="Save draft to backend"
    >
      <span>💾</span>
      <span>Save draft</span>
    </button>

    <!-- Publish button -->
    <button
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handlePublish}
      disabled={effectiveBusy || (editor ? editor.nodes.length === 0 : false)}
      title="Publish immutable version"
    >
      <span>🚀</span>
      <span>Publish</span>
    </button>

    <!-- Run button -->
    <button
      class="btn btn-primary btn-sm primary-button"
      onclick={handleRun}
      disabled={effectiveBusy || (!effectiveLatestVersion && effectiveStatus !== "published")}
      title={!effectiveLatestVersion && effectiveStatus !== "published"
        ? "Publish before executing"
        : "Execute latest published version"}
    >
      <span>▶</span>
      <span>Run workflow</span>
    </button>
  </div>
</section>
