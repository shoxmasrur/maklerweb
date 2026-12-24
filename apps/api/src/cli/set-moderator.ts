// Moderator tayinlash: `pnpm --filter @ijara/api moderator <telegramId>`
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

const id = process.argv[2] ?? '';
if (!/^\d{1,19}$/.test(id)) {
  console.error('Ishlatish: pnpm --filter @ijara/api moderator <telegramId>');
  process.exit(1);
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const telegramId = BigInt(id);
// Hali kirmagan bo'lsa ham tayinlanadi; ism birinchi kirishda Telegram'dan yangilanadi.
const user = await db.user.upsert({
  where: { telegramId },
  create: { telegramId, name: 'Moderator', role: 'moderator' },
  update: { role: 'moderator' },
});
console.log(`Moderator: ${user.name} (${id})`);
await db.$disconnect();
