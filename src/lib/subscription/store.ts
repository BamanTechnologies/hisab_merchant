import { derived, writable } from 'svelte/store';
import { computeSubscriptionSnapshot } from './status';
import type { CompanySubscription, SubscriptionSnapshot } from './types';

export type SubscriptionStoreState = {
	enabled: boolean;
	loaded: boolean;
	error: string | null;
	subscription: CompanySubscription | null;
	hasActiveSubscription: boolean | null;
};

const initialState: SubscriptionStoreState = {
	enabled: true,
	loaded: false,
	error: null,
	subscription: null,
	hasActiveSubscription: null
};

const state = writable<SubscriptionStoreState>(initialState);

const DISABLED_SNAPSHOT: SubscriptionSnapshot = {
	status: 'ACTIVE',
	daysRemaining: 0,
	planLabel: null,
	warningMessage: null,
	showWarningBar: false
};

export const subscriptionSnapshot = derived(state, ($state): SubscriptionSnapshot =>
	$state.enabled
		? computeSubscriptionSnapshot(
				$state.subscription,
				$state.hasActiveSubscription,
				new Date(),
				$state.error
			)
		: DISABLED_SNAPSHOT
);

export const subscriptionBlocksMutations = derived(
	state,
	($state) => {
		if (!$state.enabled || !$state.loaded || $state.error) return false;
		return $state.hasActiveSubscription === false;
	}
);

export const subscriptionStore = {
	subscribe: state.subscribe,
	setFromServer(payload: {
		enabled: boolean;
		subscription: CompanySubscription | null;
		hasActiveSubscription: boolean | null;
		error: string | null;
		loaded?: boolean;
	}) {
		state.set({
			enabled: payload.enabled,
			loaded: payload.loaded ?? true,
			error: payload.error,
			subscription: payload.subscription,
			hasActiveSubscription: payload.hasActiveSubscription
		});
	},
	reset() {
		state.set(initialState);
	}
};
