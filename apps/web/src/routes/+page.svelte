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

{#if editor.run}
  <RunPanel run={editor.run} error={editor.actionError} />
{:else if editor.actionError}
  <section class="run-panel"><p class="run-error">{editor.actionError}</p></section>
{/if}

{#if editor.validation}
  <Toast validation={editor.validation} ondismiss={() => editor.clearValidation()} />
{/if}
