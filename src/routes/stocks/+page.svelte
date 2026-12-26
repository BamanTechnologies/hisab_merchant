<script lang="ts">
  import { deserialize, enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { navigating } from "$app/state";
  import { page } from "$app/stores";
  import { invalidateAll } from "$app/navigation";
  import { onMount, tick } from "svelte";
  import { browser } from "$app/environment";
  import { ArchiveRestore, Eye, Pencil, Plus, RefreshCw, Trash2, X } from "@lucide/svelte";
  import TableLoading from "$lib/components/TableLoading.svelte";
  import TablePagination from "$lib/components/TablePagination.svelte";
  import TableSearchInput from "$lib/components/TableSearchInput.svelte";
  import TableSortHeader from "$lib/components/TableSortHeader.svelte";
  import SearchSelect from "$lib/components/ui/search-select/search-select.svelte";
  import {
    activeTypeFields,
    batchAttributeEntries,
    batchAttributeLabel,
    batchProductName,
    batchAttrValue,
    batchTypeKey,
    batchTypeLabel,
  } from "$lib/inventory/stockListDisplay";
  import { resolveBatchProduct } from "$lib/inventory/groupStock";
  import { resolveUniqueBatchNumber } from "$lib/inventory/batchNumber";
  import { parseQty } from "$lib/inventory/fifo";
  import { buildProductLabel } from "$lib/inventory/productLabel";
  import {
    PRODUCT_TYPE_FIELDS,
    normalizeProductTypeName,
  } from "$lib/inventory/parseForm";
  import {
    shouldCollectBatchExpiry,
  } from "$lib/inventory/companyStockFields";
  import type { ProductRecord, StockBatchRecord } from "$lib/inventory/types";
  import { mc } from "$lib/merchant-styles.js";
  import {
    SUBSCRIPTION_BLOCKED_MESSAGE,
    subscriptionBlocksMutations,
  } from "$lib/subscription/client";
  import {
    afterToast,
    showToast,
    toastFromActionResult,
    TOAST_MS,
  } from "$lib/toast";
  import { formatProductTypeLabel } from "$lib/stockLabel";
  import type { PageData } from "./$types";
  import { _ } from "svelte-i18n";

  type ProductType = { id: string; name?: string | null };
  type Branch = { id: string; name?: string | null };
  type Product = ProductRecord;
  type StockBatch = StockBatchRecord & { id: string };

  // Lines receive stock for existing products only: products are created by the investors.
  type ReceiveLine = {
    key: string;
    mode: "existing";
    product_id: string;
    quantity: string;
    purchased_price: string;
    selling_price: string;
  };

  type RestockRow = {
    id: string;
    product_id: string;
    customer_id: string;
    quantity?: number | string | null;
    status?: string | null;
    created_at?: string | null;
    customer?: {
      id: string;
      first_name?: string | null;
      last_name?: string | null;
      phone_number?: string | null;
      address?: string | null;
    } | null;
    product?: {
      id: string;
      name?: string | null;
      default_unit?: string | null;
    } | null;
  };

  let { data }: { data: PageData } = $props();

  let stocks = $state((data.stocks ?? []) as StockBatch[]);
  let totalCount = $state((data as { totalCount: number }).totalCount ?? 0);
  const stocksLoadError = $derived(data.stocksLoadError ?? null);
  const merchantBranchId = data.merchantBranchId as string | null;
  const companyName = (data.companyName as string | null) ?? "Company";
  const existingBatchNumbers = (data.existingBatchNumbers ?? []) as string[];
  const branches = (data.branches ?? []) as Branch[];

  const initialTab = $page.url.searchParams.get("tab") === "archived"
    ? "archived"
    : "active";
  let activeTab = $state<"active" | "archived">(initialTab);
  let showArchiveModal = $state(false);
  let stockToArchive = $state<StockBatch | null>(null);
  let showRestoreModal = $state(false);
  let stockToRestore = $state<StockBatch | null>(null);
  let actionPending = $state(false);
  let actionError = $state("");

  let searchQuery = $state($page.url.searchParams.get("search") ?? "");
  let typeFilter = $state($page.url.searchParams.get("type") ?? "all");
  let tablePage = $state(Number($page.url.searchParams.get("page")) || 1);
  let tablePageSize = $state(Number($page.url.searchParams.get("pageSize")) || 10);
  let sortColumn = $state<string>($page.url.searchParams.get("sort") ?? "none");
  let sortDirection = $state<"asc" | "desc">(($page.url.searchParams.get("dir") as "asc" | "desc") ?? "asc");
  let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressPageNav = $state(false);

  let showReceiveModal = $state(false);
  let showEditModal = $state(false);
  let receivePending = $state(false);
  let editPending = $state(false);
  let receiveError = $state("");
  let editError = $state("");

  let receiveBatchNumber = $state("");
  let receiveExpiryDate = $state("");
  let receiveLines = $state<ReceiveLine[]>([]);
  let selectedStockProducts = $state(new Map<string, Product>());

  let editingBatch = $state<StockBatch | null>(null);
  let editQuantity = $state("");
  let editBatchNumber = $state("");

  let showRestockModal = $state(false);
  let restockRows = $state<RestockRow[]>([]);
  let restockSelectedIds = $state<string[]>([]);
  let restockSending = $state(false);
  let showRestockReminderModal = $state(false);

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  const productTypes = (data.productTypes ?? []) as ProductType[];

  $effect(() => {
    stocks = (data.stocks ?? []) as StockBatch[];
    totalCount = (data as { totalCount: number }).totalCount ?? 0;
  });

  function isTypeFilter(v: string | null): v is string {
    if (v == null) return false;
    if (v === "all") return true;
    const names = new Set(
      productTypes.map((p) =>
        String(p.name ?? "")
          .trim()
          .toLowerCase(),
      ),
    );
    for (const n of Object.keys(PRODUCT_TYPE_FIELDS)) names.add(n);
    return names.has(v);
  }

  function branchLabel(branchId: string | null | undefined): string {
    if (!branchId) return "—";
    const b = branches.find((x) => x.id === branchId);
    if (b?.name) return b.name.replaceAll("_", " ").replace(/\b\w/g, (m) => m.toUpperCase());
    return branchId.slice(0, 8) + "…";
  }

  function dash(v: unknown): string {
    if (v === null || v === undefined || v === "") return "—";
    return String(v);
  }

  function attrCellValue(batch: StockBatch, key: string): string {
    return dash(batchAttrValue(batch, key));
  }

  const isSingleTypeFilter = $derived(typeFilter !== "all");
  const activeFields = $derived(activeTypeFields(typeFilter));
  const tableColCount = $derived(9 + (isSingleTypeFilter ? activeFields.length : 1));

  function cycleSort(col: string, e?: Event) {
    e?.stopPropagation();
    if (sortColumn !== col) {
      sortColumn = col;
      sortDirection = "asc";
      return;
    }
    if (sortDirection === "asc") sortDirection = "desc";
    else {
      sortColumn = "none";
      sortDirection = "asc";
    }
  }

  function isSortActive(col: string, dir: "asc" | "desc") {
    return sortColumn === col && sortDirection === dir;
  }

  function navigateWithState() {
    const params = new URLSearchParams();
    if (activeTab === "archived") params.set("tab", "archived");
    if (searchQuery) params.set("search", searchQuery);
    if (typeFilter !== "all") params.set("type", typeFilter);
    if (sortColumn !== "none") {
      params.set("sort", sortColumn);
      params.set("dir", sortDirection);
    }
    if (tablePage > 1) params.set("page", String(tablePage));
    if (tablePageSize !== 10) params.set("pageSize", String(tablePageSize));
    const qs = params.toString();
    goto(qs ? `/stocks?${qs}` : "/stocks", { replaceState: true, keepFocus: true });
  }

  $effect(() => {
    const q = searchQuery;
    const currentSearch = $page.url.searchParams.get("search") ?? "";
    if (q === currentSearch) return;

    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      suppressPageNav = true;
      tablePage = 1;
      navigateWithState();
      suppressPageNav = false;
    }, 600);
  });

  $effect(() => {
    if (suppressPageNav) return;
    const tf = typeFilter;
    const sc = sortColumn;
    const sd = sortDirection;
    const pg = tablePage;
    const ps = tablePageSize;

    const urlType = $page.url.searchParams.get("type") ?? "all";
    const urlSort = $page.url.searchParams.get("sort") ?? "none";
    const urlDir = $page.url.searchParams.get("dir") ?? "asc";
    const urlPage = Number($page.url.searchParams.get("page")) || 1;
    const urlPageSize = Number($page.url.searchParams.get("pageSize")) || 10;

    if (tf === urlType && sc === urlSort && sd === urlDir && pg === urlPage && ps === urlPageSize) return;
    navigateWithState();
  });

  function parseMoneyValue(value: number | string | null | undefined): number {
    if (value == null || value === "") return 0;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const n = Number(String(value).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function formatDate(value: string | null | undefined): string {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function qtyLabel(batch: StockBatch, product?: ProductRecord | null): string {
    const q = parseQty(batch.quantity);
    const unit = String(product?.default_unit ?? "").trim();
    return unit ? `${q.toLocaleString()} ${unit}` : q.toLocaleString();
  }

  function typeDisplay(name: string | null | undefined): string {
    return formatProductTypeLabel(name);
  }

  function attributeLabel(key: string): string {
    return batchAttributeLabel(key);
  }

  function lineTypeKey(line: ReceiveLine): string | null {
    if (!line.product_id) return null;
    const product = selectedStockProducts.get(line.product_id);
    const typeName = product?.product_type?.name;
    return typeName ? normalizeProductTypeName(String(typeName)) : null;
  }

  const showReceiveExpiry = $derived.by(() => {
    const keys = receiveLines
      .map(lineTypeKey)
      .filter((k): k is string => k != null && k !== "");
    return shouldCollectBatchExpiry(keys);
  });

  $effect(() => {
    if (!showReceiveExpiry) receiveExpiryDate = "";
  });

  function newReceiveLine(): ReceiveLine {
    return {
      key: crypto.randomUUID(),
      mode: "existing",
      product_id: "",
      quantity: "",
      purchased_price: "",
      selling_price: "",
    };
  }

  function pickUniqueBatchNumber(preferred: string | null = null): string {
    return resolveUniqueBatchNumber(companyName, existingBatchNumbers, preferred);
  }

  function openReceiveModal() {
    if (subscriptionLocked) return;
    receiveError = "";
    receiveBatchNumber = pickUniqueBatchNumber();
    receiveExpiryDate = "";
    receiveLines = [newReceiveLine()];
    showReceiveModal = true;
  }

  function regenerateBatchNumber() {
    receiveBatchNumber = pickUniqueBatchNumber();
  }

  function closeReceiveModal() {
    if (receivePending) return;
    showReceiveModal = false;
    receiveLines = [];
    receiveError = "";
  }

  function addReceiveLine() {
    if (receiveLines.length >= 15) return;
    receiveLines = [...receiveLines, newReceiveLine()];
  }

  function removeReceiveLine(key: string) {
    if (receiveLines.length <= 1) return;
    receiveLines = receiveLines.filter((l) => l.key !== key);
  }

  function buildReceiveLinesPayload(): string {
    const lines = receiveLines.map((line) => {
      const quantity = Number(line.quantity);
      const purchased_price = Number(line.purchased_price);
      const selling_price = Number(line.selling_price);
      return {
        mode: line.mode,
        product_id: line.product_id,
        quantity,
        purchased_price,
        selling_price,
      };
    });
    return JSON.stringify(lines);
  }

  function validateReceiveForm(): string | null {
    if (!merchantBranchId) return "Branch could not be resolved";
    for (const line of receiveLines) {
      const qty = Number(line.quantity);
      const purchase = Number(line.purchased_price);
      const sell = Number(line.selling_price);
      if (!Number.isFinite(qty) || qty <= 0) return "Each line needs quantity greater than zero";
      if (!Number.isFinite(purchase) || purchase < 0) return "Each line needs a valid purchase price";
      if (!Number.isFinite(sell) || sell <= 0) return "Each line needs a valid selling price";
      if (!line.product_id) return "Select a product for each line";
    }
    return null;
  }

  function openEditModal(batch: StockBatch, e?: Event) {
    if (subscriptionLocked) return;
    e?.stopPropagation();
    editingBatch = batch;
    editQuantity = String(parseQty(batch.quantity));
    editBatchNumber = String(batch.batch_number ?? "");
    editError = "";
    showEditModal = true;
  }

  function closeEditModal() {
    if (editPending) return;
    showEditModal = false;
    editingBatch = null;
    editError = "";
  }

  function openArchiveModal(batch: StockBatch, e?: Event) {
    if (subscriptionLocked) return;
    e?.stopPropagation();
    stockToArchive = batch;
    actionError = "";
    showArchiveModal = true;
  }

  function closeArchiveModal(force = false) {
    if (!force && actionPending) return;
    showArchiveModal = false;
    stockToArchive = null;
    actionError = "";
  }

  async function confirmArchive() {
    if (!stockToArchive || actionPending) return;
    actionPending = true;
    actionError = "";
    try {
      const formData = new FormData();
      formData.append("stockId", stockToArchive.id);
      const response = await fetch("?/archiveStock", { method: "POST", body: formData });
      const result = deserialize(await response.text());
      const t = toastFromActionResult(result);
      if (t) showToast(t.message, t.variant);
      const payload =
        result.type === "success" && "data" in result
          ? (result.data as { success?: boolean } | undefined)
          : undefined;
      if (result.type === "success" && payload?.success) {
        closeArchiveModal(true);
        await invalidateAll();
      } else if (t?.variant === "error") {
        actionError = t.message;
      }
    } catch {
      actionError = "Failed to archive batch. Please try again.";
    } finally {
      actionPending = false;
    }
  }

  function openRestoreModal(batch: StockBatch, e?: Event) {
    if (subscriptionLocked) return;
    e?.stopPropagation();
    stockToRestore = batch;
    actionError = "";
    showRestoreModal = true;
  }

  function closeRestoreModal(force = false) {
    if (!force && actionPending) return;
    showRestoreModal = false;
    stockToRestore = null;
    actionError = "";
  }

  async function confirmRestore() {
    if (!stockToRestore || actionPending) return;
    actionPending = true;
    actionError = "";
    try {
      const formData = new FormData();
      formData.append("stockId", stockToRestore.id);
      const response = await fetch("?/restoreStock", { method: "POST", body: formData });
      const result = deserialize(await response.text());
      const t = toastFromActionResult(result);
      if (t) showToast(t.message, t.variant);
      const payload =
        result.type === "success" && "data" in result
          ? (result.data as { success?: boolean } | undefined)
          : undefined;
      if (result.type === "success" && payload?.success) {
        closeRestoreModal(true);
        await invalidateAll();
      } else if (t?.variant === "error") {
        actionError = t.message;
      }
    } catch {
      actionError = "Failed to restore batch. Please try again.";
    } finally {
      actionPending = false;
    }
  }

  function switchTab(tab: "active" | "archived") {
    if (tab === activeTab) return;
    suppressPageNav = true;
    activeTab = tab;
    tablePage = 1;
    navigateWithState();
    suppressPageNav = false;
  }

  function getToken(): string | null {
    return browser ? localStorage.getItem("authToken") : null;
  }

  async function restockApi(
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string; data?: any }> {
    const token = getToken();
    if (!token) return { ok: false, error: "No auth token found." };
    try {
      const res = await fetch("/api/waight-lists", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) return { ok: false, error: result?.error ?? "Request failed" };
      return { ok: true, data: result };
    } catch {
      return { ok: false, error: "Request failed" };
    }
  }

  async function checkRestock(productIds: string[]) {
    if (productIds.length === 0 || !merchantBranchId) return;
    const res = await restockApi({
      action: "restockLists",
      productIds,
      branchId: merchantBranchId,
    });
    if (!res.ok || !Array.isArray(res.data?.rows) || res.data.rows.length === 0) {
      return;
    }
    restockRows = res.data.rows as RestockRow[];
    restockSelectedIds = [];
    showRestockModal = true;
  }

  function closeRestockModal() {
    if (restockSending) return;
    showRestockModal = false;
    showRestockReminderModal = false;
    restockRows = [];
    restockSelectedIds = [];
  }

  function restockFullName(c: RestockRow["customer"]): string {
    const parts = [c?.first_name, c?.last_name].filter(Boolean);
    return parts.join(" ").trim() || "—";
  }

  function restockProductLabel(p: RestockRow["product"]): string {
    const name = String(p?.name ?? "").trim();
    return name || "—";
  }

  function toggleRestockSelect(id: string) {
    if (restockSelectedIds.includes(id)) {
      restockSelectedIds = restockSelectedIds.filter((x) => x !== id);
    } else {
      restockSelectedIds = [...restockSelectedIds, id];
    }
  }

  const restockAllSelected = $derived(
    restockRows.length > 0 && restockRows.every((r) => restockSelectedIds.includes(r.id)),
  );

  function toggleRestockSelectAll() {
    if (restockAllSelected) {
      restockSelectedIds = [];
    } else {
      restockSelectedIds = restockRows.map((r) => r.id);
    }
  }

  function requestRestockReminder() {
    if (restockSelectedIds.length === 0) return;
    showRestockReminderModal = true;
  }

  function closeRestockReminder() {
    if (restockSending) return;
    showRestockReminderModal = false;
  }

  async function confirmRestockReminder() {
    if (restockSending || restockSelectedIds.length === 0) return;
    restockSending = true;
    try {
      const res = await restockApi({ action: "sendReminder", ids: restockSelectedIds });
      if (!res.ok) throw new Error(res.error ?? "Failed to send reminder");
      showRestockReminderModal = false;
      showRestockModal = false;
      showToast("Reminder sent", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to send reminder", "error");
      showRestockReminderModal = false;
    } finally {
      restockSending = false;
    }
  }
</script>

<section class={mc.pageHeader}>
  <div>
    <h1 class={mc.pageTitle}>Stocks</h1>
    <p class={mc.pageSubtitle}>
      Inventory batches. Receive stock or edit individual batches.
    </p>
  </div>
  <button
    type="button"
    class={mc.primaryBtn}
    onclick={openReceiveModal}
    disabled={subscriptionLocked}
    title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
  >
    Receive stock
  </button>
</section>

<div
  class="mb-4 inline-flex gap-1 rounded-lg border border-[#e6eaed] bg-white p-1 shadow-sm dark:border-white/10 dark:bg-[#0f172a] dark:shadow-none"
  role="tablist"
  aria-label="Stock list"
>
  <button
    type="button"
    role="tab"
    class="stock-tab {activeTab === 'active' ? 'stock-tab-active' : ''}"
    aria-selected={activeTab === "active"}
    onclick={() => switchTab("active")}
  >
    Active
  </button>
  <button
    type="button"
    role="tab"
    class="stock-tab {activeTab === 'archived' ? 'stock-tab-active' : ''}"
    aria-selected={activeTab === "archived"}
    onclick={() => switchTab("archived")}
  >
    Archived
  </button>
</div>

{#if stocksLoadError}
  <div class="mx-auto mb-4 max-w-5xl rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100" role="alert">
    Could not load stock from the server: {stocksLoadError}
  </div>
{/if}

<section class={mc.tableSection}>
  <div class={mc.tableToolbar}>
    <TableSearchInput
      bind:value={searchQuery}
      placeholder="Search by product, type, attributes, batch…"
      ariaLabel="Search stocks"
      class="flex-1"
    />
    <div class={mc.tableToolbarFilter}>
      <span class={mc.tableToolbarFilterLabel}>Type</span>
      <select class={mc.filterSelectCompact} bind:value={typeFilter} aria-label="Filter by type">
        <option value="all">All</option>
        {#each productTypes as pt}
          {#if pt.name}
            <option value={String(pt.name).trim().toLowerCase()}>
              {typeDisplay(pt.name)}
            </option>
          {/if}
        {/each}
      </select>
    </div>
  </div>

  <div class="overflow-x-auto">
    <table class={mc.table}>
      <thead>
        <tr>
          <th class={mc.colNumHead}>#</th>
          <th class={mc.th}>Product name</th>
          <th class={mc.th} aria-sort={sortColumn === "type" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Type" onclick={() => cycleSort("type")} ascActive={isSortActive("type", "asc")} descActive={isSortActive("type", "desc")} />
          </th>
          <th class={mc.th} aria-sort={sortColumn === "batch" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Batch" onclick={() => cycleSort("batch")} ascActive={isSortActive("batch", "asc")} descActive={isSortActive("batch", "desc")} />
          </th>
          <th class={mc.th} aria-sort={sortColumn === "branch" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Branch" onclick={() => cycleSort("branch")} ascActive={isSortActive("branch", "asc")} descActive={isSortActive("branch", "desc")} />
          </th>
          <th class={mc.th} aria-sort={sortColumn === "origin" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Origin" onclick={() => cycleSort("origin")} ascActive={isSortActive("origin", "asc")} descActive={isSortActive("origin", "desc")} />
          </th>
          {#if isSingleTypeFilter}
            {#each activeFields as field}
              <th class={mc.th} aria-sort={sortColumn === field ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
                <TableSortHeader label={attributeLabel(field)} onclick={() => cycleSort(field)} ascActive={isSortActive(field, "asc")} descActive={isSortActive(field, "desc")} />
              </th>
            {/each}
          {:else}
            <th class={mc.th}>Attributes</th>
          {/if}
          <th class={mc.thCenter} aria-sort={sortColumn === "quantity" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Qty" align="center" onclick={() => cycleSort("quantity")} ascActive={isSortActive("quantity", "asc")} descActive={isSortActive("quantity", "desc")} />
          </th>
          <th class={mc.th} aria-sort={sortColumn === "received" ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
            <TableSortHeader label="Received" onclick={() => cycleSort("received")} ascActive={isSortActive("received", "asc")} descActive={isSortActive("received", "desc")} />
          </th>
          <th class={mc.thCenter}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#if navigating.to}
          <TableLoading rows={1} cols={tableColCount} />
        {:else}
          {#each stocks as batch, i (batch.id)}
            {@const product = resolveBatchProduct(batch)}
            <tr>
              <td class={mc.colNum}>{(tablePage - 1) * tablePageSize + i + 1}</td>
              <td class={mc.td}>
                <span class="font-medium text-gray-900 dark:text-gray-100">{batchProductName(batch)}</span>
              </td>
              <td class={mc.td}>{batchTypeLabel(batch)}</td>
              <td class={mc.td}>
                <span class="font-medium text-gray-900 dark:text-gray-100">
                  {batch.batch_number?.trim() || "—"}
                </span>
                {#if batch.product_id}
                  <span class="ml-1 text-xs text-emerald-600 dark:text-emerald-400">linked</span>
                {/if}
              </td>
              <td class={mc.td}>{branchLabel(batch.branch)}</td>
              <td class={mc.td}>{batch.origin ? branchLabel(batch.origin) : "—"}</td>
              {#if isSingleTypeFilter}
                {#each activeFields as field}
                  <td class={mc.td}>{attrCellValue(batch, field)}</td>
                {/each}
              {:else}
                <td class={mc.td}>
                  {#if batchAttributeEntries(batch).length > 0}
                    <div class="flex flex-col gap-0.5 text-sm">
                      {#each batchAttributeEntries(batch) as [k, v]}
                        <div class="attr-row">
                          <span class="attr-key">{attributeLabel(k)}</span>
                          <span class="attr-sep">:</span>
                          <span class="attr-val">{v}</span>
                        </div>
                      {/each}
                    </div>
                  {:else}
                    —
                  {/if}
                </td>
              {/if}
              <td class={mc.tdRight}>{qtyLabel(batch, product)}</td>
              <td class={mc.td}>{formatDate(batch.created_at)}</td>
              <td class={mc.tdCenter}>
                <div class="flex items-center justify-center gap-1.5">
                  <a
                    href="/stocks/{batch.id}"
                    class={mc.actionBtn}
                    aria-label="View stock"
                    title="View stock details"
                  >
                    <Eye size={14} strokeWidth={2} />
                  </a>
                  {#if activeTab === "active"}
                    <button
                      type="button"
                      class={mc.actionBtn}
                      onclick={(e) => openEditModal(batch, e)}
                      disabled={subscriptionLocked}
                      aria-label="Edit batch"
                      title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : "Edit batch"}
                    >
                      <Pencil size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      class={mc.actionBtnDanger}
                      onclick={(e) => openArchiveModal(batch, e)}
                      disabled={subscriptionLocked}
                      aria-label="Archive batch"
                      title={subscriptionLocked
                        ? SUBSCRIPTION_BLOCKED_MESSAGE
                        : "Archive batch"}
                    >
                      <Trash2 size={14} strokeWidth={2} />
                    </button>
                  {:else}
                    <button
                      type="button"
                      class={mc.actionBtn}
                      onclick={(e) => openRestoreModal(batch, e)}
                      disabled={subscriptionLocked}
                      aria-label="Restore batch"
                      title={subscriptionLocked
                        ? SUBSCRIPTION_BLOCKED_MESSAGE
                        : "Restore batch"}
                    >
                      <ArchiveRestore size={14} strokeWidth={2} />
                    </button>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
          {#if stocks.length === 0}
            <tr>
              <td colspan={tableColCount} class={mc.emptyCell}>
                {#if totalCount === 0}
                  {#if stocksLoadError}
                    Stock could not be loaded — see the error above.
                  {:else if typeFilter !== "all"}
                    No batches match this type filter.
                  {:else if activeTab === "archived"}
                    No archived batches yet.
                  {:else}
                    No stock batches yet. Use Receive stock to add inventory.
                  {/if}
                {:else if typeFilter !== "all"}
                  No batches match this type filter.
                {:else}
                  No batches match your search.
                {/if}
              </td>
            </tr>
          {/if}
        {/if}
      </tbody>
    </table>
  </div>

  <TablePagination
    bind:page={tablePage}
    bind:pageSize={tablePageSize}
    total={totalCount}
    resetKey={totalCount}
  />
</section>

{#if showReceiveModal}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !receivePending && closeReceiveModal()}
    onkeydown={(e) =>
      !receivePending && (e.key === "Enter" || e.key === " ") && closeReceiveModal()}
  ></div>
  <dialog
    open
    class="modal modal-wide"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => receivePending && e.preventDefault()}
  >
    <header>
      <h2>Receive stock</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        disabled={receivePending}
        onclick={closeReceiveModal}
      >
        <X size={18} />
      </button>
    </header>

    <form
      class="form"
      data-receive-stock-scroll
      method="POST"
      action="?/receiveStock"
      use:enhance={({ cancel }) => {
        const err = validateReceiveForm();
        if (err) {
          receiveError = err;
          cancel();
          return;
        }
        receiveError = "";
        receivePending = true;
        return async ({ update, result }) => {
          try {
            await update();
          } finally {
            receivePending = false;
          }
          const t = toastFromActionResult(result);
          if (t) showToast(t.message, t.variant);
          const ok =
            result.type === "success" &&
            result.data &&
            typeof result.data === "object" &&
            "success" in result.data &&
            (result.data as { success?: boolean }).success === true;
          if (ok) {
            const data = result.data as {
              success?: boolean;
              productIds?: string[];
            };
            const restockProductIds = (data.productIds ?? []).filter(Boolean);
            closeReceiveModal();
            afterToast(TOAST_MS, () => void invalidateAll());
            if (restockProductIds.length > 0) {
              void checkRestock(restockProductIds);
            }
          } else if (t?.variant === "error") {
            receiveError = t.message;
          }
        };
      }}
    >
      {#if receiveError}
        <div class="form-alert error" role="alert">{receiveError}</div>
      {/if}

      <input type="hidden" name="branch" value={merchantBranchId ?? ""} />
      <input type="hidden" name="lines" value={buildReceiveLinesPayload()} />

      <fieldset class="receive-form-fields" disabled={receivePending}>
        <div class="receive-meta-grid">
          <label class="field">
            <span>Batch number</span>
            <div class="batch-number-row">
              <input
                type="text"
                name="batch_number"
                class="batch-readonly"
                bind:value={receiveBatchNumber}
                readonly
                autocomplete="off"
              />
              <button
                type="button"
                class="batch-regen"
                onclick={regenerateBatchNumber}
                disabled={receivePending}
                title="Generate new batch number"
                aria-label="Generate new batch number"
              >
                <RefreshCw size={15} strokeWidth={2} />
              </button>
            </div>
            <p class="field-hint">Auto-generated from your company name</p>
          </label>
          {#if showReceiveExpiry}
            <label class="field">
              <span>Expiry date <span class="optional">(optional)</span></span>
              <input type="date" name="expiry_date" bind:value={receiveExpiryDate} />
            </label>
          {/if}
        </div>

        <div class="lines-header">
          <div>
            <h3>Line items</h3>
            <p class="lines-sub">Add one or more products to this batch receipt.</p>
            {#if !data.hasReceivableProducts}
              <p class="mt-1 text-sm text-amber-700 dark:text-amber-300">{$_("receiveNoProductsHint")}</p>
            {/if}
          </div>
          <button
            type="button"
            class="add-line-btn"
            onclick={addReceiveLine}
            disabled={receiveLines.length >= 15}
          >
            <Plus size={14} strokeWidth={2.5} />
            Add line
          </button>
        </div>

        {#each receiveLines as line, idx (line.key)}
          <div class="receive-line-card">
            <div class="line-card-head">
              <span class="line-badge">Line {idx + 1}</span>
              {#if receiveLines.length > 1}
                <button
                  type="button"
                  class="remove-line-btn"
                  onclick={() => removeReceiveLine(line.key)}
                  aria-label="Remove line"
                  title="Remove line"
                >
                  <X size={15} strokeWidth={2} />
                </button>
              {/if}
            </div>

            <div class="line-form-grid">
              <div class="field span-2">
                <span>Product</span>
                <SearchSelect
                  value={line.product_id}
                  onselect={(productId: string, product: any) => {
                    if (product) {
                      selectedStockProducts = new Map(selectedStockProducts).set(productId, product as Product);
                    }
                    receiveLines = receiveLines.map((l) =>
                      l.key === line.key ? { ...l, product_id: productId } : l,
                    );
                  }}
                  companyId={data.companyId ?? ''}
                  branchId={merchantBranchId ?? ''}
                  placeholder="Search and select a product"
                  disabled={receivePending}
                  itemLabel={(p: any) => {
                    const label = buildProductLabel(p);
                    const unit = p.default_unit?.trim();
                    return unit ? `${label} · ${unit}` : label;
                  }}
                />
              </div>
            </div>

            <div class="line-form-grid prices-grid">
              <label class="field">
                <span>Quantity</span>
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  bind:value={line.quantity}
                  required
                  placeholder="0"
                />
              </label>
              <label class="field">
                <span>Purchase price</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  bind:value={line.purchased_price}
                  required
                  placeholder="0"
                />
              </label>
              <label class="field">
                <span>Selling price</span>
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  bind:value={line.selling_price}
                  required
                  placeholder="0"
                />
              </label>
            </div>
          </div>
        {/each}
      </fieldset>

      <footer>
        <button type="button" class="ghost" onclick={closeReceiveModal} disabled={receivePending}>
          Cancel
        </button>
        <button type="submit" class="primary" disabled={receivePending}>
          {receivePending ? "Receiving…" : "Receive stock"}
        </button>
      </footer>
    </form>
  </dialog>
{/if}

{#if showEditModal && editingBatch}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !editPending && closeEditModal()}
    onkeydown={(e) =>
      !editPending && (e.key === "Enter" || e.key === " ") && closeEditModal()}
  ></div>
  <dialog
    open
    class="modal"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => editPending && e.preventDefault()}
  >
    <header>
      <h2>Edit batch</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        disabled={editPending}
        onclick={closeEditModal}
      >
        <X size={18} />
      </button>
    </header>

    <form
      class="form"
      method="POST"
      action="?/updateBatch"
      use:enhance={() => {
        editPending = true;
        return async ({ update, result }) => {
          try {
            await update();
          } finally {
            editPending = false;
          }
          const t = toastFromActionResult(result);
          if (t) showToast(t.message, t.variant);
          const ok =
            result.type === "success" &&
            result.data &&
            typeof result.data === "object" &&
            "success" in result.data &&
            (result.data as { success?: boolean }).success === true;
          if (ok) {
            closeEditModal();
            afterToast(TOAST_MS, () => void invalidateAll());
          } else if (t?.variant === "error") {
            editError = t.message;
          }
        };
      }}
    >
      {#if editError}
        <div class="form-alert error" role="alert">{editError}</div>
      {/if}

      <input type="hidden" name="id"  value={editingBatch.id}  />

      <fieldset class="form-fields" disabled={editPending}>
        <div class="edit-grid">
          <label >
            <span>Batch number</span>
            <input type="text" name="batch_number" bind:value={editBatchNumber} autocomplete="off" readonly  />
          </label>
          <label>
            <span>Quantity</span>
            <input
              type="number"
              name="quantity"
              min="0"
              step="any"
              bind:value={editQuantity}
              required
            />
          </label>
        </div>
      </fieldset>

      <footer>
        <button type="button" class={mc.tableBtn} onclick={closeEditModal} disabled={editPending}>
          Cancel
        </button>
        <button type="submit" class={mc.primaryBtn} disabled={editPending}>
          {editPending ? "Saving…" : "Save changes"}
        </button>
      </footer>
    </form>
  </dialog>
{/if}

{#if showArchiveModal && stockToArchive}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !actionPending && closeArchiveModal()}
    onkeydown={(e) =>
      !actionPending && (e.key === "Enter" || e.key === " ") && closeArchiveModal()}
  ></div>
  <dialog
    open
    class="modal modal-sm"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => actionPending && e.preventDefault()}
  >
    <header>
      <h2>Archive batch</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        disabled={actionPending}
        onclick={() => closeArchiveModal()}
      >
        <X size={18} />
      </button>
    </header>
    <div class="modal-body">
      <p>
        Move this batch to the archive? It will be hidden from the active
        stock list along with its related movements, orders and transfers.
      </p>
      <p class="detail">
        Batch {stockToArchive.batch_number?.trim() || "—"}
        {#if stockToArchive.product}
          · {buildProductLabel(stockToArchive.product)}
        {/if}
      </p>
      {#if actionError}
        <p class="modal-error">{actionError}</p>
      {/if}
    </div>
    <footer>
      <button type="button" class={mc.tableBtn} onclick={() => closeArchiveModal()} disabled={actionPending}>
        Cancel
      </button>
      <button type="button" class="primary" onclick={confirmArchive} disabled={actionPending}>
        {actionPending ? "Archiving…" : "Archive"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showRestoreModal && stockToRestore}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !actionPending && closeRestoreModal()}
    onkeydown={(e) =>
      !actionPending && (e.key === "Enter" || e.key === " ") && closeRestoreModal()}
  ></div>
  <dialog
    open
    class="modal modal-sm"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => actionPending && e.preventDefault()}
  >
    <header>
      <h2>Restore batch</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        disabled={actionPending}
        onclick={() => closeRestoreModal()}
      >
        <X size={18} />
      </button>
    </header>
    <div class="modal-body">
      <p>
        Restore this batch? It will be returned to the active stock list along
        with its related movements, orders and transfers.
      </p>
      <p class="detail">
        Batch {stockToRestore.batch_number?.trim() || "—"}
        {#if stockToRestore.product}
          · {buildProductLabel(stockToRestore.product)}
        {/if}
      </p>
      {#if actionError}
        <p class="modal-error">{actionError}</p>
      {/if}
    </div>
    <footer>
      <button type="button" class={mc.tableBtn} onclick={() => closeRestoreModal()} disabled={actionPending}>
        Cancel
      </button>
      <button type="button" class="primary" onclick={confirmRestore} disabled={actionPending}>
        {actionPending ? "Restoring…" : "Restore"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showRestockModal}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !restockSending && closeRestockModal()}
    onkeydown={(e) =>
      !restockSending && (e.key === "Enter" || e.key === " ") && closeRestockModal()}
  ></div>
  <dialog
    open
    class="modal modal-wide"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => restockSending && e.preventDefault()}
  >
    <header>
      <h2>Alert customers to order</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        disabled={restockSending}
        onclick={closeRestockModal}
      >
        <X size={18} />
      </button>
    </header>

    {#if showRestockReminderModal}
      <div class="modal-body">
        <p>
          Send an SMS reminder to the selected customer{restockSelectedIds.length > 1 ? "s" : ""}
          about their Waitlist ({restockSelectedIds.length}) record{restockSelectedIds.length === 1
            ? ""
            : "s"}?
        </p>
      </div>
      <footer>
        <button type="button" class={mc.tableBtn} onclick={closeRestockReminder} disabled={restockSending}>
          Cancel
        </button>
        <button type="button" class={mc.primaryBtn} onclick={confirmRestockReminder} disabled={restockSending}>
          {restockSending ? "Sending…" : "Confirm"}
        </button>
      </footer>
    {:else}
      <div class="modal-body">
        <p class="restock-intro">
          These customers have Waitlist records you can now fulfill with the stock you just
          received. Select the records to notify them.
        </p>
        <div class="restock-table-wrap">
          <table class="restock-table">
            <thead>
              <tr>
                <th>
                  {#if restockRows.length > 0}
                    <input
                      type="checkbox"
                      class="restock-check"
                      checked={restockAllSelected}
                      onchange={toggleRestockSelectAll}
                      aria-label="Select all"
                    />
                  {/if}
                </th>
                <th>Customer</th>
                <th>Product</th>
                <th>Qty</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {#each restockRows as r}
                <tr>
                  <td>
                    <input
                      type="checkbox"
                      class="restock-check"
                      checked={restockSelectedIds.includes(r.id)}
                      onchange={() => toggleRestockSelect(r.id)}
                      aria-label="Select for reminder"
                    />
                  </td>
                  <td>
                    <span class="restock-strong">{restockFullName(r.customer)}</span>
                    {#if r.customer?.phone_number}
                      <span class="restock-muted"> · {r.customer.phone_number}</span>
                    {/if}
                  </td>
                  <td>{restockProductLabel(r.product)}</td>
                  <td class="restock-num">{r.quantity ?? "—"}</td>
                  <td class="restock-cap">{r.status ?? "—"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
      <footer>
        <button type="button" class={mc.tableBtn} onclick={closeRestockModal} disabled={restockSending}>
          Close
        </button>
        <button
          type="button"
          class={mc.primaryBtn}
          onclick={requestRestockReminder}
          disabled={restockSelectedIds.length === 0}
        >
          Send reminder sms ({restockSelectedIds.length})
        </button>
      </footer>
    {/if}
  </dialog>
{/if}

<style>
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgb(2 6 23 / 0.55);
    backdrop-filter: blur(2px);
    z-index: 30;
  }

  .modal {
    position: fixed;
    inset: 0;
    margin: auto;
    max-width: 560px;
    width: calc(100% - 2rem);
    max-height: min(92vh, 880px);
    display: flex;
    flex-direction: column;
    background: white;
    border: 1px solid #e6eaed;
    border-radius: 0.75rem;
    padding: 0;
    z-index: 40;
    overflow: hidden;
    color: #1a1a1a;
  }

  :global(.dark) .modal {
    background: #0f172a;
    border-color: rgb(255 255 255 / 0.1);
    color: #e5e7eb;
  }

  .modal-wide {
    max-width: 760px;
  }

  .modal-sm {
    max-width: 440px;
  }

  .modal header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid #e6eaed;
  }

  :global(.dark) .modal header {
    border-bottom-color: rgb(255 255 255 / 0.1);
  }

  .modal h2 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: #64748b;
    cursor: pointer;
    padding: 0.25rem;
    border-radius: 0.375rem;
  }

  .icon-btn:hover {
    background: #f1f5f9;
    color: #334155;
  }

  :global(.dark) .icon-btn:hover {
    background: rgb(255 255 255 / 0.08);
    color: #e2e8f0;
  }

  .form {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .form-fields,
  .receive-form-fields {
    border: none;
    margin: 0;
    padding: 1rem 1.25rem;
    min-width: 0;
  }

  .receive-meta-grid,
  .line-form-grid,
  .edit-grid {
    display: grid;
    gap: 0.875rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .line-form-grid .span-2,
  .receive-meta-grid .span-2 {
    grid-column: span 2;
  }

  .prices-grid {
    margin-top: 0.875rem;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }

  .field > span {
    font-size: 0.8125rem;
    font-weight: 500;
    color: #64748b;
  }

  :global(.dark) .field > span {
    color: #94a3b8;
  }

  .optional {
    font-weight: 400;
    opacity: 0.75;
  }

  .field-hint {
    margin: 0.15rem 0 0;
    font-size: 0.75rem;
    color: #94a3b8;
  }

  .batch-number-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .batch-readonly {
    flex: 1;
    min-height: 38px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: #1a1a1a;
    background: #f8fafc;
    cursor: default;
  }

  :global(.dark) .batch-readonly {
    color: #f1f5f9;
    background: rgb(255 255 255 / 0.05);
  }

  .batch-regen {
    display: inline-flex;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: 1px solid #e6eaed;
    border-radius: 0.5rem;
    background: white;
    color: #64748b;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }

  .batch-regen:hover:not(:disabled) {
    background: #f8fafc;
    color: #4da0e6;
    border-color: #4da0e6;
  }

  :global(.dark) .batch-regen {
    border-color: rgb(255 255 255 / 0.12);
    background: #111827;
    color: #94a3b8;
  }

  .lines-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin: 1.25rem 0 0.875rem;
    padding-top: 0.25rem;
    border-top: 1px solid #eef2f6;
  }

  :global(.dark) .lines-header {
    border-top-color: rgb(255 255 255 / 0.08);
  }

  .lines-header h3 {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: #1a1a1a;
  }

  :global(.dark) .lines-header h3 {
    color: #f1f5f9;
  }

  .lines-sub {
    margin: 0.2rem 0 0;
    font-size: 0.8125rem;
    color: #94a3b8;
  }

  .add-line-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    height: 30px;
    padding: 0 0.75rem;
    border: 1px solid #e6eaed;
    border-radius: 5px;
    background: white;
    font-size: 0.8125rem;
    font-weight: 600;
    color: #374151;
    cursor: pointer;
    white-space: nowrap;
  }

  .add-line-btn:hover:not(:disabled) {
    background: #f8fafc;
    border-color: #4da0e6;
    color: #4da0e6;
  }

  :global(.dark) .add-line-btn {
    background: #111827;
    border-color: rgb(255 255 255 / 0.12);
    color: #e2e8f0;
  }

  .receive-line-card {
    border: 1px solid #e6eaed;
    border-radius: 0.625rem;
    padding: 1rem;
    margin-bottom: 0.875rem;
    background: linear-gradient(180deg, #fcfcfd 0%, #f8fafc 100%);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.04);
  }

  :global(.dark) .receive-line-card {
    border-color: rgb(255 255 255 / 0.1);
    background: linear-gradient(180deg, rgb(255 255 255 / 0.04) 0%, rgb(255 255 255 / 0.02) 100%);
    box-shadow: none;
  }

  .line-card-head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.875rem;
    flex-wrap: wrap;
  }

  .line-badge {
    display: inline-flex;
    align-items: center;
    height: 1.5rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    background: #eef6fd;
    color: #2563eb;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  :global(.dark) .line-badge {
    background: rgb(77 160 230 / 0.15);
    color: #93c5fd;
  }

  .remove-line-btn {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 0.375rem;
    background: transparent;
    color: #94a3b8;
    cursor: pointer;
  }

  .remove-line-btn:hover {
    background: #fef2f2;
    color: #ef4444;
  }

  :global(.dark) .remove-line-btn:hover {
    background: rgb(239 68 68 / 0.12);
    color: #f87171;
  }

  .shared-fields,
  .edit-grid,
  .line-grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .line-grid .span-2 {
    grid-column: span 2;
  }

  label span {
    display: block;
    margin-bottom: 0.35rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: #64748b;
  }

  :global(.dark) label span {
    color: #94a3b8;
  }

  input:not([type="checkbox"]),
  select {
    width: 100%;
    box-sizing: border-box;
    min-height: 38px;
    border-radius: 0.5rem;
    border: 1px solid #e6eaed;
    background: white;
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
    line-height: 1.25;
    color: inherit;
  }

  input:disabled {
    background: #e2e8f0;
    color: #94a3b8;
    cursor: not-allowed;
    opacity: 0.85;
  }

  :global(.dark) input:disabled {
    background: #1e293b;
    color: #64748b;
    opacity: 0.6;
  }

  select {
    padding-right: 2.25rem;
  }

  :global(.dark) input,
  :global(.dark) select {
    border-color: rgb(255 255 255 / 0.12);
    background: #111827;
  }

  .form-alert {
    margin: 0 1.25rem;
    padding: 0.65rem 0.85rem;
    border-radius: 0.375rem;
    font-size: 0.875rem;
  }

  .form-alert.error {
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #b91c1c;
  }

  :global(.dark) .form-alert.error {
    background: rgb(239 68 68 / 0.12);
    border-color: rgb(239 68 68 / 0.35);
    color: #fca5a5;
  }

  .modal-body {
    padding: 1rem 1.25rem;
  }

  .modal-body p {
    margin: 0 0 0.5rem;
    font-size: 0.9375rem;
  }

  .detail {
    font-size: 0.8125rem;
    color: #64748b;
  }

  :global(.dark) .detail {
    color: #94a3b8;
  }

  .modal-error {
    margin-top: 0.5rem;
    border-radius: 0.375rem;
    border: 1px solid #fecaca;
    background: #fef2f2;
    padding: 0.5rem 0.625rem;
    font-size: 0.8125rem;
    color: #b91c1c;
  }

  :global(.dark) .modal-error {
    border-color: rgb(248 113 113 / 0.3);
    background: rgb(239 68 68 / 0.1);
    color: #fca5a5;
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.85rem 1.25rem;
    border-top: 1px solid #e6eaed;
  }

  :global(.dark) footer {
    border-top-color: rgb(255 255 255 / 0.1);
  }

  .stock-tab {
    display: inline-flex;
    align-items: center;
    padding: 0.4rem 1rem;
    border-radius: 0.375rem;
    border: none;
    background: transparent;
    color: #64748b;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
  }

  .stock-tab:hover:not(.stock-tab-active) {
    background: #f8fafc;
    color: #334155;
  }

  .stock-tab-active {
    background: #4da0e6;
    color: #ffffff;
  }

  :global(.dark) .stock-tab-active {
    background: #4da0e6;
  }

  .attr-row {
    display: inline-flex;
    align-items: baseline;
    column-gap: 0.35rem;
  }

  .attr-key {
    font-weight: 600;
  }

  .attr-sep {
    opacity: 0.75;
    margin: 0 0.15rem;
  }

  .restock-intro {
    font-size: 0.875rem !important;
    color: #64748b;
  }

  :global(.dark) .restock-intro {
    color: #94a3b8;
  }

  .restock-table-wrap {
    margin-top: 0.75rem;
    border: 1px solid #e6eaed;
    border-radius: 0.5rem;
    overflow: auto;
    max-height: 50vh;
  }

  :global(.dark) .restock-table-wrap {
    border-color: rgb(255 255 255 / 0.1);
  }

  .restock-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
  }

  .restock-table th {
    position: sticky;
    top: 0;
    background: #f8fafc;
    text-align: left;
    padding: 0.55rem 0.75rem;
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: #64748b;
    border-bottom: 1px solid #e6eaed;
  }

  :global(.dark) .restock-table th {
    background: #1e293b;
    color: #94a3b8;
    border-bottom-color: rgb(255 255 255 / 0.1);
  }

  .restock-table td {
    padding: 0.55rem 0.75rem;
    border-bottom: 1px solid #f1f5f9;
    vertical-align: top;
  }

  :global(.dark) .restock-table td {
    border-bottom-color: rgb(255 255 255 / 0.06);
  }

  .restock-table tr:last-child td {
    border-bottom: none;
  }

  .restock-check {
    width: 16px;
    height: 16px;
    accent-color: #4da0e6;
  }

  .restock-strong {
    font-weight: 600;
  }

  .restock-muted {
    color: #94a3b8;
  }

  .restock-num {
    font-variant-numeric: tabular-nums;
  }

  .restock-cap {
    text-transform: capitalize;
  }

  @media (max-width: 640px) {
    .shared-fields,
    .edit-grid,
    .line-grid,
    .prices-row {
      grid-template-columns: 1fr;
    }

    .line-grid .span-2 {
      grid-column: span 1;
    }
  }
</style>
