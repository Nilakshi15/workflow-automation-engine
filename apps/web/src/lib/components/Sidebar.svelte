<script lang="ts">
  import { page } from "$app/stores";
  import { getActiveTenantId, setActiveTenantId } from "$lib/api";
  import { onMount } from "svelte";

  let currentTenant = $state("tenant-a");
  let isCustom = $state(false);
  let customTenant = $state("");

  onMount(() => {
    currentTenant = getActiveTenantId();
    if (currentTenant !== "tenant-a" && currentTenant !== "tenant-b" && currentTenant !== "demo-tenant") {
      isCustom = true;
      customTenant = currentTenant;
    }
  });

  function handleTenantChange(event: Event) {
    const val = (event.target as HTMLSelectElement).value;
    if (val === "custom") {
      isCustom = true;
      return;
    }
    isCustom = false;
    currentTenant = val;
    setActiveTenantId(val);
    window.location.reload();
  }

  function applyCustomTenant() {
    if (customTenant.trim()) {
      currentTenant = customTenant.trim();
      setActiveTenantId(currentTenant);
      window.location.reload();
    }
  }

  const currentPath = $derived($page.url.pathname);
</script>

<aside class="app-sidebar">
  <div class="sidebar-header">
    <a href="/" class="sidebar-brand">
      <div class="brand-logo-mark">⚡</div>
      <span>FlowForge</span>
    </a>
  </div>

  <nav class="sidebar-nav">
    <div class="nav-group-title">Platform</div>
    <a href="/" class="nav-link" class:active={currentPath === "/"}>
      <span class="nav-icon">📊</span>
      <span>Dashboard</span>
    </a>
    <a href="/workflows" class="nav-link" class:active={currentPath.startsWith("/workflows")}>
      <span class="nav-icon">🔀</span>
      <span>Workflows</span>
    </a>
    <a href="/runs" class="nav-link" class:active={currentPath.startsWith("/runs")}>
      <span class="nav-icon">⏱</span>
      <span>Executions</span>
    </a>

    <div class="nav-group-title">Resources</div>
    <a
      href="https://github.com"
      target="_blank"
      rel="noreferrer"
      class="nav-link"
    >
      <span class="nav-icon">📖</span>
      <span>API Contract</span>
    </a>
  </nav>

  <div class="sidebar-footer">
    <div class="tenant-switcher-box">
      <span class="tenant-label">Active Tenant</span>
      {#if !isCustom}
        <select class="tenant-select" value={currentTenant} onchange={handleTenantChange}>
          <option value="tenant-a">tenant-a (Primary)</option>
          <option value="tenant-b">tenant-b (Isolated)</option>
          <option value="demo-tenant">demo-tenant</option>
          <option value="custom">+ Custom Tenant...</option>
        </select>
      {:else}
        <div style="display: flex; gap: 4px;">
          <input
            class="tenant-select"
            bind:value={customTenant}
            placeholder="tenant-id"
            style="flex: 1;"
          />
          <button class="btn btn-primary btn-sm" onclick={applyCustomTenant}>Go</button>
        </div>
      {/if}
    </div>
  </div>
</aside>
