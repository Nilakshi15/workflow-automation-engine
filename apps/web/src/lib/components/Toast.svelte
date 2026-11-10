<script lang="ts">
  import type { ValidationResult } from "$lib/api";

  type Props = { validation: ValidationResult; ondismiss: () => void };
  let { validation, ondismiss }: Props = $props();
</script>

<div class="toast {validation.valid ? 'success' : 'error'}" role="status">
  <span>{validation.valid ? "✓" : "!"}</span>
  <div>
    <strong>{validation.valid ? "Workflow is valid" : "Review the workflow"}</strong>
    <small>
      {validation.valid
        ? `${validation.nodeCount} steps are ready to publish.`
        : validation.issues.map((issue) => issue.message).join(" ")}
    </small>
  </div>
  <button onclick={ondismiss} aria-label="Dismiss">×</button>
</div>
