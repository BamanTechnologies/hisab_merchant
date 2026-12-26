import type { PageServerLoad, Actions } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { getMerchantIdFromRequest } from '$lib/auth';
import { fetchMerchantBranchId } from '$lib/merchantBranch.server';
import { fetchBranchCompanyId } from '$lib/companyInvestors.server';
import { config, getGraphQLHeaders } from '$lib/config';
import { buildProductLabel } from '$lib/inventory/productLabel';
import { setProductSoftDeleted } from '$lib/inventory/products.server';
import {
	MERCHANTS_MANAGE_PRODUCTS,
	PRODUCTS_MANAGED_BY_INVESTORS_MESSAGE,
} from '$lib/inventory/productAccess';
import { subscriptionWriteActionBlockedForRequest } from '$lib/subscription/server';

const FETCH_PRODUCT_DETAIL_QUERY = `
  query ProductDetail($id: uuid!, $companyId: uuid!, $branchId: uuid!) {
    products(
      where: {
        _and: [
          { id: { _eq: $id } }
          { company_id: { _eq: $companyId } }
          {
            _or: [
              { branch_id: { _eq: $branchId } }
              { stock_movements: { branch_id: { _eq: $branchId } } }
            ]
          }
        ]
      }
      limit: 1
    ) {
      id
      name
      default_unit
      factor
      attributes
      investors
      is_active
      is_deleted
      barcode
      qr_code
      treshold_quantity
      created_at
      product_type {
        id
        name
      }
      stock_movements_aggregate(where: { branch_id: { _eq: $branchId } }) {
        aggregate {
          sum {
            quantity_delta
          }
        }
      }
    }
    stock_movements(
      where: { _and: [{ product_id: { _eq: $id } }, { branch_id: { _eq: $branchId } }] }
      order_by: [{ created_at: desc }, { id: desc }]
      limit: 500
    ) {
      id
      movement_type
      quantity_delta
      unit
      unit_cost
      unit_price
      reference
      reference_type
      note
      created_at
      stock {
        id
        batch_number
      }
    }
    stock(
      where: { _and: [{ product_id: { _eq: $id } }, { branch: { _eq: $branchId } }] }
      order_by: [{ created_at: asc }, { id: asc }]
    ) {
      id
      batch_number
      quantity
      purchased_price
      selling_price
      created_at
      branch
    }
  }
`;

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
	const response = await fetch(config.graphql.endpoint, {
		method: 'POST',
		headers: getGraphQLHeaders(),
		body: JSON.stringify({ query, variables }),
	});

	if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
	const result = await response.json();
	if (result.errors) throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
	return result.data as T;
}

export const load: PageServerLoad = async ({ params, request, parent }) => {
	const { merchantContext } = await parent();
	if (merchantContext && !merchantContext.routeAccess.products) {
		throw redirect(302, '/stocks');
	}
	const merchantId =
		merchantContext?.merchantId ?? getMerchantIdFromRequest(request) ?? null;
	const merchantBranchId =
		merchantContext?.merchantBranchId ??
		(merchantId ? await fetchMerchantBranchId(merchantId) : null);

	let companyId = merchantContext?.companyId ?? null;
	if (!companyId && merchantBranchId) {
		companyId = await fetchBranchCompanyId(merchantBranchId);
	}

	if (!companyId || !merchantBranchId) throw error(404, 'Product not found');

	const data = await gql<{
		products: Record<string, unknown>[];
		stock_movements: Record<string, unknown>[];
		stock: Record<string, unknown>[];
	}>(FETCH_PRODUCT_DETAIL_QUERY, { id: params.id, companyId, branchId: merchantBranchId });

	const productRaw = data.products?.[0];
	if (!productRaw) throw error(404, 'Product not found');

	const movementsAgg = (productRaw.stock_movements_aggregate as Record<string, unknown> | undefined) ?? {};
	const agg = (movementsAgg.aggregate as Record<string, unknown> | undefined) ?? {};
	const sum = (agg.sum as Record<string, unknown> | undefined) ?? {};
	const totalStock = Number(sum.quantity_delta ?? 0);

	const product = {
		...productRaw,
		displayName: buildProductLabel(productRaw as Parameters<typeof buildProductLabel>[0]),
		total_stock: Number.isFinite(totalStock) ? totalStock : 0,
	};

	return {
		product,
		movements: data.stock_movements ?? [],
		batches: data.stock ?? [],
		canViewPurchasePrice: merchantContext?.routeAccess.viewPurchasePrice ?? true,
		companyId,
		merchantBranchId,
	};
};

export const actions: Actions = {
	restoreProduct: async ({ request }) => {
		if (!MERCHANTS_MANAGE_PRODUCTS) {
			return { success: false, message: PRODUCTS_MANAGED_BY_INVESTORS_MESSAGE };
		}
		const blocked = await subscriptionWriteActionBlockedForRequest(request);
		if (blocked) return blocked;

		const userId = getMerchantIdFromRequest(request);
		if (!userId) return { success: false, message: "Authentication required" };

		const formData = await request.formData();
		const id = String(formData.get("id") ?? "").trim();
		if (!id) return { success: false, message: "Product ID is required" };

		try {
			await setProductSoftDeleted(id, false);
			return {
				success: true,
				message:
					"Product restored with its related stock, movements, orders and transfers",
			};
		} catch (err) {
			return {
				success: false,
				message: `Failed to restore product: ${
					err instanceof Error ? err.message : "Unknown error"
				}`,
			};
		}
	},
};
