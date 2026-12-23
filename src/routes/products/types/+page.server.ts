import type { PageServerLoad } from "./$types";
import { redirect } from "@sveltejs/kit";
import { getMerchantIdFromRequest } from "$lib/auth";
import { config, getGraphQLHeaders } from "$lib/config";

/**
 * Product types: the company's catalogue of kinds of product (glass, brake lining, …). Investors
 * create, rename and delete them from the investor portal; merchants only see the list here and
 * pick from it when adding products or receiving stock.
 */

/** These names switch on attribute fields and generated product names. */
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
