<script lang="ts">
  // A checkbox with a hint, for the walk-in options of the add-customer forms.
  let {
    checked = $bindable(false),
    label,
    hint,
    disabled = false,
  }: { checked?: boolean; label: string; hint: string; disabled?: boolean } = $props();
</script>

<label class="mb-3 flex cursor-pointer items-start gap-2 text-sm">
  <input
    type="checkbox"
    class="mt-0.5 size-4 shrink-0 cursor-pointer accent-[#4DA0E6]"
    bind:checked
    {disabled}
  />
  <span>
    <span class="font-medium">{label}</span>
    <span class="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
  </span>
</label>
