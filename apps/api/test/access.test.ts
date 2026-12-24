import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ForbiddenException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Access, Audit, ModeratorGuard } from '../src/access/access.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const telegramIds = [900000011n, 900000012n];
let ownerId: string;
let otherId: string;
let listingId: string;

async function cleanup() {
  const user = { telegramId: { in: telegramIds } };
  await db.auditLog.deleteMany({ where: { user } });
  await db.listing.deleteMany({ where: { owner: user } });
  await db.user.deleteMany({ where: user });
}

before(async () => {
  await cleanup();
  const [owner, other] = await Promise.all(
    telegramIds.map((telegramId) => db.user.create({ data: { telegramId, name: 'Test' } })),
  );
  ownerId = owner!.id;
  otherId = other!.id;
  const listing = await db.listing.create({
    data: { ownerId, city: 'T', district: 'T', mahalla: 'T', address: 'T', price: 1, rooms: 1 },
  });
  listingId = listing.id;
});

after(async () => {
  await cleanup();
  await db.$disconnect();
});

const context = (userId?: string) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers: {}, userId }) }) }) as unknown as ExecutionContext;

test("e'lonni faqat egasi oladi", async () => {
  const access = new Access(db);
  assert.equal((await access.ownListing(ownerId, listingId)).id, listingId);
  await assert.rejects(access.ownListing(otherId, listingId), NotFoundException);
  await assert.rejects(access.ownListing(ownerId, ''), NotFoundException);
  await assert.rejects(access.ownListing(undefined as unknown as string, listingId), NotFoundException);
});

test('moderator roli bazadan har safar tekshiriladi', async () => {
  const guard = new ModeratorGuard(db);
  await assert.rejects(guard.canActivate(context()), ForbiddenException);
  await assert.rejects(guard.canActivate(context(otherId)), ForbiddenException);
  await db.user.update({ where: { id: otherId }, data: { role: 'moderator' } });
  assert.equal(await guard.canActivate(context(otherId)), true);
  await db.user.update({ where: { id: otherId }, data: { role: 'user' } });
  await assert.rejects(guard.canActivate(context(otherId)), ForbiddenException);
});

test('audit yozuvi asosiy amal bekor bo\'lsa, saqlanmaydi', async () => {
  const audit = new Audit(db);
  const entry = { userId: ownerId, action: 'listing.open', entityType: 'Listing', entityId: listingId };
  await assert.rejects(
    db.$transaction(async (tx) => {
      await audit.record(entry, tx);
      throw new Error('bekor');
    }),
  );
  assert.equal(await db.auditLog.count({ where: { userId: ownerId } }), 0);
  await audit.record(entry);
  assert.equal(await db.auditLog.count({ where: { userId: ownerId } }), 1);
});
