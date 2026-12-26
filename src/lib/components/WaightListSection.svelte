<script lang="ts">
  import { tick } from "svelte";
  import { browser } from "$app/environment";
  import { mc } from "$lib/merchant-styles.js";
  import { showToast } from "$lib/toast";
  import SearchSelect from "$lib/components/ui/search-select/search-select.svelte";
  import { buildProductLabel } from "$lib/inventory/productLabel";
  import {
    CUSTOMER_LANGUAGE_OPTIONS,
    DEFAULT_CUSTOMER_LANGUAGE,
  } from "$lib/customerLanguages";
  import WalkInCheckbox from "$lib/components/WalkInCheckbox.svelte";
  import { _ } from "svelte-i18n";

  type WaightListItem = {
    id: string;
    product_id: string;
    customer_id: string;
    quantity?: number | string | null;
    status?: string | null;
    is_reminder_sent?: boolean | null;
    allow_for_reminder?: boolean | null;
    created_at?: string | null;
    updated_at?: string | null;
    product?: {
      id: string;
      name?: string | null;
      is_low_stock?: boolean | null;
      default_unit?: string | null;
      product_type?: { id: string; name?: string | null } | null;
    } | null;
    customer?: {
      id: string;
      first_name?: string | null;
      last_name?: string | null;
      phone_number?: string | null;
      address?: string | null;
    } | null;
  };

  type CustomerOption = {
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    phone_number?: string | null;
    address?: string | null;
    preferred_language?: string | null;
    is_walking_customer?: boolean | null;
  };

  type Props = {
    customerId?: string;
    productId?: string;
    companyId: string;
    merchantBranchId: string;
    title?: string;
    disabled?: boolean;
  };

  let {
    customerId = "",
    productId = "",
    companyId,
    merchantBranchId,
    title = "Waitlist",
    disabled = false,
  }: Props = $props();

  let rows = $state<WaightListItem[]>([]);
  let loading = $state(true);
  let error = $state("");
  let selectedIds = $state<string[]>([]);

  let showFormModal = $state(false);
  let editing: WaightListItem | null = $state(null);
  let formSubmitting = $state(false);
  let formError = $state("");

  let formProductId = $state("");
  let formCustomerId = $state("");
  let formCustomer = $state<CustomerOption | null>(null);
  let formQuantity = $state<string>("");
  let formStatus = $state("on_waight");
  let formAllowForReminder = $state(true);
  let formIsReminderSent = $state(false);
  let quantityInputEl = $state<HTMLInputElement | null>(null);

  let showCustomerModal = $state(false);
  let newFirstName = $state("");
  let newLastName = $state("");
  let newAddress = $state("");
  let newPhone = $state("");
  let newPreferredLanguage = $state<string>(DEFAULT_CUSTOMER_LANGUAGE);
  let newIsWalkIn = $state(false);
  let newCameAsWalkIn = $state(false);
  /** The branch's walk-in customer: undefined until looked up, null when the branch has none. */
  let branchWalkIn = $state<{ id: string } | null | undefined>(undefined);
  let customerSubmitting = $state(false);
  let customerError = $state("");

  let showDeleteModal = $state(false);
  let deleting: WaightListItem | null = $state(null);
  let deleteSubmitting = $state(false);

  let sendingReminder = $state(false);
  let showReminderModal = $state(false);

  const isCustomerDetail = $derived(Boolean(customerId));
  const isProductDetail = $derived(Boolean(productId));

  function getToken(): string | null {
    return browser ? localStorage.getItem("authToken") : null;
  }

  async function api(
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
      if (!res.ok) {
        return { ok: false, error: result?.error ?? "Request failed" };
      }
      return { ok: true, data: result };
    } catch {
      return { ok: false, error: "Request failed" };
    }
  }

  async function load() {
    loading = true;
    error = "";
    const res = await api({
      action: "list",
      customerId: customerId || undefined,
      productId: productId || undefined,
      limit: 200,
      offset: 0,
    });
    if (!res.ok) {
      error = res.error ?? "Failed to load Waitlist.";
      rows = [];
    } else {
      rows = res.data?.rows ?? [];
    }
    selectedIds = [];
    loading = false;
  }

  $effect(() => {
    loading = true;
    void load();
  });

  function fullName(c: WaightListItem["customer"]) {
    const parts = [c?.first_name, c?.last_name].filter(Boolean);
    return parts.join(" ").trim() || "—";
  }

  function productLabel(p: WaightListItem["product"]): string {
    if (!p) return "—";
    if (p.name && String(p.name).trim() !== "") {
      return String(p.name).trim();
    }
    return buildProductLabel(p as any);
  }

  function productUnit(p: WaightListItem["product"]): string {
    return String(p?.default_unit ?? "").trim();
  }

  function statusLabel(status?: string | null): string {
    const s = String(status ?? "").trim().toLowerCase();
    if (s === "on_waight") return "On Waight";
    if (s === "addressed") return "Addressed";
    if (s === "rejected") return "Rejected";
    return s || "—";
  }

  function formatDate(iso?: string | null): string {
    if (!iso) return "—";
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

  const selectableRows = $derived(rows.filter((r) => r.allow_for_reminder === true));
  const allSelectableChecked = $derived(
    selectableRows.length > 0 &&
      selectableRows.every((r) => selectedIds.includes(r.id)),
  );

  function toggleSelect(id: string) {
    if (selectedIds.includes(id)) {
      selectedIds = selectedIds.filter((x) => x !== id);
    } else {
      selectedIds = [...selectedIds, id];
    }
  }

  function toggleSelectAll() {
    if (allSelectableChecked) {
      selectedIds = [];
    } else {
      selectedIds = selectableRows.map((r) => r.id);
    }
  }

  function customerOptionLabel(c: any): string {
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
    const phone = (c.phone ?? c.phone_number)?.trim() ?? "";
    const label = phone ? `${name} - ${phone}` : name || c.id;
    // Marks the walk-in customer, so it can be picked for one-off sales.
    return c.is_walking_customer ? `${label} · ${$_("walkInCustomer")}` : label;
  }

  // ---------- Add / Edit ----------
  function openAdd() {
    editing = null;
    formProductId = "";
    formCustomerId = "";
    formCustomer = null;
    formQuantity = "";
    formStatus = "on_waight";
    formAllowForReminder = true;
    formIsReminderSent = false;
    formError = "";
    showFormModal = true;
  }

  function openEdit(row: WaightListItem) {
    editing = row;
    formProductId = row.product_id;
    formCustomerId = row.customer_id;
    formCustomer = row.customer ?? null;
    formQuantity = row.quantity != null ? String(row.quantity) : "";
    formStatus = String(row.status ?? "on_waight");
    formAllowForReminder = row.allow_for_reminder !== false;
    formIsReminderSent = row.is_reminder_sent === true;
    formError = "";
    showFormModal = true;
  }

  function closeForm() {
    if (formSubmitting) return;
    showFormModal = false;
    editing = null;
  }

  // ---------- New customer (nested modal) ----------
  function openCustomerModal() {
    if (formSubmitting || customerSubmitting) return;
    newFirstName = "";
    newLastName = "";
    newAddress = "";
    newPhone = "";
    newPreferredLanguage = DEFAULT_CUSTOMER_LANGUAGE;
    newIsWalkIn = false;
    newCameAsWalkIn = false;
    customerError = "";
    showCustomerModal = true;
    void loadBranchWalkIn();
  }

  /** Which walk-in option the form offers depends on whether the branch has a walk-in customer. */
  async function loadBranchWalkIn() {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch("/api/customers", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const result = await res.json();
      branchWalkIn = result?.walkingCustomer?.id ? { id: result.walkingCustomer.id } : null;
    } catch {
      // Leave the walk-in options hidden; the server re-checks on save anyway.
    }
  }

  function setNewIsWalkIn(v: boolean) {
    newIsWalkIn = v;
    // Prefill the name; drop the prefill again if the option is turned off.
    const defaultName = $_("walkInCustomerDefaultName");
    if (v && !newFirstName.trim()) newFirstName = defaultName;
    else if (!v && newFirstName === defaultName) newFirstName = "";
  }

  function closeCustomerModal(force?: boolean) {
    if (force !== true && customerSubmitting) return;
    showCustomerModal = false;
  }

  async function submitNewCustomer() {
    if (customerSubmitting) return;
    customerError = "";
    customerSubmitting = true;
    try {
      const token = getToken();
      if (!token) throw new Error("No auth token found.");

      const res = await fetch("/api/customers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: newFirstName.trim(),
          last_name: newLastName.trim(),
          address: newAddress.trim(),
          phone_number: newPhone.trim(),
          preferred_language: newPreferredLanguage,
          is_walking_customer: newIsWalkIn,
          came_as_walking_customer: !newIsWalkIn && newCameAsWalkIn,
        }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(result?.error ?? "Could not add customer");
      }

      const created = (result?.customer ?? null) as CustomerOption | null;
      if (!created?.id) {
        throw new Error("Customer was not created");
      }

      if (created.is_walking_customer) branchWalkIn = { id: created.id };
      formCustomer = created;
      formCustomerId = created.id;
      formError = "";
      showCustomerModal = false;
      showToast(result?.message ?? "Customer added", "success");
      await tick();
      quantityInputEl?.focus();
    } catch (err) {
      customerError = err instanceof Error ? err.message : String(err);
    } finally {
      customerSubmitting = false;
    }
  }

  async function submitForm() {
    if (formSubmitting) return;
    const productIdVal = productId || formProductId;
    const customerIdVal = customerId || formCustomerId;
    if (!productIdVal || !customerIdVal) {
      formError = isCustomerDetail
        ? "Please select a product."
        : "Please select a customer.";
      return;
    }
    const quantityNum = Number(formQuantity);
    if (
      formQuantity === "" ||
      formQuantity == null ||
      !Number.isFinite(quantityNum) ||
      quantityNum <= 0
    ) {
      formError = "Quantity must be a positive number.";
      return;
    }

    formSubmitting = true;
    formError = "";

    const object: Record<string, unknown> = {
      customer_id: customerIdVal,
      product_id: productIdVal,
      quantity: quantityNum,
      status: formStatus,
      allow_for_reminder: formAllowForReminder,
      is_reminder_sent: formIsReminderSent,
    };

    try {
      if (editing) {
        const res = await api({ action: "update", id: editing.id, object });
        if (!res.ok) throw new Error(res.error ?? "Update failed");
      } else {
        const res = await api({ action: "insert", object });
        if (!res.ok) throw new Error(res.error ?? "Insert failed");
      }
      showToast(editing ? "Waitlist updated" : "Waitlist added", "success");
      showFormModal = false;
      editing = null;
      void load();
    } catch (err) {
      formError = err instanceof Error ? err.message : String(err);
    } finally {
      formSubmitting = false;
    }
  }

  // ---------- Delete ----------
  function requestDelete(row: WaightListItem) {
    deleting = row;
    showDeleteModal = true;
  }

  function closeDelete() {
    if (deleteSubmitting) return;
    showDeleteModal = false;
    deleting = null;
  }

  async function confirmDelete() {
    if (!deleting || deleteSubmitting) return;
    deleteSubmitting = true;
    try {
      const res = await api({ action: "delete", id: deleting.id });
      if (!res.ok) throw new Error(res.error ?? "Delete failed");
      showToast("Waitlist deleted", "success");
      showDeleteModal = false;
      deleting = null;
      void load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed", "error");
    } finally {
      deleteSubmitting = false;
    }
  }

  // ---------- Send reminder ----------
  function requestReminder() {
    if (selectedIds.length === 0) return;
    showReminderModal = true;
  }

  function closeReminder() {
    if (sendingReminder) return;
    showReminderModal = false;
  }

  async function confirmReminder() {
    if (sendingReminder || selectedIds.length === 0) return;
    sendingReminder = true;
    try {
      const res = await api({ action: "sendReminder", ids: selectedIds });
      if (!res.ok) throw new Error(res.error ?? "Failed to send reminder");
      showReminderModal = false;
      showToast("Reminder sent", "success");
      void load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to send reminder", "error");
    } finally {
      sendingReminder = false;
    }
  }
</script>

<section class="{mc.tableSection} mt-6">
  <div class={mc.tableToolbar}>
    <div>
      <h2 class="text-sm font-semibold text-[#1a1a1a] dark:text-gray-100">
        {title}
      </h2>
      <span class="text-sm text-gray-500 dark:text-gray-400">
        {rows.length} record{rows.length === 1 ? "" : "s"}
      </span>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if disabled}
        <p
          class="px-3 py-2 text-sm font-medium text-amber-700 dark:text-amber-400"
          role="status"
        >
          This record is archived. Adding / editing Waitlist is disabled.
        </p>
      {:else}
        {#if selectedIds.length > 0}
          <button
            type="button"
            class={mc.primaryBtn}
            onclick={requestReminder}
            disabled={sendingReminder}
          >
            Send reminder sms ({selectedIds.length})
          </button>
        {/if}
        <button type="button" class={mc.primaryBtn} onclick={openAdd}>
          Add Waitlist
        </button>
      {/if}
    </div>
  </div>

  {#if error}
    <p class="px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
  {/if}

  <div class="overflow-x-auto">
    <table class={mc.table}>
      <thead>
        <tr>
          <th class={mc.colNumHead}>
            {#if selectableRows.length > 0 && !disabled}
              <input
                type="checkbox"
                class="size-4 accent-[#4DA0E6]"
                checked={allSelectableChecked}
                onchange={toggleSelectAll}
                aria-label="Select all"
              />
            {/if}
          </th>
          {#if isCustomerDetail}
            <th class={mc.th}>Product</th>
          {:else}
            <th class={mc.th}>Customer</th>
          {/if}
          <th class={mc.thCenter}>Quantity</th>
          <th class={mc.thCenter}>Status</th>
          <th class={mc.thCenter}>Allow reminder</th>
          <th class={mc.thCenter}>Reminder sent</th>
          <th class={mc.th}>Created</th>
          <th class={mc.thCenter}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r, i}
          <tr class="hover:bg-gray-50 dark:hover:bg-white/5">
            <td class={mc.colNum}>
              {#if r.allow_for_reminder === true && !disabled}
                <input
                  type="checkbox"
                  class="size-4 accent-[#4DA0E6]"
                  checked={selectedIds.includes(r.id)}
                  onchange={() => toggleSelect(r.id)}
                  aria-label="Select for reminder"
                />
              {/if}
            </td>
            {#if isCustomerDetail}
              <td class={mc.td}>
                <span class="font-medium">{productLabel(r.product)}</span>
                {#if productUnit(r.product)}
                  <span class="text-gray-500 dark:text-gray-400"> · {productUnit(r.product)}</span>
                {/if}
              </td>
            {:else}
              <td class={mc.td}>
                <span class="font-medium">{fullName(r.customer)}</span>
                {#if r.customer?.phone_number}
                  <span
                    class="text-gray-500 dark:text-gray-400"> · {r.customer.phone_number}</span
                  >
                {/if}
              </td>
            {/if}
            <td class="{mc.tdCenter} whitespace-nowrap">{r.quantity ?? "—"}</td>
            <td class={mc.tdCenter}>
              <span class="capitalize">{statusLabel(r.status)}</span>
            </td>
            <td class={mc.tdCenter}>{r.allow_for_reminder ? "Yes" : "No"}</td>
            <td class={mc.tdCenter}>{r.is_reminder_sent ? "Yes" : "No"}</td>
            <td class="{mc.td} whitespace-nowrap">{formatDate(r.created_at)}</td>
            <td class={mc.tdCenter}>
              <div class="flex items-center justify-center gap-1.5">
                <button
                  type="button"
                  class={mc.actionBtn}
                  title="Edit"
                  disabled={disabled}
                  onclick={() => openEdit(r)}
                >
                  ✎
                </button>
                <button
                  type="button"
                  class={mc.actionBtnDanger}
                  title="Delete"
                  disabled={disabled}
                  onclick={() => requestDelete(r)}
                >
                  🗑
                </button>
              </div>
            </td>
          </tr>
        {/each}
        {#if !loading && rows.length === 0}
          <tr>
            <td colspan="8" class={mc.emptyCell}>
              No Waitlist records yet.
            </td>
          </tr>
        {/if}
      </tbody>
    </table>
  </div>
</section>

{#if showFormModal}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={closeForm}
    onkeydown={(e) => (e.key === "Enter" || e.key === " ") && closeForm()}
  ></div>
  <dialog open class="modal" onclick={(e) => e.stopPropagation()}>
    <header>
      <h2>{editing ? "Edit Waitlist" : "Add Waitlist"}</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={formSubmitting}
        onclick={closeForm}>✕</button
      >
    </header>
    <div class="modal-body">
      {#if formError}
        <p class="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          {formError}
        </p>
      {/if}

      {#if isCustomerDetail}
        <input type="hidden" name="customer_id" value={customerId} />
        <label class="block-label">
          <span>Product</span>
          <div class="contents" data-search-container>
            <SearchSelect
              bind:value={formProductId}
              selected={editing?.product ?? undefined}
              {companyId}
              branchId={merchantBranchId}
              endpoint="/api/products/search"
              placeholder="Search products..."
              required
              disabled={formSubmitting}
              itemLabel={(p: any) => {
                const label = buildProductLabel(p);
                const unit = (p as any).default_unit?.trim();
                return unit ? `${label} · ${unit}` : label;
              }}
            />
          </div>
        </label>
      {:else}
        <input type="hidden" name="product_id" value={productId} />
        <label class="block-label">
          <span>Customer</span>
          <div class="contents" data-search-container>
            <SearchSelect
              bind:value={formCustomerId}
              bind:selected={formCustomer}
              {companyId}
              branchId={merchantBranchId}
              endpoint="/api/customers/search"
              placeholder="Choose a customer"
              required
              disabled={formSubmitting}
              itemLabel={customerOptionLabel}
            />
          </div>
        </label>

        <button
          type="button"
          class="linkish"
          onclick={openCustomerModal}
          disabled={!companyId || formSubmitting || customerSubmitting}
        >
          + Add New Customer
        </button>
      {/if}

      <label class="block-label">
        <span>Quantity</span>
        <input
          class="form-input"
          type="number"
          min="0.0001"
          step="any"
          bind:this={quantityInputEl}
          bind:value={formQuantity}
          placeholder="0"
          required
          disabled={formSubmitting}
        />
      </label>

      <label class="block-label">
        <span>Status</span>
        <select class="form-select" bind:value={formStatus} disabled={formSubmitting}>
          <option value="on_waight">On Waight</option>
          <option value="addressed">Addressed</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>

      <div class="toggle-row">
        <span class="toggle-label">Allow for reminder</span>
        <button
          type="button"
          role="switch"
          aria-label="Allow for reminder"
          aria-checked={formAllowForReminder}
          class="toggle {formAllowForReminder ? 'toggle-on' : ''}"
          disabled={formSubmitting}
          onclick={() => (formAllowForReminder = !formAllowForReminder)}
        >
          <span class="toggle-knob"></span>
        </button>
      </div>

      <div class="toggle-row">
        <span class="toggle-label">Reminder sent</span>
        <button
          type="button"
          role="switch"
          aria-label="Reminder sent"
          aria-checked={formIsReminderSent}
          class="toggle {formIsReminderSent ? 'toggle-on' : ''}"
          disabled={formSubmitting}
          onclick={() => (formIsReminderSent = !formIsReminderSent)}
        >
          <span class="toggle-knob"></span>
        </button>
      </div>
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={closeForm}
        disabled={formSubmitting}
      >
        Cancel
      </button>
      <button
        type="button"
        class={mc.primaryBtn}
        onclick={submitForm}
        disabled={formSubmitting}
      >
        {formSubmitting ? "Saving…" : editing ? "Save" : "Add"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showCustomerModal}
  <div
    class="modal-overlay overlay-nested"
    role="button"
    tabindex="0"
    onclick={() => !customerSubmitting && closeCustomerModal()}
    onkeydown={(e) =>
      !customerSubmitting &&
      (e.key === "Enter" || e.key === " ") &&
      closeCustomerModal()}
  ></div>
  <dialog
    open
    class="modal modal-nested"
    onclick={(e) => e.stopPropagation()}
    oncancel={(e) => customerSubmitting && e.preventDefault()}
  >
    <header>
      <h2>New Customer</h2>
      <button
        class="icon"
        aria-label="Close"
        disabled={customerSubmitting}
        onclick={() => closeCustomerModal()}>✕</button
      >
    </header>
    <div class="modal-body">
      {#if customerError}
        <p class="inline-error">{customerError}</p>
      {/if}
      <!-- One walk-in customer per branch: offered until the branch has one, then regular
           customers can be traced back to it. -->
      {#if branchWalkIn === null}
        <WalkInCheckbox
          bind:checked={() => newIsWalkIn, setNewIsWalkIn}
          label={$_("newCustomerIsWalkIn")}
          hint={$_("newCustomerIsWalkInHint")}
          disabled={customerSubmitting}
        />
      {:else if branchWalkIn}
        <WalkInCheckbox
          bind:checked={newCameAsWalkIn}
          label={$_("newCustomerCameAsWalkIn")}
          hint={$_("newCustomerCameAsWalkInHint")}
          disabled={customerSubmitting}
        />
      {/if}
      <div class="grid-compact">
        <label>
          <span>{newIsWalkIn ? "Name" : "First name"}</span>
          <input
            type="text"
            bind:value={newFirstName}
            required
            disabled={customerSubmitting}
          />
        </label>
        <label>
          <span>Last name{newIsWalkIn ? " (optional)" : ""}</span>
          <input
            type="text"
            bind:value={newLastName}
            required={!newIsWalkIn}
            disabled={customerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Address</span>
          <input
            type="text"
            bind:value={newAddress}
            disabled={customerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Phone{newIsWalkIn ? " (optional)" : ""}</span>
          <input
            type="tel"
            bind:value={newPhone}
            required={!newIsWalkIn}
            disabled={customerSubmitting}
          />
        </label>
        <label class="full-row">
          <span>Preferred language</span>
          <select
            bind:value={newPreferredLanguage}
            disabled={customerSubmitting}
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
        onclick={() => closeCustomerModal()}
        disabled={customerSubmitting}>Cancel</button
      >
      <button
        type="button"
        class={mc.primaryBtn}
        disabled={customerSubmitting ||
          !newFirstName.trim() ||
          (!newIsWalkIn && (!newLastName.trim() || !newPhone.trim()))}
        onclick={submitNewCustomer}
      >
        {customerSubmitting ? "Saving…" : "Save"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showDeleteModal && deleting}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={closeDelete}
    onkeydown={(e) => (e.key === "Enter" || e.key === " ") && closeDelete()}
  ></div>
  <dialog open class="modal" onclick={(e) => e.stopPropagation()}>
    <header>
      <h2>Delete Waitlist</h2>
      <button class="icon" aria-label="Close" disabled={deleteSubmitting} onclick={closeDelete}>
        ✕
      </button>
    </header>
    <div class="modal-body">
      <p class="text-sm text-gray-600 dark:text-gray-300">
        Are you sure you want to delete this Waitlist record? This action cannot be undone.
      </p>
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={closeDelete}
        disabled={deleteSubmitting}
      >
        Cancel
      </button>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#d15b5b] bg-[#D15B5B] px-4 text-sm font-semibold leading-none text-white transition hover:bg-[#b84b4b] disabled:opacity-50"
        onclick={confirmDelete}
        disabled={deleteSubmitting}
      >
        {deleteSubmitting ? "Deleting…" : "Delete"}
      </button>
    </footer>
  </dialog>
{/if}

{#if showReminderModal}
  <div
    class="modal-overlay"
    role="button"
    tabindex="0"
    onclick={closeReminder}
    onkeydown={(e) => (e.key === "Enter" || e.key === " ") && closeReminder()}
  ></div>
  <dialog open class="modal" onclick={(e) => e.stopPropagation()}>
    <header>
      <h2>Send Reminder SMS</h2>
      <button class="icon" aria-label="Close" disabled={sendingReminder} onclick={closeReminder}>
        ✕
      </button>
    </header>
    <div class="modal-body">
      <p class="text-sm text-gray-600 dark:text-gray-300">
        Send an SMS reminder to the selected customer{selectedIds.length > 1 ? "s" : ""} about
        their Waitlist ({selectedIds.length}) record{selectedIds.length === 1 ? "" : "s"}?
      </p>
    </div>
    <footer>
      <button
        type="button"
        class="inline-flex h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#e6eaed] bg-white px-3 text-sm font-medium text-[#1a1a1a] transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
        onclick={closeReminder}
        disabled={sendingReminder}
      >
        Cancel
      </button>
      <button
        type="button"
        class={mc.primaryBtn}
        onclick={confirmReminder}
        disabled={sendingReminder}
      >
        {sendingReminder ? "Sending…" : "Confirm"}
      </button>
    </footer>
  </dialog>
{/if}

<style>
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
    max-width: 440px;
    width: calc(100% - 2rem);
    max-height: min(90vh, 720px);
    background: color-mix(in oklab, var(--surface), black 2%);
    border: 1px solid color-mix(in oklab, var(--surface-2), white 10%);
    border-radius: 0.9rem;
    padding: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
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
    padding: 1rem;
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
  .modal .icon:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
  .modal-body {
    padding: 1rem;
    overflow: auto;
    color: #e5e7eb;
  }
  .modal footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.75rem;
    padding: 1rem;
    border-top: 1px solid color-mix(in oklab, var(--surface-2), white 10%);
    flex-shrink: 0;
  }
  .block-label {
    display: block;
    margin-bottom: 0.35rem;
    font-size: 0.9rem;
    font-weight: 600;
    color: #cbd5e1;
  }
  .linkish {
    margin: 0.25rem 0 1rem;
    background: none;
    border: none;
    color: #60a5fa;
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
  .inline-error {
    color: #fca5a5;
    font-size: 0.9rem;
    margin: 0 0 0.75rem;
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
  .grid-compact input:focus {
    outline: none;
    border-color: #4da0e6;
    box-shadow: 0 0 0 2px rgb(77 160 230 / 0.2);
  }
  .grid-compact input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .form-input,
  .form-select {
    width: 100%;
    box-sizing: border-box;
    border-radius: 0.5rem;
    border: 1px solid color-mix(in oklab, var(--surface-2), white 12%);
    background: color-mix(in oklab, var(--surface-2), white 2%);
    color: #e5e7eb;
    padding: 0.6rem 0.75rem;
    font-size: 0.95rem;
    margin-bottom: 0.9rem;
  }
  .form-input:focus,
  .form-select:focus {
    outline: none;
    border-color: #4da0e6;
    box-shadow: 0 0 0 2px rgb(77 160 230 / 0.2);
  }
  .form-input:disabled,
  .form-select:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.9rem;
  }
  .toggle-label {
    font-size: 0.9rem;
    font-weight: 600;
    color: #cbd5e1;
  }
  .toggle {
    position: relative;
    width: 42px;
    height: 24px;
    border-radius: 9999px;
    border: 1px solid color-mix(in oklab, var(--surface-2), white 12%);
    background: color-mix(in oklab, var(--surface-2), black 20%);
    cursor: pointer;
    transition: background 0.2s ease;
    padding: 0;
    flex-shrink: 0;
  }
  .toggle:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .toggle-knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 9999px;
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
    transition: transform 0.2s ease;
  }
  .toggle-on {
    background: #4da0e6;
  }
  .toggle-on .toggle-knob {
    transform: translateX(18px);
  }
</style>
