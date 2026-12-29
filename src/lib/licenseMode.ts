/** How this deployment is licensed (safe on client and server). */
export type LicenseMode = 'subscription' | 'sold';

/**
 * `LICENSE_MODE=sold` turns off every subscription check, banner and locked button; anything else,
 * including unset, keeps the hosted subscription behaviour.
 */
export function parseLicenseMode(value: string | null | undefined): LicenseMode {
	return value?.trim().toLowerCase() === 'sold' ? 'sold' : 'subscription';
}
