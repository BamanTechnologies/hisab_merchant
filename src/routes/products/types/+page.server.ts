import type { Actions, PageServerLoad } from "./$types";
import { redirect } from "@sveltejs/kit";
import { getMerchantIdFromRequest } from "$lib/auth";
import { config, getGraphQLHeaders } from "$lib/config";
import { subscriptionWriteActionBlockedForRequest } from "$lib/subscription/server";

/**
 * Product types: the company's catalogue of kinds of product (glass, brake lining, …). Every merchant
 * sees all of their company's types and can add new ones; a merchant renames or deletes only the types
 * they added. Requests run with the admin secret, so ownership is checked here.
 */

/** These names switch on attribute fields and generated product names; they can't be renamed. */
const BUILT_IN_TYPES = ["glass", "brake_lining", "brake_pad", "break_pad", "coffee_tools"];

const COMPANY_TYPES_QUERY = `
  query CompanyProductTypes($merchantId: uuid!) {
    product_types(
      where: { merchant: { branchByBranch: { companyByCompany: { branches: { merchants: { id: { _eq: $merchantId } } } } } } }
      order_by: [{ name: asc }, { created_at: asc }]
    ) {
      id
      name
      merchant_id
      created_at
      merchant { first_name last_name }
      products_aggregate { aggregate { count } }
      stocks_aggregate { aggregate { count } }
    }
  }
`;

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const response = await fetch(config.graphql.endpoint, {
    method: "POST",
    headers: getGraphQLHeaders(),
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  const result = await response.json();
  if (result.errors) throw new Error(result.errors[0]?.message ?? "GraphQL error");
  return result.data as T;
}

type TypeRow = {
  id: string;
  name: string;
  merchant_id: string;
  created_at: string;
  merchant: { first_name: string | null; last_name: string | null } | null;
  products_aggregate: { aggregate: { count: number } };
  stocks_aggregate: { aggregate: { count: number } };
};

const cleanName = (raw: FormDataEntryValue | null) => String(raw ?? "").trim().replace(/\s+/g, " ");
const isBuiltIn = (name: string) => BUILT_IN_TYPES.includes(name.trim().toLowerCase());

export const load: PageServerLoad = async ({ request, parent }) => {
  const { merchantContext } = await parent();
  if (merchantContext && !merchantContext.routeAccess.products) throw redirect(302, "/stocks");
  const merchantId = merchantContext?.merchantId ?? getMerchantIdFromRequest(request) ?? null;
  if (!merchantId) return { merchantId: null, types: [] };

  try {
    const data = await gql<{ product_types: TypeRow[] }>(COMPANY_TYPES_QUERY, { merchantId });
    return {
      merchantId,
      types: data.product_types.map((row) => ({
        id: row.id,
        name: row.name,
        owner: [row.merchant?.first_name, row.merchant?.last_name].filter(Boolean).join(" ") || "—",
        mine: row.merchant_id === merchantId,
        builtIn: isBuiltIn(row.name),
        uses: (row.products_aggregate?.aggregate?.count ?? 0) + (row.stocks_aggregate?.aggregate?.count ?? 0),
        createdAt: row.created_at,
      })),
    };
  } catch {
    return { merchantId, types: [], loadError: "Product types could not be loaded" };
  }
};

/** Another type in the company already has this name (case-insensitive). */
async function nameTaken(merchantId: string, name: string, exceptId?: string) {
  const data = await gql<{ product_types: { id: string }[] }>(
    `query SameName($merchantId: uuid!, $name: String!) {
      product_types(where: {
        name: { _ilike: $name },
        merchant: { branchByBranch: { companyByCompany: { branches: { merchants: { id: { _eq: $merchantId } } } } } }
      }) { id }
    }`,
    { merchantId, name },
  );
  return data.product_types.some((row) => row.id !== exceptId);
}

export const actions: Actions = {
  create: async ({ request }) => {
    const blocked = await subscriptionWriteActionBlockedForRequest(request);
    if (blocked) return blocked;
    const merchantId = getMerchantIdFromRequest(request);
    if (!merchantId) return { success: false, message: "Authentication required" };
    const name = cleanName((await request.formData()).get("name"));
    if (!name) return { success: false, message: "Enter a name for the product type" };
    if (name.length > 60) return { success: false, message: "Keep the name under 60 characters" };
    try {
      if (await nameTaken(merchantId, name)) return { success: false, message: `"${name}" already exists in your company` };
      await gql(`mutation AddType($object: product_types_insert_input!) { insert_product_types_one(object: $object) { id } }`, {
        object: { name, merchant_id: merchantId },
      });
      return { success: true, message: `Product type "${name}" added` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : "Failed to add product type" };
    }
  },

  rename: async ({ request }) => {
    const blocked = await subscriptionWriteActionBlockedForRequest(request);
    if (blocked) return blocked;
    const merchantId = getMerchantIdFromRequest(request);
    if (!merchantId) return { success: false, message: "Authentication required" };
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    const name = cleanName(form.get("name"));
    if (!id || !name) return { success: false, message: "Enter a name for the product type" };
    try {
      const current = await gql<{ product_types_by_pk: { name: string; merchant_id: string } | null }>(
        `query Type($id: uuid!) { product_types_by_pk(id: $id) { name merchant_id } }`,
        { id },
      );
      const row = current.product_types_by_pk;
      if (!row || row.merchant_id !== merchantId) return { success: false, message: "You can only rename product types you added" };
      if (isBuiltIn(row.name)) return { success: false, message: "Built-in product types can't be renamed" };
      if (await nameTaken(merchantId, name, id)) return { success: false, message: `"${name}" already exists in your company` };
      await gql(`mutation RenameType($id: uuid!, $name: String!) { update_product_types_by_pk(pk_columns: { id: $id }, _set: { name: $name }) { id } }`, {
        id,
        name,
      });
      return { success: true, message: "Product type renamed" };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : "Failed to rename product type" };
    }
  },

  delete: async ({ request }) => {
    const blocked = await subscriptionWriteActionBlockedForRequest(request);
    if (blocked) return blocked;
    const merchantId = getMerchantIdFromRequest(request);
    if (!merchantId) return { success: false, message: "Authentication required" };
    const id = String((await request.formData()).get("id") ?? "");
    try {
      // Only the merchant's own types, and only while nothing uses them (products and stock refer to it).
      const data = await gql<{ delete_product_types: { affected_rows: number } }>(
        `mutation DeleteType($id: uuid!, $merchantId: uuid!) {
          delete_product_types(where: { id: { _eq: $id }, merchant_id: { _eq: $merchantId } }) { affected_rows }
        }`,
        { id, merchantId },
      );
      if (data.delete_product_types.affected_rows === 0) return { success: false, message: "You can only delete product types you added" };
      return { success: true, message: "Product type deleted" };
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      return {
        success: false,
        message: /foreign key|violates/i.test(message) ? "This type is used by products or stock, so it can't be deleted" : message || "Failed to delete product type",
      };
    }
  },
};
