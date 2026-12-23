<script lang="ts">
  import { deserialize } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { page } from "$app/stores";
  import { afterToast, showToast, toastFromActionResult, TOAST_MS } from "$lib/toast";
  import { tick } from "svelte";
  import TablePagination from "$lib/components/TablePagination.svelte";
  import TableSortHeader from "$lib/components/TableSortHeader.svelte";
  import SummaryMetricCard from "$lib/components/SummaryMetricCard.svelte";
  import { mc, statusChipClass } from "$lib/merchant-styles.js";
  import TableLoading from "$lib/components/TableLoading.svelte";
  import { navigating } from "$app/state";
  import {
    SUBSCRIPTION_BLOCKED_MESSAGE,
    subscriptionBlocksMutations,
  } from "$lib/subscription/client";
  import {
    allocateFifo,
    defaultUnitPriceFromBatches,
    parseQty,
  } from "$lib/inventory/fifo";
  import { buildProductLabel } from "$lib/inventory/productLabel";
  import type { FifoBatchRow, FifoSlice, ProductRecord } from "$lib/inventory/types";
  import { buildStockLabel, formatProductTypeLabel } from "$lib/stockLabel";
  import { Trash2, ArchiveRestore } from "@lucide/svelte";
  import SearchSelect from "$lib/components/ui/search-select/search-select.svelte";
  import type { PageData } from "./$types";
  import {
    CUSTOMER_LANGUAGE_OPTIONS,
    DEFAULT_CUSTOMER_LANGUAGE,
  } from "$lib/customerLanguages";
  import WalkInCheckbox from "$lib/components/WalkInCheckbox.svelte";
  import { _ } from "svelte-i18n";

  type CustomerRow = {
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    phone_number?: string | null;
    address?: string | null;
    preferred_language?: string | null;
    is_walking_customer?: boolean | null;
    walking_customer_id?: string | null;
  };

  type ProductTypeRow = {
    id: string;
    name?: string | null;
  };

  let selectedCustomer = $state<CustomerRow | null>(null);

  type ProductBatchRow = {
    id: string;
    quantity: number | string;
    selling_price: unknown;
    created_at?: string | null;
    batch_number?: string | null;
  };

  type ProductRow = {
    id: string;
    name: string;
    default_unit?: string | null;
    factor?: unknown;
    attributes?: Record<string, unknown> | null;
    product_type?: { id?: string; name?: string | null } | null;
    stocks: ProductBatchRow[];
  };

  type OrderSummary = {
    id: string;
    created_at: string;
    created_by: string;
    customer_address: string;
    customer_name: string;
    customer_phone: string;
    is_deleted?: boolean | null;
    order_quantity: number;
    status: string;
    stock_id: string;
    stock_name?: string;
    total_amount: number;
    outstanding_amount: number;
    unit?: string | null;
    order_items?: Array<{
      product_id?: string | null;
      product?: ProductRow | null;
      stock?: {
        unit?: string | null;
        type?: string | null;
        product_type?: string | null;
        attributes?: Record<string, unknown> | null;
        model_number?: string | null;
        country?: string | null;
        color?: string | null;
        figure?: string | null;
        thickness?: number | string | null;
      } | null;
    }> | null;
    stock?: {
      unit?: string | null;
      type?: string | null;
      product_type?: string | null;
      attributes?: Record<string, unknown> | null;
      model_number?: string | null;
      country?: string | null;
      color?: string | null;
      figure?: string | null;
      thickness?: number | string | null;
    } | null;
  };

  type PaymentRow = {
    id: string;
    order_id: string;
    amount: number | string;
    created_at: string;
    payment_method?: string;
    created_by?: string;
  };

  type LineRow = {
    rowId: string;
    productId: string;
    quantity: number;
    unitPrice: number;
  };

  const MAX_LINES = 15;

  let { data }: { data: PageData } = $props();

  let showCancelModal = $state(false);
  let orderToCancel = $state<OrderSummary | null>(null);

  const initialTab = $page.url.searchParams.get("tab") === "archived"
    ? "archived"
    : "active";
  let activeTab = $state<"active" | "archived">(initialTab);
  let showArchiveModal = $state(false);
  let orderToArchive = $state<OrderSummary | null>(null);
  let showRestoreModal = $state(false);
  let orderToRestore = $state<OrderSummary | null>(null);
  let archiveActionPending = $state(false);
  let archiveActionError = $state("");
  let orders = $state(data.orders as OrderSummary[]);
  let payments = $state((data.payments ?? []) as PaymentRow[]);
  let totalOrders = $state((data as { totalOrders: number }).totalOrders ?? 0);
  let totalPayments = $state((data as { totalPayments: number }).totalPayments ?? 0);
  let totalOrdersAmount = $state((data as { totalOrdersAmount: number }).totalOrdersAmount ?? 0);
  let totalPaymentsAmount = $state((data as { totalPaymentsAmount: number }).totalPaymentsAmount ?? 0);
  let customers = $state(data.customers as CustomerRow[]);
  const productTypes = (data.productTypes ?? []) as ProductTypeRow[];
  let selectedProducts = $state(new Map<string, ProductRow>());
  let errorMessage = $state("");
  let successMessage = $state("");

  let showCreateModal = $state(false);
  let selectedCustomerId = $state("");
  let orderLines = $state<LineRow[]>([
    {
      rowId: crypto.randomUUID(),
      productId: "",
      quantity: 1,
      unitPrice: 0,
    },
  ]);
  let createSubmitting = $state(false);
  let cancelSubmitting = $state(false);
  /** For partially_paid cancellations: keep credit on balance vs neutralize after cash refund */
  let cancelPartialRefundChoice = $state<"balance" | "cash">("balance");
  let createError = $state("");

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let showAddCustomerModal = $state(false);
  let newFirstName = $state("");
  let newLastName = $state("");
  let newAddress = $state("");
  let newPhone = $state("");
  let newPreferredLanguage = $state<string>(DEFAULT_CUSTOMER_LANGUAGE);
  let newIsWalkIn = $state(false);
  let newCameAsWalkIn = $state(false);
  let addCustomerSubmitting = $state(false);
  let addCustomerError = $state("");

  let dateRangePreset = $state(
    ($page.url.searchParams.get("dateRange") as "all" | "today" | "last7" | "last30" | "custom") ?? "all",
  );
  let customerFilterName = $state($page.url.searchParams.get("customer") ?? "");
  let typeFilter = $state($page.url.searchParams.get("type") ?? "all");
  let customDateFrom = $state($page.url.searchParams.get("from") ?? "");
  let customDateTo = $state($page.url.searchParams.get("to") ?? "");
  let customDateFromInputEl = $state<HTMLInputElement | null>(null);
  let customDateToInputEl = $state<HTMLInputElement | null>(null);
  let sortColumn = $state<
    "none" | "date" | "stock" | "customer" | "quantity" | "status" | "total"
  >(
    ($page.url.searchParams.get("sort") as "none" | "date" | "stock" | "customer" | "quantity" | "status" | "total") ?? "none",
  );
  let sortDirection = $state<"asc" | "desc">(
    ($page.url.searchParams.get("dir") as "asc" | "desc") ?? "desc",
  );
  let filterDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  let tablePage = $state(Number($page.url.searchParams.get("page")) || 1);
  let tablePageSize = $state(Number($page.url.searchParams.get("pageSize")) || 10);
  const customerFilterOptions = $derived.by(() => {
    const names = new Set<string>();
    for (const c of customers) {
      const n = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
      if (n) names.add(n);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  });
  /** Type options come from the backend catalogue, so new types need no code change. */
  const typeFilterOptions = $derived.by(() => {
    const seen = new Map<string, string>();
    for (const pt of productTypes) {
      const name = String(pt?.name ?? "").trim();
      if (!name) continue;
      const value = name.toLowerCase();
      if (!seen.has(value)) seen.set(value, name);
    }
    return [...seen.entries()]
      .map(([value, name]) => ({ value, label: formatProductTypeLabel(name) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  function parseMoneyValue(v: unknown): number {
    if (v === null || v === undefined) return 0;
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    const n = Number(String(v).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  $effect(() => {
    orders = data.orders as OrderSummary[];
    payments = (data.payments ?? []) as PaymentRow[];
    totalOrders = (data as { totalOrders: number }).totalOrders ?? 0;
    totalPayments = (data as { totalPayments: number }).totalPayments ?? 0;
    totalOrdersAmount = (data as { totalOrdersAmount: number }).totalOrdersAmount ?? 0;
    totalPaymentsAmount = (data as { totalPaymentsAmount: number }).totalPaymentsAmount ?? 0;
    customers = data.customers as CustomerRow[];
  });

  function allParamsFromState(): URLSearchParams {
    const p = new URLSearchParams();
    if (activeTab === "archived") p.set("tab", "archived");
    if (dateRangePreset && dateRangePreset !== "all")
      p.set("dateRange", dateRangePreset);
    if (customerFilterName) p.set("customer", customerFilterName);
    if (typeFilter && typeFilter !== "all") p.set("type", typeFilter);
    if (dateRangePreset === "custom") {
      if (customDateFrom) p.set("from", customDateFrom);
      if (customDateTo) p.set("to", customDateTo);
    }
    if (sortColumn && sortColumn !== "none") {
      p.set("sort", sortColumn);
      p.set("dir", sortDirection);
    }
    p.set("page", String(tablePage));
    p.set("pageSize", String(tablePageSize));
    return p;
  }

  function stateMatchesUrl(): boolean {
    const sp = $page.url.searchParams;
    return (
      ((sp.get("tab") ?? "active") === "archived" ? "archived" : "active") === activeTab &&
      (sp.get("dateRange") ?? "all") === dateRangePreset &&
      (sp.get("customer") ?? "") === customerFilterName &&
      (sp.get("type") ?? "all") === typeFilter &&
      (sp.get("from") ?? "") === customDateFrom &&
      (sp.get("to") ?? "") === customDateTo &&
      (sp.get("sort") ?? "none") === sortColumn &&
      (sp.get("dir") ?? "desc") === sortDirection &&
      (Number(sp.get("page")) || 1) === tablePage &&
      (Number(sp.get("pageSize")) || 10) === tablePageSize
    );
  }

  $effect(() => {
    void dateRangePreset;
    void customerFilterName;
    void typeFilter;
    void customDateFrom;
    void customDateTo;
    void activeTab;
    if (filterDebounceTimer) clearTimeout(filterDebounceTimer);
    filterDebounceTimer = setTimeout(() => {
      if (stateMatchesUrl()) return;
      const params = allParamsFromState();
      const qs = params.toString();
      goto(qs ? `?${qs}` : "?", { replaceState: true, keepFocus: true });
    }, 300);
    return () => {
      if (filterDebounceTimer) clearTimeout(filterDebounceTimer);
    };
  });

  $effect(() => {
    void sortColumn;
    void sortDirection;
    void tablePage;
    void tablePageSize;
    if (stateMatchesUrl()) return;
    const params = allParamsFromState();
    const qs = params.toString();
    goto(qs ? `?${qs}` : "?", { replaceState: true, keepFocus: true });
  });

  /** The branch's walk-in customer (customers here are the branch's), if it has one. */
  const branchWalkIn = $derived(customers.find((c) => c.is_walking_customer === true) ?? null);

  /** Marks the walk-in customer, so it can be picked for one-off sales. */
  function customerOptionLabel(c: any): string {
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
    const phone = (c.phone ?? c.phone_number)?.trim() ?? "";
    const label = phone ? `${name} - ${phone}` : name || c.id;
    return c.is_walking_customer ? `${label} · ${$_("walkInCustomer")}` : label;
  }

  function resolveProductFactor(product: {
    factor?: unknown;
    attributes?: Record<string, unknown> | null;
  }): number {
    const attrFactor = product.attributes?.factor;
    if (attrFactor != null) {
      const n = parseQty(attrFactor);
      if (n > 0) return n;
    }
    const f = parseMoneyValue(product.factor);
    return f > 0 ? f : 1;
  }

  function getProduct(productId: string): ProductRow | undefined {
    return selectedProducts.get(productId);
  }

  function positiveBatchesForProduct(product: ProductRow): ProductBatchRow[] {
    return [...(product.stocks ?? [])]
      .filter((b) => parseQty(b.quantity) > 0)
      .sort((a, b) => {
        const at = new Date(a.created_at ?? 0).getTime();
        const bt = new Date(b.created_at ?? 0).getTime();
        if (at !== bt) return at - bt;
        return String(a.id).localeCompare(String(b.id));
      });
  }

  function toFifoBatches(batches: ProductBatchRow[]): FifoBatchRow[] {
    return batches.map((b) => ({
      id: b.id,
      quantity: parseQty(b.quantity),
      selling_price: parseMoneyValue(b.selling_price),
      created_at: b.created_at ?? "",
      batch_number: b.batch_number,
    }));
  }

  function productAvailableQty(product: ProductRow): number {
    return positiveBatchesForProduct(product).reduce(
      (sum, b) => sum + parseQty(b.quantity),
      0,
    );
  }

  function defaultUnitPriceForProduct(productId: string): number {
    if (!productId) return 0;
    const product = getProduct(productId);
    if (!product) return 0;
    const batches = toFifoBatches(positiveBatchesForProduct(product));
    return defaultUnitPriceFromBatches(batches);
  }

  function fifoWeightedUnitPrice(productId: string, qty: number): number {
    if (!productId || qty < 1) return 0;
    const product = getProduct(productId);
    if (!product) return 0;
    const batches = toFifoBatches(positiveBatchesForProduct(product));
    const { slices, remaining } = allocateFifo(batches, qty);
    if (slices.length === 0 || remaining > 0) return 0;
    const totalQty = slices.reduce((s, sl) => s + sl.quantity, 0);
    if (totalQty <= 0) return 0;
    const totalValue = slices.reduce((s, sl) => s + sl.quantity * sl.selling_price, 0);
    return totalValue / totalQty;
  }

  function lineProductUnitLabel(row: LineRow): string {
    if (!row.productId) return "—";
    const u = getProduct(row.productId)?.default_unit?.trim();
    return u ?? "(no unit)";
  }

  function lineFifoPreview(
    row: LineRow,
  ): { slices: FifoSlice[]; remaining: number } | null {
    if (!row.productId) return null;
    const product = getProduct(row.productId);
    if (!product) return null;
    const q = Number(row.quantity);
    if (!Number.isFinite(q) || q < 1) return null;
    const batches = toFifoBatches(positiveBatchesForProduct(product));
    return allocateFifo(batches, q);
  }

  function lineTotal(row: LineRow): number {
    if (!row.productId) return 0;
    const product = getProduct(row.productId);
    if (!product) return 0;
    const q = Number(row.quantity);
    const price = Number(row.unitPrice);
    if (!Number.isFinite(q) || !Number.isFinite(price)) return 0;
    return q * price * resolveProductFactor(product);
  }

  function lineQuantityError(row: LineRow): string {
    if (!row.productId) return "";
    const q = Number(row.quantity);
    if (!Number.isFinite(q) || q < 1) return "Minimum quantity is 1";
    const product = getProduct(row.productId);
    if (!product) return "Invalid product";
    const avail = productAvailableQty(product);
    if (q > avail) return "Exceeds available quantity";
    return "";
  }

  function lineUnitPriceError(row: LineRow): string {
    if (!row.productId) return "";
    const p = Number(row.unitPrice);
    if (!Number.isFinite(p) || p <= 0) {
      return "Enter a valid unit price greater than zero";
    }
    return "";
  }

  const createModalHasErrors = $derived.by(() => {
    if (!selectedCustomerId) return true;
    if (orderLines.length === 0) return true;
    for (const row of orderLines) {
      if (!row.productId) return true;
      if (lineQuantityError(row)) return true;
      if (lineUnitPriceError(row)) return true;
    }
    return false;
  });

  const canAddLine = $derived(orderLines.length < MAX_LINES);

  function resetCreateModal() {
    selectedCustomerId = "";
    selectedProducts = new Map();
    orderLines = [
      {
        rowId: crypto.randomUUID(),
        productId: "",
        quantity: 1,
        unitPrice: 0,
      },
    ];
    createError = "";
  }

  function openCreateModal() {
    if (subscriptionLocked) return;
    resetCreateModal();
    showCreateModal = true;
  }

  function closeCreateModal(force?: boolean) {
    if (force !== true && createSubmitting) return;
    showCreateModal = false;
    resetCreateModal();
  }

  function addOrderLine() {
    if (!canAddLine) return;
    orderLines = [
      ...orderLines,
      {
        rowId: crypto.randomUUID(),
        productId: "",
        quantity: 1,
        unitPrice: 0,
      },
    ];
  }

  function removeOrderLine(rowId: string) {
    orderLines = orderLines.filter((r) => r.rowId !== rowId);
  }

  function openAddCustomerModal() {
    if (subscriptionLocked) return;
    newFirstName = "";
    newLastName = "";
    newAddress = "";
    newPhone = "";
    newPreferredLanguage = DEFAULT_CUSTOMER_LANGUAGE;
    newIsWalkIn = false;
    newCameAsWalkIn = false;
    addCustomerError = "";
    showAddCustomerModal = true;
  }

  function setNewIsWalkIn(v: boolean) {
    newIsWalkIn = v;
    // Prefill the name; drop the prefill again if the option is turned off.
    const defaultName = $_("walkInCustomerDefaultName");
    if (v && !newFirstName.trim()) newFirstName = defaultName;
    else if (!v && newFirstName === defaultName) newFirstName = "";
  }

  function closeAddCustomerModal(force?: boolean) {
    if (force !== true && addCustomerSubmitting) return;
    showAddCustomerModal = false;
  }

  async function submitAddCustomer() {
    if (addCustomerSubmitting) return;
    addCustomerError = "";
    addCustomerSubmitting = true;
    try {
      const fd = new FormData();
      fd.append("first_name", newFirstName);
      fd.append("last_name", newLastName);
      fd.append("address", newAddress);
      fd.append("phone_number", newPhone);
      fd.append("preferred_language", newPreferredLanguage);
      if (newIsWalkIn) fd.append("is_walking_customer", "true");
      else if (newCameAsWalkIn) fd.append("came_as_walking_customer", "true");

      const response = await fetch("?/createCustomer", {
        method: "POST",
        body: fd,
      });

      const result = deserialize(await response.text());
      if (result.type !== "success" || !("data" in result) || !result.data) {
        addCustomerError = "Could not add customer";
        showToast("Could not add customer", "error");
        return;
      }
      const payload = result.data as {
        success?: boolean;
        message?: string;
        customer?: CustomerRow;
      };
      if (!payload.success) {
        addCustomerError = payload.message ?? "Could not add customer";
        showToast(payload.message ?? "Could not add customer", "error");
        return;
      }
      if (payload.customer) {
        customers = [...customers, payload.customer];
        selectedCustomerId = payload.customer.id;
        selectedCustomer = payload.customer;
      }
      showToast(payload.message ?? "Customer added", "success");
      closeAddCustomerModal(true);
      successMessage = "";
      errorMessage = "";
    } catch {
      addCustomerError = "Request failed";
      showToast("Request failed", "error");
    } finally {
      addCustomerSubmitting = false;
    }
  }

  async function submitCreateOrders() {
    if (createSubmitting) return;
    createError = "";
    if (!selectedCustomerId) {
      createError = "Select a customer";
      return;
    }
    if (orderLines.length === 0) {
      createError = "Add at least one product line";
      return;
    }
    const linesPayload: {
      product_id: string;
      quantity: number;
      unit_price: number;
    }[] = [];
    for (const row of orderLines) {
      if (!row.productId) {
        createError = "Each line needs a product";
        return;
      }
      const err = lineQuantityError(row);
      if (err) {
        createError = err;
        return;
      }
      const priceErr = lineUnitPriceError(row);
      if (priceErr) {
        createError = priceErr;
        return;
      }
      linesPayload.push({
        product_id: row.productId,
        quantity: Number(row.quantity),
        unit_price: Number(row.unitPrice),
      });
    }

    createSubmitting = true;
    try {
      const fd = new FormData();
      fd.append("customerId", selectedCustomerId);
      fd.append("lines", JSON.stringify(linesPayload));

      const response = await fetch("?/createOrders", {
        method: "POST",
        body: fd,
      });

      const result = deserialize(await response.text());
      const toast = toastFromActionResult(result);
      if (result.type !== "success" || !("data" in result) || !result.data) {
        createError = "Could not create orders";
        showToast("Could not create orders", "error");
        return;
      }
      const payload = result.data as { success?: boolean; message?: string };
      if (!payload.success) {
        createError = toast?.message ?? "Could not create orders";
        showToast(toast?.message ?? "Could not create orders", "error");
        return;
      }
      showToast(toast?.message ?? payload.message ?? "Orders created", "success");
      successMessage = "";
      errorMessage = "";
      closeCreateModal(true);
      afterToast(TOAST_MS, () => window.location.reload());
    } catch {
      createError = "Request failed";
      showToast("Request failed", "error");
    } finally {
      createSubmitting = false;
    }
  }

  function formatOrderDate(iso: string) {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "—";
      return d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "—";
    }
  }
  function formatMoney(v: number | string | null | undefined): string {
    const n =
      typeof v === "string"
        ? Number(v.replace(/[^0-9.-]/g, ""))
        : Number(v ?? 0);
    const safe = Number.isFinite(n) ? n : 0;
    return `ETB ${safe.toLocaleString()}`;
  }

  function orderQtyCell(o: OrderSummary) {
    const u = (o.unit ?? o.stock?.unit ?? "").trim();
    return u ? `${o.order_quantity} ${u}` : String(o.order_quantity);
  }
  function orderStockName(o: OrderSummary): string {
    if (o.stock_name && o.stock_name.trim() !== "") return o.stock_name;
    const items = o.order_items ?? [];
    const itemNames = items
      .map((it) => {
        if (it.product) {
          return buildProductLabel(it.product as ProductRecord);
        }
        if (it.stock) return buildStockLabel(it.stock);
        return "";
      })
      .filter((x) => x.length > 0);
    if (itemNames.length > 0) {
      return itemNames.length <= 2
        ? itemNames.join(" + ")
        : `${itemNames[0]} +${itemNames.length - 1} more`;
    }
    const s = o.stock;
    if (!s) return o.stock_id.slice(0, 8) + "…";
    return buildStockLabel(s);
  }
  function productNameParts(name: string): { base: string; more: string } {
    const trimmed = name.trim();
    const m = trimmed.match(/^(.*)\s\+(\d+)\s+more$/i);
    if (!m) return { base: trimmed, more: "" };
    return { base: m[1].trim(), more: `+ ${m[2]} More` };
  }
  function productNameBase(name: string): string {
    return productNameParts(name).base;
  }
  function productNameMore(name: string): string {
    return productNameParts(name).more;
  }

  function cycleSort(
    col: "date" | "stock" | "customer" | "quantity" | "status" | "total",
  ) {
    if (sortColumn !== col) {
      sortColumn = col;
      sortDirection = col === "date" ? "desc" : "asc";
      return;
    }
    if (sortDirection === "asc") sortDirection = "desc";
    else {
      sortColumn = "none";
      sortDirection = "asc";
    }
  }
  function isSortActive(
    col: "date" | "stock" | "customer" | "quantity" | "status" | "total",
    dir: "asc" | "desc",
  ) {
    return sortColumn === col && sortDirection === dir;
  }
  function openDatePicker(el: HTMLInputElement | null) {
    if (!el) return;
    const inputWithPicker = el as HTMLInputElement & {
      showPicker?: () => void;
    };
    if (typeof inputWithPicker.showPicker === "function") {
      inputWithPicker.showPicker();
      return;
    }
    el.focus();
    el.click();
  }
  const orderSummary = $derived({
    totalCreatedCount: totalOrders,
    totalCreatedAmount: totalOrdersAmount,
    totalPaidAmount: totalPaymentsAmount,
    totalUnpaidAmount: totalOrdersAmount - totalPaymentsAmount,
  });

  function openCancelModal(order: OrderSummary, event: Event) {
    if (subscriptionLocked) return;
    event.stopPropagation();
    cancelPartialRefundChoice = "balance";
    orderToCancel = order;
    showCancelModal = true;
  }

  function totalPaidOnOrder(orderId: string): number {
    let n = 0;
    for (const p of payments) {
      if (p.order_id !== orderId) continue;
      const raw = p.amount;
      const amt =
        typeof raw === "number"
          ? raw
          : Number(String(raw).replace(/[^0-9.-]/g, ""));
      if (Number.isFinite(amt)) n += amt;
    }
    return n;
  }

  function closeCancelModal(force?: boolean) {
    if (force !== true && cancelSubmitting) return;
    showCancelModal = false;
    orderToCancel = null;
  }

  async function confirmCancelOrder() {
    if (!orderToCancel || cancelSubmitting) return;

    cancelSubmitting = true;
    try {
      const formData = new FormData();
      formData.append("orderId", orderToCancel.id);
      const st = String(orderToCancel.status ?? "")
        .trim()
        .toLowerCase();
      if (st === "partially_paid") {
        formData.append("partialCancelRefund", cancelPartialRefundChoice);
      }

      const response = await fetch("?/cancelOrder", {
        method: "POST",
        body: formData,
      });

      const result = deserialize(await response.text());
      const payload =
        result.type === "success" && "data" in result
          ? (result.data as { success?: boolean; message?: string } | undefined)
          : undefined;

      if (result.type === "success" && payload?.success) {
        const id = orderToCancel.id;
        orders = orders.map((o: OrderSummary) =>
          o.id === id ? { ...o, status: "cancelled" } : o,
        );
        showToast(payload.message ?? "Order cancelled successfully", "success");
        successMessage = "";
        errorMessage = "";
        closeCancelModal(true);
      } else {
        const msg = payload?.message ?? "Could not cancel order";
        errorMessage = msg;
        successMessage = "";
        showToast(msg, "error");
      }
    } catch {
      errorMessage = "Failed to cancel order. Please try again.";
      successMessage = "";
      showToast("Failed to cancel order. Please try again.", "error");
    } finally {
      cancelSubmitting = false;
    }
  }

  function switchTab(tab: "active" | "archived") {
    if (tab === activeTab) return;
    activeTab = tab;
    tablePage = 1;
    const params = allParamsFromState();
    const qs = params.toString();
    goto(qs ? `?${qs}` : "?", { replaceState: true, keepFocus: true });
  }

  function openArchiveModal(order: OrderSummary, e?: Event) {
    if (subscriptionLocked) return;
    e?.stopPropagation();
    orderToArchive = order;
    archiveActionError = "";
    showArchiveModal = true;
  }

  function closeArchiveModal(force = false) {
    if (!force && archiveActionPending) return;
    showArchiveModal = false;
    orderToArchive = null;
    archiveActionError = "";
  }

  async function confirmArchive() {
    if (!orderToArchive || archiveActionPending) return;
    archiveActionPending = true;
    archiveActionError = "";
    try {
      const formData = new FormData();
      formData.append("orderId", orderToArchive.id);
      const response = await fetch("?/archiveOrder", {
        method: "POST",
        body: formData,
      });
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
        archiveActionError = t.message;
      }
    } catch {
      archiveActionError = "Failed to archive order. Please try again.";
    } finally {
      archiveActionPending = false;
    }
  }

  function openRestoreModal(order: OrderSummary, e?: Event) {
    if (subscriptionLocked) return;
    e?.stopPropagation();
    orderToRestore = order;
    archiveActionError = "";
    showRestoreModal = true;
  }

  function closeRestoreModal(force = false) {
    if (!force && archiveActionPending) return;
    showRestoreModal = false;
    orderToRestore = null;
    archiveActionError = "";
  }

  async function confirmRestore() {
    if (!orderToRestore || archiveActionPending) return;
    archiveActionPending = true;
    archiveActionError = "";
    try {
      const formData = new FormData();
      formData.append("orderId", orderToRestore.id);
      const response = await fetch("?/restoreOrder", {
        method: "POST",
        body: formData,
      });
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
        archiveActionError = t.message;
      }
    } catch {
      archiveActionError = "Failed to restore order. Please try again.";
    } finally {
      archiveActionPending = false;
    }
  }
</script>

<section class={mc.pageHeader}>
  <div>
    <h1 class={mc.pageTitle}>Orders</h1>
    <p class={mc.pageSubtitle}>Click a row to view full order details.</p>
  </div>
  <button
    type="button"
    class={mc.primaryBtn}
    onclick={openCreateModal}
    disabled={subscriptionLocked}
    title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
  >
    Create Order
  </button>
</section>


<div
  class="mb-4 inline-flex gap-1 rounded-lg border border-[#e6eaed] bg-white p-1 shadow-sm dark:border-white/10 dark:bg-[#0f172a] dark:shadow-none"
  role="tablist"
  aria-label="Orders"
>
  <button
    type="button"
    role="tab"
    class="orders-tab {activeTab === 'active' ? 'orders-tab-active' : ''}"
    aria-selected={activeTab === "active"}
    onclick={() => switchTab("active")}
  >
    Active
  </button>
  <button
    type="button"
    role="tab"
    class="orders-tab {activeTab === 'archived' ? 'orders-tab-active' : ''}"
    aria-selected={activeTab === "archived"}
    onclick={() => switchTab("archived")}
  >
    Archived
  </button>
</div>

<section class={mc.filterSection} aria-label="Filter orders">
  <label>
    <span class={mc.filterLabel}>Date range</span>
    <select class={mc.filterSelect} bind:value={dateRangePreset}>
      <option value="all">All time</option>
      <option value="today">Today</option>
      <option value="last7">Last 7 days</option>
      <option value="last30">Last 30 days</option>
      <option value="custom">Custom range</option>
    </select>
  </label>

  {#if dateRangePreset === "custom"}
    <label>
      <span class={mc.filterLabel}>From</span>
      <input
        class="{mc.filterDate} cursor-pointer"
        type="date"
        bind:value={customDateFrom}
        bind:this={customDateFromInputEl}
        onclick={() => openDatePicker(customDateFromInputEl)}
        onfocus={() => openDatePicker(customDateFromInputEl)}
      />
    </label>
    <label>
      <span class={mc.filterLabel}>To</span>
      <input
        class="{mc.filterDate} cursor-pointer"
        type="date"
        bind:value={customDateTo}
        bind:this={customDateToInputEl}
        onclick={() => openDatePicker(customDateToInputEl)}
        onfocus={() => openDatePicker(customDateToInputEl)}
      />
    </label>
  {/if}

  <label>
    <span class={mc.filterLabel}>Customer</span>
    <select class={mc.filterSelect} bind:value={customerFilterName}>
      <option value="">All customers</option>
      {#each customerFilterOptions as customerName}
        <option value={customerName}>{customerName}</option>
      {/each}
    </select>
  </label>

  {#if typeFilterOptions.length > 0}
    <label>
      <span class={mc.filterLabel}>Type</span>
      <select
        class={mc.filterSelect}
        bind:value={typeFilter}
        onchange={() => (tablePage = 1)}
      >
        <option value="all">All types</option>
        {#each typeFilterOptions as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
    </label>
  {/if}
</section>

<section class={mc.summaryGrid} aria-label="Orders summary">
  <SummaryMetricCard
    value={`${formatMoney(orderSummary.totalCreatedAmount)} (${orderSummary.totalCreatedCount.toLocaleString()} ${orderSummary.totalCreatedCount === 1 ? "order" : "orders"})`}
    label="Total orders created"
    icon="three"
  />
  <SummaryMetricCard
    value={formatMoney(orderSummary.totalPaidAmount)}
    label="Total amount paid"
    icon="five"
  />
  <SummaryMetricCard
    value={formatMoney(
      orderSummary.totalUnpaidAmount < 0
        ? Math.abs(orderSummary.totalUnpaidAmount)
        : orderSummary.totalUnpaidAmount,
    )}
    label={orderSummary.totalUnpaidAmount < 0
      ? "Total amount overpaid"
      : "Total amount unpaid"}
    icon="eight"
  />
</section>

{#if errorMessage}
  <div class={mc.alertError}>
    <p>{errorMessage}</p>
  </div>
{/if}

{#if successMessage}
  <div class={mc.alertSuccess}>
    <p>{successMessage}</p>
  </div>
{/if}

{#if showCreateModal}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !createSubmitting && closeCreateModal()}
    onkeydown={(e) =>
      !createSubmitting &&
      (e.key === "Enter" || e.key === " ") &&
      closeCreateModal()}
  ></div>
  <dialog
    open
    class="modal modal-wide"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => createSubmitting && e.preventDefault()}
    onkeydown={(e) => {
      if (e.key === "Escape" && createSubmitting) {
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        closeCreateModal();
      }
    }}
  >
    <header>
      <h2>Create Order</h2>
      <button
        class="icon"
        aria-label="Close"
        onclick={() => closeCreateModal()}
        disabled={createSubmitting}>✕</button
      >
    </header>
    <div class="modal-body" data-create-order-scroll>
    
      {#if createError}
        <p class="inline-error">{createError}</p>
      {/if}

      {#if !data.companyId}
        <p class="inline-error muted-strong">
          Your account has no branch or company linked, so customers cannot be
          loaded. Contact an administrator.
        </p>
      {:else if customers.length === 0}
        <p class="muted-strong">
          No customers yet for your company. Use &ldquo;Add New Customer&rdquo;
          below.
        </p>
      {/if}

      <label class="block-label">
        <span>Select Customer</span>
        <SearchSelect
          bind:value={selectedCustomerId}
          bind:selected={selectedCustomer}
          companyId={data.companyId ?? ''}
          branchId={data.merchantBranchId ?? ''}
          endpoint="/api/customers/search"
          placeholder="Choose a customer"
          required
          disabled={!data.companyId || createSubmitting}
          itemLabel={customerOptionLabel}
        />
      </label>

      <button
        type="button"
        class="linkish"
        onclick={openAddCustomerModal}
        disabled={!data.companyId || createSubmitting || subscriptionLocked}
        title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
      >
        + Add New Customer
      </button>

      <h3 class="section-title">Products</h3>
      <div class="lines">
        {#each orderLines as row (row.rowId)}
          <div class="line-block">
            <div
              class="line-row"
              class:line-invalid={row.productId !== "" &&
                (!!lineQuantityError(row) || !!lineUnitPriceError(row))}
            >
              <div class="grow">
                <span class="sr-only">Product</span>
                <SearchSelect
                  value={row.productId}
                  onselect={(productId: string, product: any) => {
                    selectedProducts = new Map(selectedProducts).set(productId, product as ProductRow);
                    const qty = Number(row.quantity);
                    const price =
                      Number.isFinite(qty) && qty >= 1
                        ? fifoWeightedUnitPrice(productId, qty)
                        : defaultUnitPriceForProduct(productId);
                    orderLines = orderLines.map((r) =>
                      r.rowId === row.rowId ? { ...r, productId, unitPrice: price } : r,
                    );
                  }}
                  companyId={data.companyId ?? ''}
                  branchId={data.merchantBranchId ?? ''}
                  placeholder="Search products..."
                  disabled={createSubmitting}
                  itemLabel={(p: any) => {
                    const label = buildProductLabel(p as ProductRecord);
                    const positive = (p.stocks ?? []).filter((s: any) => Number(s.quantity) > 0);
                    const avail = positive.reduce((sum: number, s: any) => sum + Number(s.quantity), 0);
                    const unit = (p as ProductRow).default_unit?.trim();
                    const qtyHint = unit ? `${avail} ${unit} avail` : `${avail} avail`;
                    const batchHint = positive.length === 1 ? "1 batch" : `${positive.length} batches`;
                    return `${label} (${qtyHint}, from ${batchHint})`;
                  }}
                />
              </div>
              <label class="qty">
                <span class="sr-only">Quantity</span>
                <input
                  type="number"
                  min="1"
                  bind:value={row.quantity}
                  disabled={createSubmitting}
                  onwheel={(e) => e.currentTarget.blur()}
                  oninput={() => {
                    const q = Number(row.quantity);
                    if (Number.isFinite(q) && q >= 1) {
                      row.unitPrice = fifoWeightedUnitPrice(row.productId, q);
                    }
                    orderLines = [...orderLines];
                  }}
                />
              </label>
              <div
                class="unit-readonly"
                title="Unit comes from the selected product"
              >
                <span class="unit-label">Unit</span>
                <span class="unit-value">{lineProductUnitLabel(row)}</span>
              </div>
              <label class="line-price">
                <span class="sr-only">Unit price (ETB)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Price"
                  title="Unit selling price for this order (editable)"
                  bind:value={row.unitPrice}
                  onwheel={(e) => e.currentTarget.blur()}
                  oninput={() => {
                    orderLines = [...orderLines];
                  }}
                  disabled={!row.productId || createSubmitting}
                />
              </label>
              <button
                type="button"
                class="{mc.actionBtnDanger} line-rm"
                aria-label="Remove this product from the order"
                title="Remove this product from the order"
                disabled={createSubmitting}
                onclick={() => removeOrderLine(row.rowId)}
              >
                <Trash2 size={14} strokeWidth={2} />
              </button>
              {#if lineQuantityError(row)}
                <p class="line-err">{lineQuantityError(row)}</p>
              {:else if lineUnitPriceError(row)}
                <p class="line-err">{lineUnitPriceError(row)}</p>
              {/if}
            </div>
            {#if row.productId}
              {@const preview = lineFifoPreview(row)}
              {@const product = getProduct(row.productId)}
              {#if preview && preview.slices.length > 0}
                <div class="fifo-preview">
                  <p class="fifo-preview-title">FIFO batch allocation (preview)</p>
                  <table class="fifo-preview-table">
                    <thead>
                      <tr>
                        <th>Batch #</th>
                        <th>Qty taken</th>
                        <th>Sell price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {#each preview.slices as slice (slice.stock_id)}
                        <tr>
                          <td>{slice.batch_number?.trim() || "—"}</td>
                          <td>{slice.quantity}</td>
                          <td>{formatMoney(slice.selling_price)}</td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                  {#if preview.remaining > 0}
                    <p class="fifo-preview-warn">
                      Short by {preview.remaining}
                      {product?.default_unit?.trim() || "units"} — reduce quantity or
                      restock.
                    </p>
                  {/if}
                </div>
              {/if}
              {#if row.unitPrice > 0 && row.quantity > 0}
                <p class="line-total">
                  Line total: <strong>{formatMoney(lineTotal(row))}</strong>
                  {#if product && resolveProductFactor(product) !== 1}
                    <span class="line-total-factor">
                      (× factor {resolveProductFactor(product)})
                    </span>
                  {/if}
                </p>
              {/if}
            {/if}
          </div>
        {/each}
      </div>

      <div class="line-actions">
        <button
          type="button"
          class={mc.tableBtn}
          onclick={addOrderLine}
          disabled={!canAddLine || createSubmitting}
        >
          + Add line
        </button>
      </div>
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={() => closeCreateModal()}
        disabled={createSubmitting}>Cancel</button
      >
      <button
        type="button"
        class="primary"
        disabled={createModalHasErrors || createSubmitting}
        onclick={submitCreateOrders}
      >
        {createSubmitting ? "Creating…" : "Create Order"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showAddCustomerModal}
  <div
    class="modal-overlay overlay-nested"
    role="button"
    tabindex="0"
    onclick={() => !addCustomerSubmitting && closeAddCustomerModal()}
    onkeydown={(e) =>
      !addCustomerSubmitting &&
      (e.key === "Enter" || e.key === " ") &&
      closeAddCustomerModal()}
  ></div>
  <dialog
    open
    class="modal modal-nested"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => addCustomerSubmitting && e.preventDefault()}
  >
    <header>
      <h2>New Customer</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={addCustomerSubmitting}
        onclick={() => closeAddCustomerModal()}>✕</button
      >
    </header>
    <div class="modal-body">
      {#if addCustomerError}
        <p class="inline-error">{addCustomerError}</p>
      {/if}
      <!-- One walk-in customer per branch: offered until the branch has one, then regular
           customers can be traced back to it. -->
      {#if !branchWalkIn}
        <WalkInCheckbox
          bind:checked={() => newIsWalkIn, setNewIsWalkIn}
          label={$_("newCustomerIsWalkIn")}
          hint={$_("newCustomerIsWalkInHint")}
          disabled={addCustomerSubmitting}
        />
      {:else}
        <WalkInCheckbox
          bind:checked={newCameAsWalkIn}
          label={$_("newCustomerCameAsWalkIn")}
          hint={$_("newCustomerCameAsWalkInHint")}
          disabled={addCustomerSubmitting}
        />
      {/if}
      <div class="grid-compact">
        <label>
          <span>{newIsWalkIn ? "Name" : "First name"}</span>
          <input
            type="text"
            bind:value={newFirstName}
            required
            disabled={addCustomerSubmitting}
          />
        </label>
        <label>
          <span>Last name{newIsWalkIn ? " (optional)" : ""}</span>
          <input
            type="text"
            bind:value={newLastName}
            required={!newIsWalkIn}
            disabled={addCustomerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Address</span>
          <input
            type="text"
            bind:value={newAddress}
            disabled={addCustomerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Phone{newIsWalkIn ? " (optional)" : ""}</span>
          <input
            type="tel"
            bind:value={newPhone}
            required={!newIsWalkIn}
            disabled={addCustomerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Preferred language</span>
          <select
            bind:value={newPreferredLanguage}
            disabled={addCustomerSubmitting}
          >
            {#each CUSTOMER_LANGUAGE_OPTIONS as option}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
        </label>
      </div>
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={() => closeAddCustomerModal()}
        disabled={addCustomerSubmitting}>Cancel</button
      >
      <button
        type="button"
        class="primary"
        disabled={addCustomerSubmitting ||
          !newFirstName.trim() ||
          (!newIsWalkIn && (!newLastName.trim() || !newPhone.trim()))}
        onclick={submitAddCustomer}
      >
        {addCustomerSubmitting ? "Saving…" : "Save"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showCancelModal && orderToCancel}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !cancelSubmitting && closeCancelModal()}
    onkeydown={(e) =>
      !cancelSubmitting &&
      (e.key === "Enter" || e.key === " ") &&
      closeCancelModal()}
  ></div>
  <dialog
    open
    class="modal"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => cancelSubmitting && e.preventDefault()}
  >
    <header>
      <h2>Cancel order</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={cancelSubmitting}
        onclick={() => closeCancelModal()}>✕</button
      >
    </header>
    <div class="modal-content">
      <p>Are you sure you want this order to be cancelled?</p>
      <div class="order-details">
        <p><strong>Customer:</strong> {orderToCancel.customer_name}</p>
        <p><strong>Phone:</strong> {orderToCancel.customer_phone}</p>
        <p>
          <strong>Quantity:</strong>
          {orderQtyCell(orderToCancel)}
        </p>
        <p>
          <strong>Total Amount:</strong>
          {formatMoney(orderToCancel.total_amount)}
        </p>
        <p><strong>Status:</strong> {orderToCancel.status}</p>
      </div>
      <p class="warning">
        Stock quantities for all order items will be restored. The order will
        stay on record as cancelled.
      </p>
      {#if String(orderToCancel.status ?? "")
        .trim()
        .toLowerCase() === "partially_paid"}
        {@const paidHint = totalPaidOnOrder(orderToCancel.id)}
        <fieldset class="cancel-refund-fieldset">
          <legend class="cancel-refund-legend">Partial payments recorded</legend
          >
          {#if paidHint > 0}
            <p class="cancel-refund-paid-hint muted-strong">
              Payments on file for this order: {formatMoney(paidHint)} (cash / bank).
              Choose how you settled with the customer.
            </p>
          {:else}
            <p class="cancel-refund-paid-hint muted-strong">
              Choose how partial payments should affect the customer ledger
              after cancellation.
            </p>
          {/if}
          <label class="cancel-refund-option">
            <input
              type="radio"
              name="partialCancelRefund"
              value="balance"
              bind:group={cancelPartialRefundChoice}
              disabled={cancelSubmitting}
            />
            <span>
              <strong>Refund to customer balance</strong>
              <span class="cancel-refund-detail"
                >Leave the paid amount as credit on their account (current
                behaviour).</span
              >
            </span>
          </label>
          <label class="cancel-refund-option">
            <input
              type="radio"
              name="partialCancelRefund"
              value="cash"
              bind:group={cancelPartialRefundChoice}
              disabled={cancelSubmitting}
            />
            <span>
              <strong>Refund in cash</strong>
              <span class="cancel-refund-detail"
                >You returned cash/bank takings outside the system — those
                payment lines are cleared from the ledger. Amounts that were
                only moved from customer balance are unchanged.</span
              >
            </span>
          </label>
        </fieldset>
      {/if}
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={() => closeCancelModal()}
        disabled={cancelSubmitting}>Back</button
      >
      <button
        type="button"
        class="danger"
        onclick={confirmCancelOrder}
        disabled={cancelSubmitting}
        >{cancelSubmitting ? "Cancelling…" : "Confirm cancel"}</button
      >
    </footer>
  </dialog>
{/if}


<section class={mc.tableSection}>
  <div class="overflow-x-auto">
    <table class={mc.table}>
      <thead>
        <tr>
          <th class={mc.colNumHead}>#</th>
          <th class={mc.th}
            ><TableSortHeader
              label="Date"
              onclick={() => cycleSort("date")}
              ascActive={isSortActive("date", "asc")}
              descActive={isSortActive("date", "desc")}
            /></th
          >
          <th class={mc.th}
            ><TableSortHeader
              label="Product"
              onclick={() => cycleSort("stock")}
              ascActive={isSortActive("stock", "asc")}
              descActive={isSortActive("stock", "desc")}
            /></th
          >
          <th class={mc.th}
            ><TableSortHeader
              label="Customer"
              onclick={() => cycleSort("customer")}
              ascActive={isSortActive("customer", "asc")}
              descActive={isSortActive("customer", "desc")}
            /></th
          >
          <th class={mc.thCenter}
            ><TableSortHeader
              label="Quantity"
              align="center"
              onclick={() => cycleSort("quantity")}
              ascActive={isSortActive("quantity", "asc")}
              descActive={isSortActive("quantity", "desc")}
            /></th
          >
          <th class={mc.th}
            ><TableSortHeader
              label="Status"
              onclick={() => cycleSort("status")}
              ascActive={isSortActive("status", "asc")}
              descActive={isSortActive("status", "desc")}
            /></th
          >
          <th class={mc.th}
            ><TableSortHeader
              label="Total amount"
              onclick={() => cycleSort("total")}
              ascActive={isSortActive("total", "asc")}
              descActive={isSortActive("total", "desc")}
            /></th
          >
          <th class={mc.thCenter}>Actions</th>
        </tr>
      </thead>
      <tbody>
       {#if navigating.to}
          <TableLoading rows={1} cols={8} />
        {:else}
        {#each orders as o, i}
          <tr
            class={mc.rowClickable}
            onclick={() => goto(`/orders/${o.id}`)}
            tabindex="0"
            role="button"
          >
            <td class={mc.colNum}>{i + 1}</td>
            <td class="{mc.td} whitespace-nowrap tabular-nums text-gray-500"
              >{formatOrderDate(o.created_at)}</td
            >
            <td class={mc.td}>
              {productNameBase(orderStockName(o))}
              {#if productNameMore(orderStockName(o))}
                <span class="font-semibold text-[#4DA0E6]">
                  {productNameMore(orderStockName(o))}</span
                >
              {/if}
            </td>
            <td class={mc.td}>{o.customer_name}</td>
            <td class="{mc.tdCenter} whitespace-nowrap">{orderQtyCell(o)}</td>
            <td class={mc.td}
              ><span class={statusChipClass(o.status)}>{o.status}</span></td
            >
            <td class="{mc.td} font-semibold">{formatMoney(o.total_amount)}</td>
            <td class={mc.tdCenter}>
              {#if activeTab === "archived"}
                <button
                  type="button"
                  class="rounded-md border border-gray-300 px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
                  onclick={(e) => openRestoreModal(o, e)}
                  disabled={subscriptionLocked}
                  aria-label="Restore order"
                  title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : "Restore order"}
                >
                  <ArchiveRestore size={14} strokeWidth={2} class="inline -mt-0.5" />
                  Restore
                </button>
              {:else}
                {#if o.status !== "cancelled" && o.status !== "paid"}
                  <button
                    type="button"
                    class="rounded-md border border-gray-300 px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
                    onclick={(e) => openCancelModal(o, e)}
                    disabled={subscriptionLocked}
                    aria-label="Cancel order"
                    title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : "Cancel order"}
                  >
                    Cancel
                  </button>
                {/if}
                <button
                  type="button"
                  class={mc.actionBtnDanger}
                  onclick={(e) => openArchiveModal(o, e)}
                  disabled={subscriptionLocked}
                  aria-label="Archive order"
                  title={subscriptionLocked ? SUBSCRIPTION_BLOCKED_MESSAGE : "Archive order"}
                >
                  <Trash2 size={14} strokeWidth={2} />
                </button>
              {/if}
            </td>
          </tr>
        {/each}
        {#if orders.length === 0}
          <tr>
            <td colspan="8" class={mc.emptyCell}>
              {#if activeTab === "archived"}
                No archived orders.
              {:else}
                No orders found. {data.orders.length > 0
                  ? "Try adjusting your filters."
                  : "Create your first order to get started."}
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
    total={totalOrders}
  />
</section>

{#if showArchiveModal && orderToArchive}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !archiveActionPending && closeArchiveModal()}
    onkeydown={(e) =>
      !archiveActionPending && (e.key === "Enter" || e.key === " ") && closeArchiveModal()}
  ></div>
  <dialog
    open
    class="modal modal-nested"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => archiveActionPending && e.preventDefault()}
  >
    <header>
      <h2>Archive order</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={archiveActionPending}
        onclick={() => closeArchiveModal()}>✕</button
      >
    </header>
    <div class="modal-body">
      <p>
        Move this order to the archive? It will be hidden from the active orders
        list with its items.
      </p>
      <p class="archive-detail">
        {orderToArchive.customer_name?.trim() ||
          `Order ${orderToArchive.id.slice(0, 8)}…`}{" "}
        — {formatMoney(orderToArchive.total_amount)}
      </p>
      {#if archiveActionError}
        <p class="modal-error">{archiveActionError}</p>
      {/if}
    </div>
    <footer>
      <button
        type="button"
        class="ghost"
        onclick={() => closeArchiveModal()}
        disabled={archiveActionPending}>
        Cancel
      </button>
      <button
        type="button"
        class="primary"
        onclick={confirmArchive}
        disabled={archiveActionPending}>
        {archiveActionPending ? "Archiving…" : "Archive"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showRestoreModal && orderToRestore}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={() => !archiveActionPending && closeRestoreModal()}
    onkeydown={(e) =>
      !archiveActionPending && (e.key === "Enter" || e.key === " ") && closeRestoreModal()}
  ></div>
  <dialog
    open
    class="modal modal-nested"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => archiveActionPending && e.preventDefault()}
  >
    <header>
      <h2>Restore order</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={archiveActionPending}
        onclick={() => closeRestoreModal()}>✕</button
      >
    </header>
    <div class="modal-body">
      <p>
        Restore this order? It will be returned to the active orders list with
        its items.
      </p>
      <p class="archive-detail">
        {orderToRestore.customer_name?.trim() ||
          `Order ${orderToRestore.id.slice(0, 8)}…`}{" "}
        — {formatMoney(orderToRestore.total_amount)}
      </p>
      {#if archiveActionError}
        <p class="modal-error">{archiveActionError}</p>
      {/if}
    </div>
    <footer>
      <button
        type="button"
        class="ghost"
        onclick={() => closeRestoreModal()}
        disabled={archiveActionPending}>
        Cancel
      </button>
      <button
        type="button"
        class="primary"
        onclick={confirmRestore}
        disabled={archiveActionPending}>
        {archiveActionPending ? "Restoring…" : "Restore"}
      </button>
    </footer>
  </dialog>
{/if}

<style>
  .orders-tab {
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

  .orders-tab:hover:not(.orders-tab-active) {
    background: #f8fafc;
    color: #334155;
  }

  .orders-tab-active {
    background: #4da0e6;
    color: #ffffff;
  }

  :global(.dark) .orders-tab-active {
    background: #4da0e6;
  }

  .archive-detail {
    font-size: 0.8125rem;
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

  /* Modal */
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(2, 6, 23, 0.6);
    backdrop-filter: blur(2px);
    z-index: 30;
  }
  .overlay-nested {
    z-index: 50;
  }
  .modal {
    position: fixed;
    inset: 0;
    margin: auto;
    max-width: 720px;
    width: calc(100% - 2rem);
    max-height: min(90vh, 900px);
    background: color-mix(in oklab, var(--surface), black 2%);
    border: 1px solid color-mix(in oklab, var(--surface-2), white 10%);
    border-radius: 0.9rem;
    padding: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
  }
  .modal-wide {
    max-width: min(920px, 100vw - 2rem);
  }
  .modal-nested {
    z-index: 60;
    max-width: 420px;
    max-height: 85vh;
  }
  .modal header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1rem;
    border-bottom: 1px solid color-mix(in oklab, var(--surface-2), white 10%);
    flex-shrink: 0;
  }
  .modal h2 {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 600;
    color: #f8fafc;
  }
  .modal .icon {
    background: transparent;
    border: none;
    color: #94a3b8;
    font-size: 1.1rem;
    cursor: pointer;
  }
  .modal-body {
    padding: 1rem;
    overflow: auto;
    color: #e5e7eb;
  }
  .modal-content {
    padding: 1rem;
    color: white;
  }
  .block-label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin: 0.5rem 0 0.25rem;
    font-size: 0.9rem;
    font-weight: 600;
    color: #cbd5e1;
  }
  .native-select {
    background: color-mix(in oklab, var(--surface-2), white 2%);
    color: #e5e7eb;
    border: 1px solid color-mix(in oklab, var(--surface-2), white 12%);
    border-radius: 0.6rem;
    padding: 0.55rem 0.7rem;
    cursor: pointer;
  }
  .native-select.full {
    width: 100%;
  }

  .linkish {
    margin: 0.25rem 0 1rem;
    background: none;
    border: none;
    color: var(--brand, #60a5fa);
    cursor: pointer;
    font-weight: 600;
    font-size: 0.9rem;
    padding: 0;
    text-align: left;
  }
  .linkish:hover {
    text-decoration: underline;
  }
  .linkish:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    text-decoration: none;
  }
  .section-title {
    margin: 0 0 0.5rem;
    font-size: 1rem;
    color: #111827;
  }
  .lines {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .line-block {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .line-row {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    grid-template-areas:
      "stock stock stock"
      "qty price remove"
      "unit unit unit";
    gap: 0.5rem;
    align-items: start;
    padding: 0.5rem;
    border-radius: 0.5rem;
    border: 1px solid #e6eaed;
    background: #f9fafb;
  }
  @media (min-width: 600px) {
    .line-row {
      grid-template-columns: 1fr 5.5rem 7rem 6.75rem 2.25rem;
      grid-template-areas: "stock qty unit price remove";
      align-items: end;
    }
  }
  .line-row.line-invalid {
    border-color: #f87171;
    box-shadow: 0 0 0 1px color-mix(in oklab, #ef4444, transparent 40%);
  }
  .line-row .grow {
    grid-area: stock;
    min-width: 0;
  }
  .line-row .qty {
    grid-area: qty;
    min-width: 0;
  }
  .line-row .unit-readonly {
    grid-area: unit;
  }
  .line-row .line-price {
    grid-area: price;
    min-width: 0;
  }
  .line-row .line-rm {
    grid-area: remove;
    align-self: center;
  }
  .line-row .qty input,
  .line-row .line-price input {
    width: 100%;
    height: 2rem;
    padding: 0.25rem 0.45rem;
    border-radius: 0.5rem;
    border: 1px solid #e6eaed;
    background: #ffffff;
    color: #111827;
  }
  .line-row .line-price input:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .line-row .unit-readonly {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.3rem;
    height: 2rem;
    padding: 0 0.5rem;
    border-radius: 0.5rem;
    border: 1px solid #e6eaed;
    background: #eef1f4;
    white-space: nowrap;
  }
  .line-row .unit-label {
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #6b7280;
  }
  .line-row .unit-value {
    font-size: 0.88rem;
    font-weight: 600;
    color: #111827;
    line-height: 1;
  }
  .line-row .line-err {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 0.8rem;
    color: #fca5a5;
  }
  .line-actions {
    margin-top: 0.75rem;
  }
  .fifo-preview {
    padding: 0.5rem 0.65rem;
    border-radius: 0.5rem;
    border: 1px solid #e6eaed;
    background: #ffffff;
  }
  .fifo-preview-title {
    margin: 0 0 0.4rem;
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #6b7280;
  }
  .fifo-preview-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.82rem;
  }
  .fifo-preview-table th,
  .fifo-preview-table td {
    padding: 0.3rem 0.45rem;
    text-align: left;
    border-bottom: 1px solid #eef1f4;
  }
  .fifo-preview-table th {
    font-weight: 600;
    color: #6b7280;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .fifo-preview-table td {
    color: #111827;
  }
  .fifo-preview-warn {
    margin: 0.45rem 0 0;
    font-size: 0.8rem;
    color: #dc2626;
    font-weight: 600;
  }
  .line-total {
    margin: 0;
    font-size: 0.85rem;
    color: #374151;
  }
  .line-total-factor {
    font-size: 0.78rem;
    color: #6b7280;
    font-weight: 400;
  }
  .grid-compact {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.65rem;
  }
  .grid-compact .full-row {
    grid-column: 1 / -1;
  }
  .grid-compact label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.85rem;
    color: #cbd5e1;
  }
  .grid-compact input {
    padding: 0.5rem 0.6rem;
    border-radius: 0.5rem;
    border: 1px solid color-mix(in oklab, var(--surface-2), white 12%);
    background: color-mix(in oklab, var(--surface-2), white 2%);
    color: #e5e7eb;
  }
  .inline-error {
    color: #fca5a5;
    font-size: 0.9rem;
    margin: 0 0 0.75rem;
  }
  .muted-strong {
    color: #cbd5e1;
    font-size: 0.9rem;
    margin: 0 0 0.75rem;
    line-height: 1.4;
  }
  .inline-error.muted-strong {
    color: #fca5a5;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
  }
  .order-details {
    background: #f9fafb;
    border: 1px solid #e6eaed;
    border-radius: 0.5rem;
    padding: 0.75rem;
    margin: 0.75rem 0;
  }
  .order-details p {
    margin: 0.25rem 0;
    font-size: 0.9rem;
    color: #374151;
  }
  .warning {
    color: #ef4444;
    font-weight: 600;
    font-size: 0.9rem;
    margin: 0.75rem 0 0;
  }
  .cancel-refund-fieldset {
    margin: 1rem 0 0;
    padding: 0.85rem 0.95rem;
    border-radius: 0.65rem;
    border: 1px solid #e6eaed;
    background: #f9fafb;
  }
  .cancel-refund-legend {
    padding: 0 0.35rem;
    font-size: 0.82rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #94a3b8;
  }
  .cancel-refund-paid-hint {
    margin: 0 0 0.65rem;
  }
  .cancel-refund-option {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    margin: 0.55rem 0 0;
    cursor: pointer;
    font-size: 0.92rem;
    color: #e2e8f0;
    line-height: 1.35;
  }
  .cancel-refund-option input {
    margin-top: 0.2rem;
    flex-shrink: 0;
    accent-color: var(--brand, #3b82f6);
  }
  .cancel-refund-option strong {
    display: block;
    font-weight: 700;
    margin-bottom: 0.15rem;
  }
  .cancel-refund-detail {
    display: block;
    font-size: 0.82rem;
    font-weight: 400;
    color: #94a3b8;
    line-height: 1.4;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    padding: 1rem;
    border-top: 1px solid color-mix(in oklab, var(--surface-2), white 10%);
    flex-shrink: 0;
  }
  .danger {
    appearance: none;
    background: #ef4444;
    color: white;
    border: 1px solid #dc2626;
    padding: 0.5rem 0.9rem;
    border-radius: 0.6rem;
    cursor: pointer;
    font-weight: 600;
  }
  .danger:hover {
    background: #dc2626;
  }

  /* Dark mode (dashboard): restore light text on the dark modal surfaces */
  :global(html.dark) .order-details {
    background: #0b1220;
    border-color: rgba(255, 255, 255, 0.1);
  }
  :global(html.dark) .order-details p {
    color: #e5e7eb;
  }
  :global(html.dark) .cancel-refund-fieldset {
    background: #0b1220;
    border-color: rgba(255, 255, 255, 0.1);
  }
  :global(html.dark) .line-row {
    background: rgba(255, 255, 255, 0.04);
    border-color: rgba(255, 255, 255, 0.1);
  }
  :global(html.dark) .line-row .unit-readonly {
    background: #0b1220;
    border-color: rgba(255, 255, 255, 0.08);
  }
  :global(html.dark) .fifo-preview {
    background: rgba(255, 255, 255, 0.04);
    border-color: rgba(255, 255, 255, 0.1);
  }
  :global(html.dark) .fifo-preview-table th {
    color: #94a3b8;
  }
  :global(html.dark) .fifo-preview-table td {
    color: #e5e7eb;
    border-bottom-color: rgba(255, 255, 255, 0.08);
  }
  :global(html.dark) .line-total {
    color: #cbd5e1;
  }
  :global(html.dark) .line-total-factor {
    color: #94a3b8;
  }
  :global(html.dark) .section-title {
    color: #e2e8f0;
  }
  :global(html.dark) .line-row .qty input,
  :global(html.dark) .line-row .line-price input {
    background: #111827;
    color: #e5e7eb;
    border-color: rgba(255, 255, 255, 0.12);
  }
  :global(html.dark) .line-row .unit-label {
    color: #94a3b8;
  }
  :global(html.dark) .line-row .unit-value {
    color: #e2e8f0;
  }
</style>
