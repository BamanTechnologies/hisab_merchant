<script lang="ts">
  import { deserialize } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import { ArrowLeft, Check, Pencil, Plus, Trash2, X } from "@lucide/svelte";
  import { mc } from "$lib/merchant-styles.js";
  import { showToast, toastFromActionResult } from "$lib/toast";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  type TypeRow = (typeof data.types)[number];

  let newName = $state("");
  let pending = $state(false);
  let editingId = $state<string | null>(null);
  let editingName = $state("");
  let confirmDeleteId = $state<string | null>(null);

  /** Runs a form action of this page and reloads the list when it worked. */
  async function run(action: "create" | "rename" | "delete", fields: Record<string, string>) {
    if (pending) return false;
    pending = true;
    try {
      const form = new FormData();
      Object.entries(fields).forEach(([key, value]) => form.append(key, value));
      const response = await fetch(`?/${action}`, { method: "POST", body: form });
      const result = deserialize(await response.text());
      const toast = toastFromActionResult(result);
      if (toast) showToast(toast.message, toast.variant);
      const ok = result.type === "success" && (result.data as { success?: boolean } | undefined)?.success === true;
      if (ok) await invalidateAll();
      return ok;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Request failed", "error");
      return false;
    } finally {
      pending = false;
    }
  }

  async function add() {
    if (await run("create", { name: newName })) newName = "";
  }

  function startRename(row: TypeRow) {
    editingId = row.id;
    editingName = row.name;
    confirmDeleteId = null;
  }

  async function saveRename(row: TypeRow) {
    if (await run("rename", { id: row.id, name: editingName })) editingId = null;
  }

  async function remove(row: TypeRow) {
    if (confirmDeleteId !== row.id) {
      confirmDeleteId = row.id;
      return;
    }
    if (await run("delete", { id: row.id })) confirmDeleteId = null;
  }

  const label = (name: string) => name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
</script>

<section class={mc.pageHeader}>
  <div>
    <a href="/products" class="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200">
      <ArrowLeft size={14} /> Products
    </a>
    <h1 class={mc.pageTitle}>Product types</h1>
    <p class={mc.pageSubtitle}>
      Kinds of product your company sells. Every merchant in the company can use them; you can rename or delete the ones you added.
    </p>
  </div>
</section>

{#if data.loadError}
  <p class="mb-4 text-sm text-red-700 dark:text-red-300">{data.loadError}</p>
{/if}

<form
  class="mb-4 flex flex-wrap items-end gap-3 rounded-[5px] border border-[#e6eaed] bg-white p-4 dark:border-white/10 dark:bg-[#0f172a]"
  onsubmit={(e) => {
    e.preventDefault();
    add();
  }}
>
  <label class="flex-1 min-w-[14rem]">
    <span class={mc.filterLabel}>New product type</span>
    <input
      class="h-[30px] w-full rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm text-gray-800 focus:border-[#4DA0E6] focus:outline-none focus:ring-2 focus:ring-[#4DA0E6]/20 dark:border-white/10 dark:bg-[#111827] dark:text-gray-200"
      placeholder="e.g. Cooking oil"
      maxlength="60"
      bind:value={newName}
      disabled={pending}
    />
  </label>
  <button type="submit" class={mc.primaryBtn} disabled={pending || !newName.trim()}>
    <Plus size={14} /> Add type
  </button>
</form>

<section class={mc.tableSection}>
  <div class="overflow-x-auto">
    <table class={mc.table}>
      <thead>
        <tr>
          <th class={mc.th}>Name</th>
          <th class={mc.th}>Added by</th>
          <th class={mc.thCenter}>Used by</th>
          <th class={mc.thRight}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#if data.types.length === 0}
          <tr><td colspan="4" class={mc.emptyCell}>No product types yet. Add the first one above.</td></tr>
        {/if}
        {#each data.types as row (row.id)}
          <tr>
            <td class={mc.td}>
              {#if editingId === row.id}
                <input
                  class="h-[30px] w-full max-w-xs rounded-[5px] border border-[#4DA0E6] bg-white px-3 text-sm text-gray-800 focus:outline-none dark:bg-[#111827] dark:text-gray-200"
                  maxlength="60"
                  bind:value={editingName}
                  onkeydown={(e) => {
                    if (e.key === "Enter") saveRename(row);
                    if (e.key === "Escape") editingId = null;
                  }}
                />
              {:else}
                <span class="font-medium text-gray-900 dark:text-gray-100">{label(row.name)}</span>
                {#if row.builtIn}
                  <span class="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500 dark:bg-white/10 dark:text-gray-400">built-in</span>
                {/if}
              {/if}
            </td>
            <td class={mc.td}>{row.mine ? "You" : row.owner}</td>
            <td class={mc.tdCenter}>{row.uses > 0 ? `${row.uses} item${row.uses === 1 ? "" : "s"}` : "—"}</td>
            <td class={mc.tdRight}>
              {#if row.mine}
                <div class="inline-flex items-center gap-1">
                  {#if editingId === row.id}
                    <button type="button" class={mc.tableBtn} title="Save" onclick={() => saveRename(row)} disabled={pending}><Check size={14} /></button>
                    <button type="button" class={mc.tableBtn} title="Cancel" onclick={() => (editingId = null)}><X size={14} /></button>
                  {:else}
                    {#if !row.builtIn}
                      <button type="button" class={mc.tableBtn} title="Rename" onclick={() => startRename(row)} disabled={pending}><Pencil size={14} /></button>
                    {/if}
                    <button
                      type="button"
                      class="{mc.tableBtn} {confirmDeleteId === row.id ? '!border-red-500 !bg-red-500 !text-white' : 'text-red-600'}"
                      title={row.uses > 0 ? "In use: it can't be deleted" : "Delete"}
                      onclick={() => remove(row)}
                      disabled={pending || row.uses > 0}
                    >
                      {#if confirmDeleteId === row.id}Delete?{:else}<Trash2 size={14} />{/if}
                    </button>
                  {/if}
                </div>
              {:else}
                <span class="text-xs text-gray-400">—</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
