<script lang="ts">
  import { _ } from "svelte-i18n";

  // "walkIn": the branch's walk-in customer (stands for everyone who buys once).
  // "wasWalkIn": a regular customer attached to it, i.e. who first came in as a walk-in.
  let { variant }: { variant: "walkIn" | "wasWalkIn" } = $props();
</script>

{#if variant === "walkIn"}
  <span
    class="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
    title={$_("walkInCustomerHint")}>{$_("walkInCustomer")}</span
  >
{:else}
  <span
    class="ml-2 inline-flex items-center rounded-full border border-amber-300 px-1.5 py-px text-[10px] font-medium text-amber-700 dark:border-amber-500/40 dark:text-amber-300"
    title={$_("wasWalkInCustomerHint")}>{$_("wasWalkInCustomer")}</span
  >
{/if}
