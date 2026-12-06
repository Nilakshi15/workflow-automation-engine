<script lang="ts">
  import "../app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import TopBar from "$lib/components/TopBar.svelte";

  let { children } = $props();
  let mobileMenuOpen = $state(false);
</script>

<svelte:head>
  <title>FlowForge | Workflow Automation Engine</title>
</svelte:head>

<a class="skip-link" href="#main-content">Skip to content</a>
<div class="app-layout">
  {#if mobileMenuOpen}
    <div
      class="sidebar-backdrop"
      aria-hidden="true"
      onclick={() => (mobileMenuOpen = false)}
    ></div>
  {/if}

  <Sidebar open={mobileMenuOpen} onclose={() => (mobileMenuOpen = false)} />
  <div class="main-content">
    <TopBar onmenu={() => (mobileMenuOpen = !mobileMenuOpen)} menuOpen={mobileMenuOpen} />
    <main id="main-content">
      {@render children()}
    </main>
  </div>
</div>
