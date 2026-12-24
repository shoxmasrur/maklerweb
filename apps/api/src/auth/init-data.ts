// Telegram Mini App `initData` imzosini tekshirish.
// Manba: https://core.telegram.org/bots/webapps (HMAC-SHA-256 usuli).
import { createHmac, timingSafeEqual } from 'node:crypto';

export type TelegramUser = { id: number; name: string; languageCode?: string };

const MAX_AGE_SECONDS = 24 * 60 * 60;

/** Imzo yoki muddat noto'g'ri bo'lsa `null` qaytaradi. */
export function verifyInitData(initData: string, botToken: string, now = Date.now()): TelegramUser | null {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') ?? '';
  params.delete('hash');

  const checkString = [...params]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checkString).digest();
  const actual = Buffer.from(hash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  const age = now / 1000 - Number(params.get('auth_date'));
  if (!(age >= -60 && age <= MAX_AGE_SECONDS)) return null;

  try {
    const user = JSON.parse(params.get('user') ?? '');
    if (!Number.isSafeInteger(user.id) || typeof user.first_name !== 'string') return null;
    return {
      id: user.id,
      name: [user.first_name, user.last_name].filter(Boolean).join(' '),
      languageCode: user.language_code,
    };
  } catch {
    return null;
  }
}
