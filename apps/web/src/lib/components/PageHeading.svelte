<script lang="ts">
  import { goto } from "$app/navigation";
  import { listWorkflowVersions, type WorkflowVersionDetail } from "$lib/api";
  import type { WorkflowEditor } from "$lib/editor.svelte";
  import { formatTimelineDate } from "$lib/timeline";

  type Props = {
    editor?: WorkflowEditor;
    name?: string;
    busy?: boolean;
    latestVersion?: number | null;
    onvalidate?: () => void;
    onsave?: () => void;
    onpublish?: () => void;
    onrun?: () => void;
    onsavesuccess?: () => void;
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
    onsavesuccess,
    onpublishsuccess,
  }: Props = $props();

  let nameValue = $state("");
  let showVersionsModal = $state(false);
  let versionsLoading = $state(false);
  let versionsError = $state<string | null>(null);
  let versions = $state<WorkflowVersionDetail[]>([]);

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
      const ok = await editor.saveDraft();
      if (ok && onsavesuccess) {
        onsavesuccess();
      }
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

  async function handleRun(versionNumber?: number) {
    if (editor) {
      const runId = await editor.runWorkflow(versionNumber);
      if (runId) {
        showVersionsModal = false;
        goto(`/runs/${runId}`);
      }
    } else if (onrun) {
      onrun();
    }
  }

  async function openVersionsModal() {
    if (!editor?.id) return;
    showVersionsModal = true;
    versionsLoading = true;
    versionsError = null;
    try {
      const list = await listWorkflowVersions(editor.id);
      versions = [...list].sort((a, b) => b.versionNumber - a.versionNumber);
    } catch (err) {
      versionsError = err instanceof Error ? err.message : "Failed to load published versions.";
    } finally {
      versionsLoading = false;
    }
  }
</script>

<section class="page-header page-heading" aria-label="Workflow studio controls">
  <h1 class="sr-only">Workflow Studio: {nameValue || "Untitled"}</h1>
  <div class="header-titles">
    <div class="header-breadcrumb breadcrumb">
      <a href="/workflows" style="color: inherit; text-decoration: none;">Workflows</a>
      <span aria-hidden="true">/</span>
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
        <div class="save-indicator" role="status" aria-live="polite">
          <span class="save-dot {editor.saveStatus}" aria-hidden="true"></span>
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
    {#if editor?.id && effectiveLatestVersion && effectiveLatestVersion > 0}
      <button
        type="button"
        class="btn btn-secondary btn-sm secondary-button"
        onclick={openVersionsModal}
        title="Inspect immutable published versions"
      >
        <span aria-hidden="true">📚</span>
        <span>Versions ({effectiveLatestVersion})</span>
      </button>
    {/if}

    <!-- Validate button -->
    <button
      type="button"
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handleValidate}
      disabled={effectiveBusy}
      title="Check workflow graph integrity (DAG, missing refs, cycles)"
    >
      <span aria-hidden="true">✓</span>
      <span>{effectiveBusy ? "Checking..." : "Validate"}</span>
    </button>

    <!-- Save Draft button -->
    <button
      type="button"
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handleSave}
      disabled={effectiveBusy || (editor ? editor.saveStatus === "saved" : false)}
      title="Save draft to backend"
    >
      <span aria-hidden="true">💾</span>
      <span>Save draft</span>
    </button>

    <!-- Publish button -->
    <button
      type="button"
      class="btn btn-secondary btn-sm secondary-button"
      onclick={handlePublish}
      disabled={effectiveBusy || (editor ? editor.nodes.length === 0 : false)}
      title="Publish immutable version"
    >
      <span aria-hidden="true">🚀</span>
      <span>Publish</span>
    </button>

    <!-- Run button -->
    <button
      type="button"
      class="btn btn-primary btn-sm primary-button"
      onclick={() => handleRun()}
      disabled={effectiveBusy || (!effectiveLatestVersion && effectiveStatus !== "published")}
      title={!effectiveLatestVersion && effectiveStatus !== "published"
        ? "Publish before executing"
        : "Execute latest published version"}
    >
      <span aria-hidden="true">▶</span>
      <span>Run workflow</span>
    </button>
  </div>
</section>

{#if showVersionsModal}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="versions-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) showVersionsModal = false;
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") showVersionsModal = false;
    }}
  >
    <div class="modal-dialog" style="max-width: 580px;">
      <div class="modal-header">
        <h2 id="versions-modal-title" style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary);">
          Published Immutable Versions
        </h2>
        <button
          type="button"
          class="btn-icon"
          aria-label="Close published versions dialog"
          onclick={() => (showVersionsModal = false)}
        >
          ✕
        </button>
      </div>

      <div class="modal-body">
        {#if versionsLoading}
          <div style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 12px;" role="status" aria-live="polite">
            Loading published versions...
          </div>
        {:else if versionsError}
          <div style="padding: 12px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; color: #991b1b; font-size: 12px;" role="alert">
            {versionsError}
          </div>
        {:else if versions.length === 0}
          <p style="font-size: 12px; color: var(--text-muted); margin: 0;">
            No published versions found for this workflow yet.
          </p>
        {:else}
          <ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px;">
            {#each versions as ver (ver.id)}
              <li style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border: 1px solid var(--border-color); border-radius: 8px; background: var(--bg-canvas);">
                <div>
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <span class="badge badge-published">v{ver.versionNumber}</span>
                    {#if ver.versionNumber === effectiveLatestVersion}
                      <span style="font-size: 10px; font-weight: 700; color: var(--accent-primary);">Latest</span>
                    {/if}
                  </div>
                  <div style="font-size: 11px; color: var(--text-secondary); margin-top: 4px;">
                    Published {formatTimelineDate(ver.createdAt)} · {ver.definition.nodes.length} steps · {ver.definition.edges.length} connections
                  </div>
                </div>

                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={effectiveBusy}
                  onclick={() => handleRun(ver.versionNumber)}
                >
                  <span aria-hidden="true">▶</span>
                  <span>Run v{ver.versionNumber}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => (showVersionsModal = false)}>
          Close
        </button>
      </div>
    </div>
  </div>
{/if}
