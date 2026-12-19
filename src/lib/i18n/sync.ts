import { browser } from '$app/environment';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
import { setLocale } from '$lib/i18n/index.js';

const STORAGE_KEY = 'locale';
const UI_LOCALES = ['en', 'am', 'om'] as const;
const ACCOUNT_LANGUAGES = ['en', 'am', 'om', 'ti'] as const;

type UiLocale = (typeof UI_LOCALES)[number];

function isUiLocale(value: unknown): value is UiLocale {
  return typeof value === 'string' && (UI_LOCALES as readonly string[]).includes(value);
}

function isAccountLanguage(value: unknown): value is string {
  return typeof value === 'string' && (ACCOUNT_LANGUAGES as readonly string[]).includes(value);
}

function getToken(): string | null {
  return browser ? localStorage.getItem('authToken') : null;
}

function storedLocale(): string | null {
  if (!browser) return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  return isUiLocale(raw) ? raw : null;
}

let syncedToken: string | null = null;
let syncInFlight = false;

export function resetLanguageSync() {
  syncedToken = null;
}

export async function updateLocale(lang: string) {
  const normalized = isUiLocale(lang) ? lang : 'en';
  setLocale(normalized);

  const token = getToken();
  if (!token) return;

  try {
    const response = await fetch('/api/merchant/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'update-language', language: normalized }),
    });

    if (!response.ok) {
      console.error('[language sync] failed to update preferred language');
    }
  } catch (err) {
    console.error('[language sync] failed to update preferred language', err);
  }
}

export async function syncLocaleWithAccount() {
  if (!browser) return;

  const token = getToken();
  if (!token) {
    syncedToken = null;
    return;
  }

  if (token === syncedToken || syncInFlight) return;
  syncInFlight = true;

  try {
    const response = await fetch('/api/merchant/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'profile' }),
    });

    if (!response.ok) return;

    const data = await response.json().catch(() => ({}));
    const serverRaw = data?.profile?.preferred_language ?? data?.preferred_language;
    if (!isAccountLanguage(serverRaw)) return;

    // The web portals do not ship Tigrinya translations yet; keep the current
    // UI locale without overwriting the account preference.
    if (serverRaw === 'ti') return;

    const stored = storedLocale();
    if (stored && stored !== serverRaw && serverRaw === 'en') {
      // Preserve language choices made in this portal before account sync
      // existed, and migrate them to the account record.
      await updateLocale(stored);
    } else if (serverRaw !== get(locale)) {
      setLocale(serverRaw);
    }
  } catch (err) {
    console.error('[language sync] failed to load preferred language', err);
  } finally {
    syncInFlight = false;
    syncedToken = token;
  }
}
