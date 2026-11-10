<script lang="ts">
  import CanvasPanel from "$lib/components/CanvasPanel.svelte";
  import PageHeading from "$lib/components/PageHeading.svelte";
  import StepPalette from "$lib/components/StepPalette.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import { WorkflowEditor } from "$lib/editor.svelte";

  const editor = new WorkflowEditor();
</script>

<PageHeading name={editor.name} busy={editor.busy} onvalidate={() => editor.validate()} />

<section class="editor-layout">
  <StepPalette onadd={(step) => editor.addStep(step)} />
  <CanvasPanel {editor} />
</section>

{#if editor.validation}
  <Toast validation={editor.validation} ondismiss={() => editor.clearValidation()} />
{/if}
