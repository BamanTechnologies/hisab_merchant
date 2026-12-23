<script lang="ts">
  import { Plus, X } from "@lucide/svelte";
  import { attributesFromRows, newAttributeRow, type AttributeRow } from "$lib/inventory/customAttributes";

  /** Name-and-value rows for product types without built-in attribute fields. Optional. */
  let { rows = $bindable([]), disabled = false }: { rows: AttributeRow[]; disabled?: boolean } = $props();

  const error = $derived(attributesFromRows(rows).error);
</script>

<div class="custom-attributes">
  <span class="title">Attributes <span class="optional">(optional)</span></span>
  <p class="hint">Add details this product has, e.g. Size: XL or Brand: Nile.</p>
  {#each rows as row (row.id)}
    <div class="row">
      <input type="text" placeholder="Name, e.g. Size" aria-label="Attribute name" maxlength="60" bind:value={row.key} {disabled} />
      <input type="text" placeholder="Value, e.g. XL" aria-label="Attribute value" maxlength="200" bind:value={row.value} {disabled} />
      <button
        type="button"
        class="remove"
        title="Remove attribute"
        aria-label="Remove attribute"
        {disabled}
        onclick={() => (rows = rows.filter((item) => item.id !== row.id))}
      >
        <X size={16} />
      </button>
    </div>
  {/each}
  {#if error}<p class="error">{error}</p>{/if}
  <button type="button" class="add" {disabled} onclick={() => (rows = [...rows, newAttributeRow()])}>
    <Plus size={14} /> Add attribute
  </button>
</div>

<style>
  .custom-attributes {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .title {
    font-size: 0.85rem;
    font-weight: 600;
  }
  .optional {
    font-weight: 400;
    opacity: 0.75;
  }
  .hint {
    margin: 0;
    font-size: 0.78rem;
    color: #6b7280;
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    gap: 0.5rem;
    align-items: center;
  }
  .remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 5px;
    border: 1px solid #e6eaed;
    background: transparent;
    color: #6b7280;
    cursor: pointer;
  }
  .remove:hover:not(:disabled) {
    color: #dc2626;
    border-color: #fca5a5;
  }
  .add {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.75rem;
    border-radius: 9999px;
    border: 1px dashed #4da0e6;
    background: transparent;
    color: #4da0e6;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
  }
  .add:disabled,
  .remove:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .error {
    margin: 0;
    font-size: 0.78rem;
    color: #dc2626;
  }
  :global(html.dark) .remove {
    border-color: rgba(255, 255, 255, 0.1);
  }
</style>
