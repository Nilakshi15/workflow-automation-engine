<script lang="ts">
  import { STEP_CATALOG, type StepDefinition, type StepGroup } from "$lib/steps";

  type Props = { onadd: (step: StepDefinition) => void };
  let { onadd }: Props = $props();

  let query = $state("");
  const groups: StepGroup[] = ["START", "ACTIONS"];

  const visible = $derived(
    STEP_CATALOG.filter((step) => {
      const needle = query.trim().toLowerCase();
      return !needle || `${step.label} ${step.description} ${step.kind}`.toLowerCase().includes(needle);
    }),
  );
</script>

<aside class="step-panel" aria-label="Step palette">
  <div class="palette-header">
    <h2 class="palette-title">Step Palette</h2>
    <p class="palette-subtitle">Click to append to workflow</p>
  </div>

  <div class="search-input-wrap">
    <span aria-hidden="true">🔍</span>
    <input
      type="search"
      placeholder="Filter steps..."
      bind:value={query}
      aria-label="Filter step kinds"
    />
  </div>

  {#each groups as group (group)}
    {@const steps = visible.filter((step) => step.group === group)}
    {#if steps.length > 0}
      <div class="group-header">{group}</div>
      {#each steps as step (step.kind)}
        <button
          type="button"
          class="step-card"
          onclick={() => onadd(step)}
        >
          <div class="step-icon icon-{step.iconClass}" aria-hidden="true">
            {step.glyph}
          </div>
          <div class="step-info">
            <span class="step-name">{step.label}</span>
            <span class="step-desc">{step.description}</span>
          </div>
        </button>
      {/each}
    {/if}
  {/each}

  {#if visible.length === 0}
    <div style="font-size: 11px; color: var(--text-muted); text-align: center; padding: 20px 0;">
      No matching steps found
    </div>
  {/if}
</aside>
