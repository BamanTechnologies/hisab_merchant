import { config, getGraphQLHeaders } from "$lib/config";

async function gql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(config.graphql.endpoint, {
    method: "POST",
    headers: getGraphQLHeaders(),
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  const result = await response.json();
  if (result.errors)
    throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
  return result.data as T;
}

export type CustomerSearchResult = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  phone_number?: string | null;
  address?: string | null;
  preferred_language?: string | null;
  /** The branch's walk-in customer: stands for everyone who buys once. */
  is_walking_customer?: boolean | null;
  /** Set on a regular customer who first came in as the branch's walk-in customer. */
  walking_customer_id?: string | null;
};

const FETCH_COMPANY_CUSTOMER_IDS_QUERY = `
  query CompanyCustomerIds($companyId: uuid!, $branchId: uuid!) {
    company_customer(
      where: {
        _and: [
          { company: { _eq: $companyId } }
          { branch: { _eq: $branchId } }
        ]
      }
    ) {
      customer
    }
  }
`;

const SEARCH_CUSTOMERS_BY_IDS_QUERY = `
  query SearchCustomersByIds($ids: [uuid!]!, $search: String!, $limit: Int!) {
    customers(
      where: {
        _and: [
          { id: { _in: $ids } }
          {
            _or: [
              { first_name: { _ilike: $search } }
              { last_name: { _ilike: $search } }
              { phone_number: { _ilike: $search } }
            ]
          }
        ]
      }
      limit: $limit
      # The walk-in customer first, so it is easy to pick for one-off sales.
      order_by: [{ is_walking_customer: desc_nulls_last }, { first_name: asc }]
    ) {
      id
      first_name
      last_name
      phone_number
      address
      is_walking_customer
      walking_customer_id
    }
  }
`;

export async function searchCustomers(
  companyId: string,
  branchId: string,
  search: string,
  options?: { limit?: number },
): Promise<CustomerSearchResult[]> {
  try {
    const limit = options?.limit ?? 50;
    const searchPattern = `%${search}%`;

    const junction = await gql<{
      company_customer: Array<{ customer: string } | null>;
    }>(FETCH_COMPANY_CUSTOMER_IDS_QUERY, { companyId, branchId });

    const ids = [
      ...new Set(
        (junction.company_customer ?? [])
          .map((r) => r?.customer)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    ];

    if (ids.length === 0) return [];

    const data = await gql<{ customers: CustomerSearchResult[] }>(
      SEARCH_CUSTOMERS_BY_IDS_QUERY,
      { ids, search: searchPattern, limit },
    );

    return data.customers ?? [];
  } catch (error) {
    console.error("Error searching customers:", error);
    return [];
  }
}

// ---------- Walk-in customers ----------
// Each branch may have one walk-in customer that stands for everyone who buys once and may not
// come back. A regular customer who first came in as a walk-in can be attached to it
// (walking_customer_id). The DB enforces both rules; these helpers give readable errors first.

export type BranchWalkingCustomer = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
};

const FETCH_BRANCH_WALKING_CUSTOMER_QUERY = `
  query BranchWalkingCustomer($branchId: uuid!) {
    customers(
      where: {
        is_walking_customer: { _eq: true }
        company_customers: { branch: { _eq: $branchId } }
      }
      limit: 1
    ) {
      id
      first_name
      last_name
    }
  }
`;

/** The branch's walk-in customer, or null when it has none. Throws when the lookup fails. */
export async function fetchBranchWalkingCustomer(
  branchId: string,
): Promise<BranchWalkingCustomer | null> {
  const data = await gql<{ customers: BranchWalkingCustomer[] }>(
    FETCH_BRANCH_WALKING_CUSTOMER_QUERY,
    { branchId },
  );
  return data.customers?.[0] ?? null;
}

/** Readable text for the DB's walk-in rules (trigger / check constraint errors), else null. */
export function walkingCustomerErrorMessage(err: unknown): string | null {
  const text = err instanceof Error ? err.message : String(err ?? "");
  if (text.includes("This branch already has a walk-in customer")) {
    return "This branch already has a walk-in customer";
  }
  if (text.includes("A customer can only be attached to a walk-in customer")) {
    return "A customer can only be attached to the branch's walk-in customer";
  }
  if (
    text.includes("customers_walking_not_attached") ||
    text.includes("customers_walking_not_self")
  ) {
    return "A walk-in customer can't be attached to another customer";
  }
  return null;
}

export type NewCustomerInput = {
  first_name: string;
  last_name: string;
  phone_number: string;
  address: string;
  preferred_language: string;
  is_walking_customer: boolean;
  walking_customer_id: string | null;
};

/**
 * Validates a new customer for the merchant's branch. A walk-in customer needs only a name (the
 * other columns are NOT NULL, so they are sent as ""), and only when the branch has none yet. A
 * regular customer who came in as a walk-in is attached to the branch's walk-in customer, looked up
 * here by branch rather than taken from the client.
 */
export async function prepareNewCustomer(
  branchId: string,
  fields: {
    firstName: string;
    lastName: string;
    phone: string;
    address: string;
    preferredLanguage: string;
    isWalkingCustomer: boolean;
    cameAsWalkingCustomer: boolean;
  },
): Promise<{ input: NewCustomerInput } | { error: string }> {
  const { firstName, lastName, phone, address, preferredLanguage } = fields;

  if (fields.isWalkingCustomer) {
    if (!firstName) return { error: "Name is required" };
  } else {
    if (!firstName || !lastName) {
      return { error: "First and last name are required" };
    }
    if (!phone) return { error: "Phone is required" };
  }

  let walkingCustomerId: string | null = null;
  if (fields.isWalkingCustomer || fields.cameAsWalkingCustomer) {
    let walkIn: BranchWalkingCustomer | null;
    try {
      walkIn = await fetchBranchWalkingCustomer(branchId);
    } catch (err) {
      console.error("[walk-in customer lookup]", err);
      return { error: "Could not check this branch's walk-in customer" };
    }
    if (fields.isWalkingCustomer && walkIn) {
      return { error: "This branch already has a walk-in customer" };
    }
    if (!fields.isWalkingCustomer) {
      if (!walkIn) {
        return { error: "This branch has no walk-in customer to attach to" };
      }
      walkingCustomerId = walkIn.id;
    }
  }

  return {
    input: {
      first_name: firstName,
      last_name: lastName,
      phone_number: phone,
      address,
      preferred_language: preferredLanguage,
      is_walking_customer: fields.isWalkingCustomer,
      walking_customer_id: walkingCustomerId,
    },
  };
}

// The company_customer link is inserted with the customer (one transaction), so the DB's walk-in
// checks, which run at commit, see the branch; and a rejected customer leaves no row behind.
const INSERT_BRANCH_CUSTOMER_MUTATION = `
  mutation InsertBranchCustomer($object: customers_insert_input!) {
    insert_customers_one(object: $object) {
      id
      first_name
      last_name
      phone_number
      address
      preferred_language
      is_walking_customer
      walking_customer_id
    }
  }
`;

/** Inserts the customer and links it to the company + branch. Throws on failure. */
export async function insertBranchCustomer(
  input: NewCustomerInput,
  link: { companyId: string; branchId: string; createdBy: string | null },
): Promise<CustomerSearchResult | null> {
  const data = await gql<{ insert_customers_one: CustomerSearchResult | null }>(
    INSERT_BRANCH_CUSTOMER_MUTATION,
    {
      object: {
        ...input,
        // Who added the customer, so the merchant's list can mark the ones they added.
        created_by: link.createdBy,
        company_customers: {
          data: [{ company: link.companyId, branch: link.branchId }],
        },
      },
    },
  );
  return data.insert_customers_one ?? null;
}
