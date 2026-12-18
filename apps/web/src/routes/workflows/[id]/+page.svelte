<script lang="ts">
  import { page } from "$app/stores";
  import CanvasPanel from "$lib/components/CanvasPanel.svelte";
  import PageHeading from "$lib/components/PageHeading.svelte";
  import RunPanel from "$lib/components/RunPanel.svelte";
  import StepPalette from "$lib/components/StepPalette.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { WorkflowEditor } from "$lib/editor.svelte";
  import { getWorkflow } from "$lib/api";
  import { onMount } from "svelte";

  const editor = new WorkflowEditor();

  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let toastMessage = $state<string | null>(null);
  let toastType = $state<"success" | "error" | "info">("info");

  const workflowId = $derived($page.params.id);
  let loadedWorkflowParam = $state<string | undefined>(undefined);
  let mounted = $state(false);

  async function load(targetId = workflowId) {
    if (!targetId || targetId === "new") {
      editor.resetNewWorkflow();
      loading = false;
      loadError = null;
      return;
    }

    loading = true;
    loadError = null;

    try {
      const detail = await getWorkflow(targetId);
      if (workflowId === targetId) {
        editor.loadWorkflow(detail);
      }
    } catch (err) {
      if (workflowId === targetId) {
        loadError = err instanceof Error ? err.message : "Failed to load workflow draft.";
      }
    } finally {
      if (workflowId === targetId) {
        loading = false;
      }
    }
  }

  $effect(() => {
    const id = workflowId;
    if (mounted && id !== loadedWorkflowParam) {
      loadedWorkflowParam = id;
      load(id);
    }
  });

  onMount(() => {
    mounted = true;
    loadedWorkflowParam = workflowId;
    load(workflowId);

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (editor.saveStatus === "unsaved") {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      editor.destroy();
    };
  });

  function handleSaveSuccess() {
    toastMessage = "Workflow draft saved.";
    toastType = "success";
  }

  function handlePublishSuccess(versionNumber: number) {
    toastMessage = `Workflow successfully published as immutable version v${versionNumber}!`;
    toastType = "success";
  }
</script>

{#if loading}
  <div style="flex: 1; display: flex; align-items: center; justify-content: center; height: calc(100vh - 60px);" role="status" aria-live="polite">
    <div style="text-align: center; color: var(--text-muted);">
      <div style="font-size: 28px; margin-bottom: 8px;" aria-hidden="true">⚙️</div>
      <div style="font-size: 13px; font-weight: 600;">Loading workflow studio...</div>
    </div>
  </div>
{:else if loadError}
  <div style="padding: 40px; max-width: 600px; margin: 40px auto; text-align: center;" role="alert">
    <div style="font-size: 36px; margin-bottom: 12px;" aria-hidden="true">⚠️</div>
    <h1 style="font-size: 18px; font-weight: 700; color: var(--text-primary); margin: 0 0 8px;">
      Unable to load workflow
    </h1>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 20px;">
      {loadError}
    </p>
    <div style="display: flex; justify-content: center; gap: 12px;">
      <a href="/workflows" class="btn btn-secondary btn-sm">← Back to Workflows</a>
      <button type="button" class="btn btn-primary btn-sm" onclick={() => load(workflowId)}>Retry</button>
    </div>
  </div>
{:else}
  <PageHeading {editor} onsavesuccess={handleSaveSuccess} onpublishsuccess={handlePublishSuccess} />

  {#if editor.run}
    <div style="padding: 16px 20px;">
      <RunPanel
        run={editor.run}
        onrefresh={() => editor.refreshRun()}
        oncancel={() => editor.cancelCurrentRun()}
      />
    </div>
  {/if}

  <section class="editor-container">
    <StepPalette onadd={(step) => editor.addStep(step)} />
    <CanvasPanel {editor} />
  </section>

  {#if editor.validation}
    <Toast
      validation={editor.validation}
      ondismiss={() => editor.clearValidation()}
    />
  {/if}

  {#if editor.errorMessage}
    <Toast
      message={editor.errorMessage}
      type="error"
      ondismiss={() => (editor.errorMessage = null)}
    />
  {/if}

  {#if toastMessage}
    <Toast
      message={toastMessage}
      type={toastType}
      ondismiss={() => (toastMessage = null)}
    />
  {/if}
{/if}
