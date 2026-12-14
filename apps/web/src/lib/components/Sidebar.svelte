<script lang="ts">
  import { page } from "$app/stores";
  import { DEFAULT_TENANT_ID, getActiveTenantId, setActiveTenantId } from "$lib/api";
  import { onMount } from "svelte";

  type Props = {
    open?: boolean;
    onclose?: () => void;
  };
  let { open = false, onclose }: Props = $props();

  let currentTenant = $state<string>(DEFAULT_TENANT_ID);
  let isCustom = $state(false);
  let customTenant = $state("");

  onMount(() => {
    currentTenant = getActiveTenantId();
    if (currentTenant !== "tenant-a" && currentTenant !== "tenant-b" && currentTenant !== DEFAULT_TENANT_ID) {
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

<aside class="app-sidebar" class:open aria-label="Primary sidebar navigation">
  <div class="sidebar-header">
    <a href="/" class="sidebar-brand" onclick={() => onclose?.()}>
      <div class="brand-logo-mark" aria-hidden="true">⚡</div>
      <span>FlowForge</span>
    </a>
    <button
      type="button"
      class="sidebar-close-btn"
      onclick={() => onclose?.()}
      aria-label="Close navigation menu"
    >
      ✕
    </button>
  </div>

  <nav class="sidebar-nav" aria-label="Main navigation">
    <div class="nav-group-title">Platform</div>
    <a
      href="/"
      class="nav-link"
      class:active={currentPath === "/"}
      aria-current={currentPath === "/" ? "page" : undefined}
      onclick={() => onclose?.()}
    >
      <span class="nav-icon" aria-hidden="true">📊</span>
      <span>Dashboard</span>
    </a>
    <a
      href="/workflows"
      class="nav-link"
      class:active={currentPath === "/workflows" || (currentPath.startsWith("/workflows/") && currentPath !== "/workflows/new")}
      aria-current={currentPath === "/workflows" ? "page" : undefined}
      onclick={() => onclose?.()}
    >
      <span class="nav-icon" aria-hidden="true">🔀</span>
      <span>Workflows</span>
    </a>
    <a
      href="/workflows/new"
      class="nav-link"
      class:active={currentPath === "/workflows/new"}
      aria-current={currentPath === "/workflows/new" ? "page" : undefined}
      onclick={() => onclose?.()}
    >
      <span class="nav-icon" aria-hidden="true">✦</span>
      <span>Workflow Studio</span>
    </a>
    <a
      href="/runs"
      class="nav-link"
      class:active={currentPath.startsWith("/runs")}
      aria-current={currentPath.startsWith("/runs") ? "page" : undefined}
      onclick={() => onclose?.()}
    >
      <span class="nav-icon" aria-hidden="true">⏱</span>
      <span>Executions</span>
    </a>
  </nav>

  <div class="sidebar-footer">
    <div class="tenant-switcher-box">
      <label class="tenant-label" for="sidebar-tenant-select">Active Tenant</label>
      {#if !isCustom}
        <select
          id="sidebar-tenant-select"
          class="tenant-select"
          value={currentTenant}
          onchange={handleTenantChange}
        >
          <option value="demo-tenant">demo-tenant (Seeded Demo)</option>
          <option value="tenant-a">tenant-a (Isolated)</option>
          <option value="tenant-b">tenant-b (Isolated)</option>
          <option value="custom">+ Custom Tenant...</option>
        </select>
      {:else}
        <div style="display: flex; gap: 4px;">
          <input
            id="sidebar-tenant-select"
            class="tenant-select"
            bind:value={customTenant}
            placeholder="tenant-id"
            aria-label="Custom tenant ID"
            style="flex: 1;"
          />
          <button type="button" class="btn btn-primary btn-sm" onclick={applyCustomTenant}>Go</button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            aria-label="Cancel custom tenant"
            onclick={() => {
              isCustom = false;
              currentTenant = getActiveTenantId();
            }}
          >
            ✕
          </button>
        </div>
      {/if}
    </div>
  </div>
</aside>
