// Telegram ichidan kirish va API so'rovlari.
import type { Locale, Status } from './i18n';

type WebApp = {
  initData: string;
  initDataUnsafe: { user?: { language_code?: string } };
  ready(): void;
  expand(): void;
  /** Eski Telegram'da yo'q bo'lishi mumkin. */
  requestContact?(callback: (shared: boolean) => void): void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export type User = { id: string; name: string; phone: string | null; locale: Locale; role: 'user' | 'moderator' | (string & {}) };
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

export type ListingDetails = Listing & {
  city: string;
  address: string;
  minTerm: number | null;
  amenities: string[];
  latitude: number | null;
  longitude: number | null;
  cadastreNumber: string | null;
  ownershipVerified: boolean;
  photos: { id: string; url: string }[];
  videos: { id: string; room: string; url: string }[];
};

/** Token faqat xotirada turadi; fayl yuboradigan so'rov uni shu yerdan oladi. */
let current = '';
export const authorization = () => `Bearer ${current}`;

export type Api = <T>(path: string, init?: { method: string; body?: unknown }) => Promise<T>;

export class ApiError extends Error {
  status: number;
  fields: string[];
  reason: string;
  constructor(status: number, fields: string[], reason = '') {
    super(`HTTP ${status}`);
    this.status = status;
    this.fields = fields;
    this.reason = reason;
  }
}

async function request<T>(path: string, token?: string, init?: { method: string; body?: unknown }): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { fields?: string[]; message?: string } | null;
    // Faqat 400 xabari foydalanuvchi uchun yozilgan.
    throw new ApiError(response.status, error?.fields ?? [], response.status === 400 ? error?.message : '');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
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
  current = token;
  return { user, api: (path, init) => request(path, token, init) };
}

export function deviceLocale(): Locale {
  return window.Telegram?.WebApp?.initDataUnsafe.user?.language_code === 'ru' ? 'ru' : 'uz';
}
