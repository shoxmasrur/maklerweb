// Telegram ichidan kirish va API so'rovlari.
import type { Locale, Status } from './i18n';

type WebApp = {
  initData: string;
  initDataUnsafe: { user?: { language_code?: string } };
  ready(): void;
  expand(): void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export type User = { id: string; name: string; locale: Locale };
export type Listing = {
  id: string;
  district: string;
  mahalla: string;
  price: string;
  currency: 'UZS' | 'USD';
  rooms: number;
  status: Status;
  rejectReason: string | null;
};

export type Api = <T>(path: string, init?: { method: string; body?: unknown }) => Promise<T>;

async function request<T>(path: string, token?: string, init?: { method: string; body?: unknown }): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** Telegram'dan tashqarida `null`. Token faqat xotirada: har ochilishda qayta kiriladi. */
export async function signIn(): Promise<{ user: User; api: Api } | null> {
  const webApp = window.Telegram?.WebApp;
  if (!webApp?.initData) return null;
  webApp.ready();
  webApp.expand();
  const { token, user } = await request<{ token: string; user: User }>('/auth/telegram', undefined, {
    method: 'POST',
    body: { initData: webApp.initData },
  });
  return { user, api: (path, init) => request(path, token, init) };
}

export function deviceLocale(): Locale {
  return window.Telegram?.WebApp?.initDataUnsafe.user?.language_code === 'ru' ? 'ru' : 'uz';
}
