<script lang="ts">
  import { getActiveTenantId } from "$lib/api";
  import { onMount } from "svelte";

  let tenant = $state("tenant-a");

  onMount(() => {
    tenant = getActiveTenantId();
  });
</script>

<header class="topbar">
  <div class="topbar-left">
    <div class="tenant-pill">
      <span class="tenant-dot"></span>
      <span>Tenant: {tenant}</span>
    </div>
  </div>

  <div class="topbar-right">
    <a href="/workflows" class="btn btn-secondary btn-sm">
      <span>+ New Workflow</span>
    </a>
  </div>
</header>
