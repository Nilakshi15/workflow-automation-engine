<script lang="ts">
  import { DEFAULT_TENANT_ID, getActiveTenantId } from "$lib/api";
  import { onMount } from "svelte";

  type Props = {
    menuOpen?: boolean;
    onmenu?: () => void;
  };
  let { menuOpen = false, onmenu }: Props = $props();

  let tenant = $state<string>(DEFAULT_TENANT_ID);

  onMount(() => {
    tenant = getActiveTenantId();
  });
</script>

<header class="topbar">
  <div class="topbar-left">
    {#if onmenu}
      <button
        type="button"
        class="btn-icon mobile-menu-btn"
        onclick={onmenu}
        aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={menuOpen}
      >
        ☰
      </button>
    {/if}
    <div class="tenant-pill" title="Active tenant context sent in X-Tenant-Id">
      <span class="tenant-dot" aria-hidden="true"></span>
      <span>Tenant: {tenant}</span>
    </div>
  </div>

  <div class="topbar-right">
    <a href="/workflows/new" class="btn btn-secondary btn-sm">
      <span aria-hidden="true">+</span>
      <span>New Workflow</span>
    </a>
  </div>
</header>
