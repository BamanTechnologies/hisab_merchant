<script lang="ts">
  import { ArrowLeft } from "@lucide/svelte";
  import { mc } from "$lib/merchant-styles.js";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const label = (name: string) => name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
</script>

<section class={mc.pageHeader}>
  <div>
    <a href="/products" class="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200">
      <ArrowLeft size={14} /> Products
    </a>
    <h1 class={mc.pageTitle}>Product types</h1>
    <p class={mc.pageSubtitle}>Kinds of product your company sells. Every merchant in the company can use them.</p>
  </div>
</section>

{#if data.loadError}
  <p class="mb-4 text-sm text-red-700 dark:text-red-300">{data.loadError}</p>
{/if}

<p class="mb-4 rounded-[5px] border border-[#e6eaed] bg-white p-4 text-sm text-gray-600 dark:border-white/10 dark:bg-[#0f172a] dark:text-gray-300">
  Product types are managed by your investors from the investor portal. Ask an investor if you need a new type or a change to an existing one.
</p>

<section class={mc.tableSection}>
  <div class="overflow-x-auto">
    <table class={mc.table}>
      <thead>
        <tr>
          <th class={mc.th}>Name</th>
          <th class={mc.th}>Added by</th>
          <th class={mc.thCenter}>Used by</th>
        </tr>
      </thead>
      <tbody>
        {#if data.types.length === 0}
          <tr><td colspan="3" class={mc.emptyCell}>No product types yet. Ask an investor to add one.</td></tr>
        {/if}
        {#each data.types as row (row.id)}
          <tr>
            <td class={mc.td}>
              <span class="font-medium text-gray-900 dark:text-gray-100">{label(row.name)}</span>
              {#if row.builtIn}
                <span class="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500 dark:bg-white/10 dark:text-gray-400">built-in</span>
              {/if}
            </td>
            <td class={mc.td}>{row.mine ? "You" : row.owner}</td>
            <td class={mc.tdCenter}>{row.uses > 0 ? `${row.uses} item${row.uses === 1 ? "" : "s"}` : "—"}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
