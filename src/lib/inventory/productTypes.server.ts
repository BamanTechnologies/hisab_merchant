import { config, getGraphQLHeaders } from "$lib/config";

const FETCH_PRODUCT_TYPES_QUERY = `
  query ProductTypes($merchantId: uuid!) {
    product_types(
      where: { merchant: { branchByBranch: { companyByCompany: { branches: { merchants: { id: { _eq: $merchantId } } } } } } }
      order_by: [{ name: asc }]
    ) {
      id
      name
    }
  }
`;

export type ProductTypeRow = {
  id: string;
  name?: string | null;
};

/**
 * Product types of the merchant's company (added by any of its merchants, or by an investor or admin
 * for one of them), ordered by name, one per name. Shared so every page offering a type filter stays
 * in sync with the backend catalogue.
 */
export async function fetchProductTypes(
  merchantId: string | null,
): Promise<ProductTypeRow[]> {
  if (!merchantId) return [];
  try {
    const response = await fetch(config.graphql.endpoint, {
      method: "POST",
      headers: getGraphQLHeaders(),
      body: JSON.stringify({
        query: FETCH_PRODUCT_TYPES_QUERY,
        variables: { merchantId },
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const result = await response.json();

    if (result.errors) {
      throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
    }

    return dedupeByName(result.data.product_types ?? []);
  } catch {
    return [];
  }
}

/** Two merchants of a company may both have added "Glass"; offer it once. */
export function dedupeByName<T extends { name?: string | null }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = (row.name ?? "").trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
