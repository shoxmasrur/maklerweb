export type Env = { PORT: number; DATABASE_URL: string; REDIS_URL: string };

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

  if (errors.length) throw new Error(errors.join('; '));
  return { PORT, DATABASE_URL, REDIS_URL };
}
