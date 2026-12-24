import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
after(() => db.$disconnect());

const rollback = new Error('rollback');

/** Har test tranzaksiyada ishlaydi va bazada iz qoldirmaydi. */
async function inTransaction(run: (tx: Prisma.TransactionClient) => Promise<void>) {
  await assert.rejects(
    db.$transaction(async (tx) => {
      await run(tx);
      throw rollback;
    }),
    (error) => error === rollback,
  );
}

const listing = (ownerId: string) => ({
  ownerId,
  city: 'Toshkent',
  district: 'Yunusobod',
  mahalla: 'Test',
  address: 'Test 1',
  price: 300,
  rooms: 2,
  minTerm: 6,
});

const user = (tx: Prisma.TransactionClient, telegramId: bigint) =>
  tx.user.create({ data: { telegramId, name: 'Test' } });

test("yangi e'lon qoralama va egaligi tasdiqlanmagan", async () => {
  await inTransaction(async (tx) => {
    const owner = await user(tx, -1n);
    const created = await tx.listing.create({ data: listing(owner.id) });
    assert.equal(owner.role, 'user');
    assert.equal(created.status, 'draft');
    assert.equal(created.ownershipVerifiedAt, null);
  });
});

test("bir ijarachi bir e'longa ikki marta ariza bera olmaydi", async () => {
  await inTransaction(async (tx) => {
    const owner = await user(tx, -1n);
    const tenant = await user(tx, -2n);
    const { id: listingId } = await tx.listing.create({ data: listing(owner.id) });
    const data = { listingId, tenantId: tenant.id };
    await tx.application.create({ data });
    await assert.rejects(tx.application.create({ data }), { code: 'P2002' });
  });
});

test("manfiy narx bazaga yozilmaydi", async () => {
  await inTransaction(async (tx) => {
    const owner = await user(tx, -1n);
    await assert.rejects(tx.listing.create({ data: { ...listing(owner.id), price: -1 } }), /Listing_values_check/);
  });
});
