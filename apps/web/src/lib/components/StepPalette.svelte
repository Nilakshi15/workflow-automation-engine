<script lang="ts">
  import { STEP_CATALOG, type StepDefinition, type StepGroup } from "$lib/steps";

  type Props = { onadd: (step: StepDefinition) => void };
  let { onadd }: Props = $props();

  let query = $state("");
  const groups: StepGroup[] = ["START", "ACTIONS"];

  const visible = $derived(
    STEP_CATALOG.filter((step) => {
      const needle = query.trim().toLowerCase();
      return !needle || `${step.label} ${step.description}`.toLowerCase().includes(needle);
    }),
  );
</script>

<aside class="step-panel">
  <div class="panel-heading">
    <div>
      <h2>Steps</h2>
      <p>Click a step to add it to the canvas</p>
    </div>
    <button class="icon-button" aria-label="Add a step">+</button>
  </div>

  <div class="search-box">
    <span>⌕</span>
    <input aria-label="Search steps" placeholder="Find a step" bind:value={query} />
  </div>

  {#each groups as group (group)}
    {@const steps = visible.filter((step) => step.group === group)}
    {#if steps.length > 0}
      <p class="section-label">{group}</p>
      {#each steps as step (step.kind)}
        <button class="step-card" onclick={() => onadd(step)}>
          <span class="step-icon {step.iconClass}">{step.glyph}</span>
          <span><strong>{step.label}</strong><small>{step.description}</small></span>
          <span class="add-mark">+</span>
        </button>
      {/each}
    {/if}
  {/each}

  {#if visible.length === 0}
    <p class="section-label">NO MATCHING STEPS</p>
  {/if}

  <div class="panel-tip">
    <span>✦</span>
    <p>Connect steps to define the order they run. Each step can retry safely.</p>
  </div>
</aside>
