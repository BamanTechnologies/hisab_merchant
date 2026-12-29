import type { LayoutServerLoad } from './$types';
import { getMerchantIdFromRequest } from '$lib/auth';
import { fetchMerchantAppContext } from '$lib/merchantContext.server';
import { subscriptionsEnabled } from '$lib/config';
import { fetchCompanySubscription } from '$lib/subscription/server';

/**
 * Resolve merchant → branch → company once for the session navigation tree.
 * Loads company subscription for the global warning bar and client store.
 * Page `load` functions may use `await parent()` for `merchantContext`.
 * Form actions must use `subscriptionWriteActionBlockedForRequest(request)`.
 */
export const load: LayoutServerLoad = async ({ request }) => {
  const merchantId = getMerchantIdFromRequest(request);

  if (!merchantId) {
    return {
      merchantContext: null,
      subscriptionLoad: {
        enabled: subscriptionsEnabled,
        subscription: null,
        hasActiveSubscription: null,
        error: null,
        loaded: false,
      },
    };
  }

  const merchantContext = await fetchMerchantAppContext(merchantId);
  const subscriptionLoad = await fetchCompanySubscription(merchantContext.companyId);

  return { merchantContext, subscriptionLoad };
};
