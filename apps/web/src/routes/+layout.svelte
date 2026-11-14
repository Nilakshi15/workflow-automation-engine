<script lang="ts">
  import "../app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import TopBar from "$lib/components/TopBar.svelte";

  let { children } = $props();
</script>

<svelte:head>
  <title>FlowForge | Workflow Automation Engine</title>
</svelte:head>

<div class="app-layout">
  <Sidebar />
  <div class="main-content">
    <TopBar />
    {@render children()}
  </div>
</div>
