<script lang="ts">
  import "../app.css";
  import TopBar from "$lib/components/TopBar.svelte";

  let { children } = $props();
</script>

<svelte:head>
  <title>FlowForge | Workflow Studio</title>
</svelte:head>

<main class="app-shell">
  <TopBar />
  {@render children()}
</main>
