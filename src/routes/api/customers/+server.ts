import type { RequestHandler } from './$types';
import { getMerchantIdFromRequest } from '$lib/auth';
import { fetchMerchantBranchId, fetchMerchantUserId } from '$lib/merchantBranch.server';
import { fetchBranchCompanyId } from '$lib/companyInvestors.server';
import { subscriptionWriteActionBlockedForRequest } from '$lib/subscription/server';
import {
  fetchBranchWalkingCustomer,
  insertBranchCustomer,
  prepareNewCustomer,
  walkingCustomerErrorMessage,
} from '$lib/customers.server';
import { normalizeCustomerLanguage } from '$lib/customerLanguages';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const POST: RequestHandler = async ({ request }) => {
  const blocked = await subscriptionWriteActionBlockedForRequest(request);
  if (blocked) return json(blocked, 403);

  const merchantId = getMerchantIdFromRequest(request);
  if (!merchantId) {
    return json({ error: 'Authentication required' }, 401);
  }

  let body: {
    first_name?: unknown;
    last_name?: unknown;
    address?: unknown;
    phone_number?: unknown;
    preferred_language?: unknown;
    is_walking_customer?: unknown;
    came_as_walking_customer?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  const merchantBranchId = await fetchMerchantBranchId(merchantId);
  if (!merchantBranchId) {
    return json(
      { error: 'You must be assigned to a branch to add customers' },
      400
    );
  }

  const prepared = await prepareNewCustomer(merchantBranchId, {
    firstName: typeof body.first_name === 'string' ? body.first_name.trim() : '',
    lastName: typeof body.last_name === 'string' ? body.last_name.trim() : '',
    address: typeof body.address === 'string' ? body.address.trim() : '',
    phone: typeof body.phone_number === 'string' ? body.phone_number.trim() : '',
    preferredLanguage: normalizeCustomerLanguage(body.preferred_language),
    isWalkingCustomer: body.is_walking_customer === true,
    cameAsWalkingCustomer: body.came_as_walking_customer === true,
  });
  if ('error' in prepared) {
    return json({ error: prepared.error }, 400);
  }

  const companyId = await fetchBranchCompanyId(merchantBranchId);
  if (!companyId) {
    return json(
      { error: 'Company could not be resolved for your branch' },
      400
    );
  }

  try {
    const created = await insertBranchCustomer(prepared.input, {
      companyId,
      branchId: merchantBranchId,
      createdBy: await fetchMerchantUserId(merchantId),
    });
    if (!created?.id) {
      return json({ error: 'Customer was not created' }, 502);
    }

    return json({
      success: true,
      message: 'Customer added',
      customer: created,
    });
  } catch (err) {
    console.error('[create customer]', err);
    const walkInError = walkingCustomerErrorMessage(err);
    if (walkInError) return json({ error: walkInError }, 400);
    const message =
      err instanceof Error ? err.message : 'Failed to add customer';
    return json({ error: `Failed to add customer: ${message}` }, 502);
  }
};

/** The merchant's branch walk-in customer (or null), so the add-customer forms know which option to show. */
export const GET: RequestHandler = async ({ request }) => {
  const merchantId = getMerchantIdFromRequest(request);
  if (!merchantId) {
    return json({ error: 'Authentication required' }, 401);
  }

  const merchantBranchId = await fetchMerchantBranchId(merchantId);
  if (!merchantBranchId) {
    return json({ walkingCustomer: null });
  }

  try {
    return json({
      walkingCustomer: await fetchBranchWalkingCustomer(merchantBranchId),
    });
  } catch (err) {
    console.error('[branch walk-in customer]', err);
    return json({ error: 'Failed to load the walk-in customer' }, 502);
  }
};
