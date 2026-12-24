export type Env = {
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
  /** Bo'lmasa, AI qismi 503 qaytaradi, qolgani ishlaydi. */
  ANTHROPIC_API_KEY?: string;
  NAI_API_KEY?: string;
  /** Mini App manzili (HTTPS): bot xabaridagi tugma shuni ochadi. */
  WEB_APP_URL?: string;
};

export const ENV = Symbol('ENV');

/** Sozlama yetishmasa yoki noto'g'ri bo'lsa, server ishga tushmaydi. */
export function readEnv(source: Record<string, string | undefined>): Env {
  const errors: string[] = [];

  const url = (name: string, protocols: string[]): string => {
    const value = source[name] ?? '';
    if (!protocols.includes(URL.parse(value)?.protocol ?? '')) {
      // Qiymat xabarga qo'shilmaydi: ichida parol bo'lishi mumkin.
      errors.push(`${name} yo'q yoki noto'g'ri`);
    }
    return value;
  };

  const PORT = Number(source.PORT || 3001);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) errors.push("PORT noto'g'ri");
  const DATABASE_URL = url('DATABASE_URL', ['postgresql:', 'postgres:']);
  const REDIS_URL = url('REDIS_URL', ['redis:', 'rediss:']);

  const text = (name: string, pattern: RegExp): string => {
    const value = source[name] ?? '';
    if (!pattern.test(value)) errors.push(`${name} yo'q yoki noto'g'ri`);
    return value;
  };
  const BOT_TOKEN = text('BOT_TOKEN', /^\d+:[\w-]+$/);
  // Telegram secret_token uchun ruxsat etilgan belgilar.
  const WEBHOOK_SECRET = text('WEBHOOK_SECRET', /^[\w-]{16,256}$/);

  const S3_ENDPOINT = url('S3_ENDPOINT', ['http:', 'https:']);
  const S3_REGION = text('S3_REGION', /^[\w-]+$/);
  const S3_ACCESS_KEY = text('S3_ACCESS_KEY', /^\S+$/);
  const S3_SECRET_KEY = text('S3_SECRET_KEY', /^\S+$/);

  if (errors.length) throw new Error(errors.join('; '));
  return {
    PORT, DATABASE_URL, REDIS_URL, BOT_TOKEN, WEBHOOK_SECRET,
    S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY,
    ANTHROPIC_API_KEY: source.ANTHROPIC_API_KEY || undefined,
    NAI_API_KEY: source.NAI_API_KEY || undefined,
    WEB_APP_URL: source.WEB_APP_URL || undefined,
  };
}
