<script lang="ts">
  type Props = { name: string; busy: boolean; onvalidate: () => void };
  let { name, busy, onvalidate }: Props = $props();
</script>

<section class="page-heading">
  <div>
    <div class="breadcrumb">Workflows <span>/</span> Fulfillment</div>
    <h1>{name} <span class="draft-badge">Draft</span></h1>
    <p>Coordinate each step of an order, with recovery built in.</p>
  </div>
  <div class="heading-actions">
    <button class="secondary-button" disabled title="Workflow persistence is scheduled for Week 2">Save draft</button>
    <button class="primary-button" onclick={onvalidate} disabled={busy}>
      {busy ? "Checking..." : "Validate workflow"}
    </button>
  </div>
</section>
