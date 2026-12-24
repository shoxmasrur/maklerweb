import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { Sessions } from '../src/auth/session.js';
import { readEnv } from '../src/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Storage } from '../src/storage/storage.js';

const telegramIds = [900000021n, 900000022n];
const base = { city: 'Toshkent', district: 'Yunusobod', mahalla: 'Bodomzor', address: '1-uy', price: 300, rooms: 2 };

let app: INestApplication;
let url: string;
let db: PrismaClient;
let owner: string;
let stranger: string;

async function cleanup() {
  const where = { owner: { telegramId: { in: telegramIds } } };
  const media = await db.media.findMany({ where: { listing: where } });
  await Promise.all(media.map((m) => app.get(Storage).delete('media', m.fileKey)));
  await db.listing.deleteMany({ where });
  await db.user.deleteMany({ where: { telegramId: { in: telegramIds } } });
}

before(async () => {
  app = await NestFactory.create(AppModule.register(readEnv(process.env)), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  db = app.get(PrismaClient);
  await app.get(Storage).createBuckets();
  await cleanup();
  [owner, stranger] = (await Promise.all(
    telegramIds.map(async (telegramId) => {
      const user = await db.user.create({ data: { telegramId, name: 'Test' } });
      return app.get(Sessions).create(user.id);
    }),
  )) as [string, string];
});

after(async () => {
  const redis = app.get(Redis);
  const users = await db.user.findMany({ where: { telegramId: { in: telegramIds } } });
  await redis.del(...users.flatMap((u) => [`limit:listing:${u.id}`, `limit:upload:${u.id}`]));
  await cleanup();
  await app.close();
});

async function call(method: string, path: string, token = owner, body?: unknown) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const textBody = await res.text();
  return { status: res.status, body: textBody ? JSON.parse(textBody) : null };
}

const create = async () => (await call('POST', '/listings', owner, base)).body;

async function upload(listingId: string, file: Buffer, contentType = 'image/jpeg') {
  const path = `/listings/${listingId}/photos`;
  const link = (await call('POST', `${path}/upload-url`, owner, { contentType, size: file.length })).body;
  const put = await fetch(link.url, { method: 'PUT', body: new Uint8Array(file), headers: { 'content-type': contentType } });
  assert.equal(put.status, 200);
  return { key: link.key, result: await call('POST', path, owner, { key: link.key }) };
}

test("faqat joylashuv, narx va xona soni bilan e'lon yaratiladi", async () => {
  const listing = await create();
  assert.equal(listing.status, 'draft');
  assert.equal(listing.currency, 'UZS');
  assert.equal(listing.minTerm, null);
  assert.equal(listing.ownershipVerified, false);
  assert.equal('ownerId' in listing, false);
});

test("noto'g'ri va ruxsatsiz maydonlar rad etiladi", async () => {
  const res = await call('POST', '/listings', owner, { ...base, price: -1, status: 'active' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.fields.sort(), ['body', 'price']);
  assert.equal((await call('POST', '/listings', owner, { ...base, latitude: 41 })).status, 400);
  assert.equal((await call('POST', '/listings', 'soxta', base)).status, 401);
});

test("begona odam e'lonni ko'ra va o'zgartira olmaydi", async () => {
  const { id } = await create();
  assert.equal((await call('GET', `/listings/${id}`, stranger)).status, 404);
  assert.equal((await call('PATCH', `/listings/${id}`, stranger, { price: 1 })).status, 404);
  assert.equal((await call('POST', `/listings/${id}/submit`, stranger)).status, 404);
  assert.equal((await call('GET', '/listings/mine', stranger)).body.length, 0);
});

test("manzil o'zgarsa faol e'lon qayta tekshiriladi, narx o'zgarsa yo'q", async () => {
  const { id } = await create();
  assert.equal((await call('POST', `/listings/${id}/submit`)).body.status, 'moderation');
  assert.equal((await call('POST', `/listings/${id}/submit`)).status, 409);
  await db.listing.update({ where: { id }, data: { status: 'active', ownershipVerifiedAt: new Date() } });

  const cheaper = (await call('PATCH', `/listings/${id}`, owner, { price: 250 })).body;
  assert.deepEqual([cheaper.status, cheaper.ownershipVerified, cheaper.price], ['active', true, '250']);
  const moved = (await call('PATCH', `/listings/${id}`, owner, { address: '2-uy' })).body;
  assert.deepEqual([moved.status, moved.ownershipVerified], ['moderation', false]);
});

test("rasmdagi GPS va boshqa metama'lumot o'chiriladi", async () => {
  const { id } = await create();
  const photo = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'maxfiy' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 18/1 0/1' } })
    .toBuffer();
  assert.ok((await sharp(photo).metadata()).exif);

  const { key, result } = await upload(id, photo);
  assert.equal(result.status, 201);
  const stored = Buffer.from(await (await fetch(result.body.url)).arrayBuffer());
  assert.equal((await sharp(stored).metadata()).exif, undefined);
  assert.equal(await app.get(Storage).get('media', key), null);
  assert.equal((await call('GET', `/listings/${id}`)).body.photos.length, 1);

  assert.equal((await call('DELETE', `/listings/${id}/photos/${result.body.id}`, stranger)).status, 404);
  assert.equal((await call('DELETE', `/listings/${id}/photos/${result.body.id}`)).status, 204);
  assert.equal((await call('GET', `/listings/${id}`)).body.photos.length, 0);
});

test("rasm bo'lmagan fayl va boshqa e'lonning kaliti qabul qilinmaydi", async () => {
  const [first, second] = [await create(), await create()];
  const { key, result } = await upload(first.id, Buffer.from('<script>alert(1)</script>'));
  assert.equal(result.status, 400);
  assert.equal(await app.get(Storage).get('media', key), null);
  assert.equal((await call('POST', `/listings/${second.id}/photos`, owner, { key })).status, 400);
  const tooBig = { contentType: 'image/jpeg', size: 11 * 1024 * 1024 };
  assert.equal((await call('POST', `/listings/${first.id}/photos/upload-url`, owner, tooBig)).status, 400);
});
