<script lang="ts">
  type Props = {
    name: string;
    busy: boolean;
    latestVersion: number | null;
    onvalidate: () => void;
    onsave: () => void;
    onpublish: () => void;
    onrun: () => void;
  };
  let { name, busy, latestVersion, onvalidate, onsave, onpublish, onrun }: Props = $props();
</script>

<section class="page-heading">
  <div>
    <div class="breadcrumb">Workflows <span>/</span> Fulfillment</div>
    <h1>
      {name}
      <span class="draft-badge">{latestVersion === null ? "Draft" : `Published v${latestVersion}`}</span>
    </h1>
    <p>Coordinate each step of an order, with recovery built in.</p>
  </div>
  <div class="heading-actions">
    <button class="secondary-button" onclick={onsave} disabled={busy}>Save draft</button>
    <button class="secondary-button" onclick={onpublish} disabled={busy}>Publish</button>
    <button class="secondary-button" onclick={onvalidate} disabled={busy}>
      {busy ? "Checking..." : "Validate workflow"}
    </button>
    <button class="primary-button" onclick={onrun} disabled={busy}>Run workflow</button>
  </div>
</section>
