import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { AppModule } from '../src/app.module.js';
import { Sessions } from '../src/auth/session.js';
import { readEnv } from '../src/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Storage } from '../src/storage/storage.js';

const telegramIds = [900000031n, 900000032n, 900000033n];
const base = { city: 'T', district: 'T', mahalla: 'T', address: '1', price: 300, rooms: 2, cadastreNumber: '10:01' };

let app: INestApplication;
let url: string;
let db: PrismaClient;
let owner: string;
let moderator: string;
let tenant: string;

async function cleanup() {
  const user = { telegramId: { in: telegramIds } };
  const listing = { owner: user };
  const documents = await db.ownershipDocument.findMany({ where: { listing } });
  await Promise.all(documents.map((d) => app.get(Storage).delete('documents', d.fileKey)));
  await db.auditLog.deleteMany({ where: { user } });
  await db.complaint.deleteMany({ where: { listing } });
  await db.ownershipDocument.deleteMany({ where: { listing } });
  await db.listing.deleteMany({ where: listing });
  await db.user.deleteMany({ where: user });
}

before(async () => {
  app = await NestFactory.create(AppModule.register(readEnv(process.env)), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  db = app.get(PrismaClient);
  await app.get(Storage).createBuckets();
  await cleanup();
  [owner, moderator, tenant] = (await Promise.all(
    telegramIds.map(async (telegramId, i) => {
      const user = await db.user.create({ data: { telegramId, name: 'Test', role: i === 1 ? 'moderator' : 'user' } });
      return app.get(Sessions).create(user.id);
    }),
  )) as [string, string, string];
});

after(async () => {
  const users = await db.user.findMany({ where: { telegramId: { in: telegramIds } } });
  const keys = users.flatMap((u) => ['listing', 'upload', 'complaint'].map((name) => `limit:${name}:${u.id}`));
  await app.get(Redis).del(...keys);
  await cleanup();
  await app.close();
});

async function call(method: string, path: string, token: string, body?: unknown) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function submitted() {
  const { id } = (await call('POST', '/listings', owner, base)).body;
  await call('POST', `/listings/${id}/submit`, owner);
  return id as string;
}

const queued = async (id: string) =>
  (await call('GET', '/moderation/listings', moderator)).body.find((l: { id: string }) => l.id === id);

async function uploadDocument(listingId: string, content: string) {
  const path = `/listings/${listingId}/ownership-documents`;
  const request = { contentType: 'application/pdf', size: content.length };
  const link = (await call('POST', `${path}/upload-url`, owner, request)).body;
  await fetch(link.url, { method: 'PUT', body: content, headers: { 'content-type': 'application/pdf' } });
  return call('POST', path, owner, { key: link.key });
}

test("oddiy foydalanuvchi moderator bo'limiga kira olmaydi", async () => {
  assert.equal((await call('GET', '/moderation/listings', owner)).status, 403);
  assert.equal((await call('GET', '/moderation/complaints', tenant)).status, 403);
  assert.equal((await call('GET', '/moderation/listings', 'soxta')).status, 401);
});

test("eski versiyani tasdiqlab bo'lmaydi, yangisi tasdiqlanadi", async () => {
  const id = await submitted();
  const seen = await queued(id);
  await call('PATCH', `/listings/${id}`, owner, { address: '2' });
  const stale = { version: seen.version };
  assert.equal((await call('POST', `/moderation/listings/${id}/approve`, moderator, stale)).status, 409);
  const fresh = { version: (await queued(id)).version };
  assert.equal((await call('POST', `/moderation/listings/${id}/approve`, moderator, fresh)).status, 204);
  assert.equal((await call('GET', `/listings/${id}`, owner)).body.status, 'active');
  assert.equal(await db.auditLog.count({ where: { entityId: id, action: 'listing.approve' } }), 1);
});

test("rad etish sababi uy egasiga ko'rinadi va qayta yuborishda o'chadi", async () => {
  const id = await submitted();
  const { version } = await queued(id);
  await call('POST', `/moderation/listings/${id}/reject`, moderator, { version, reason: 'Rasm yo\'q' });
  assert.equal((await call('GET', `/listings/${id}`, owner)).body.rejectReason, "Rasm yo'q");
  assert.equal((await call('POST', `/listings/${id}/submit`, owner)).body.rejectReason, null);
});

test("egalik faqat ochib ko'rilgan hujjat bilan tasdiqlanadi, ochilish jurnalga yoziladi", async () => {
  const id = await submitted();
  assert.equal((await uploadDocument(id, '<html>')).status, 400);
  const document = (await uploadDocument(id, '%PDF-1.7 test')).body;
  const verify = async () =>
    call('POST', `/moderation/listings/${id}/ownership`, moderator, { version: (await queued(id)).version, verified: true });
  assert.equal((await verify()).status, 409);

  assert.equal((await call('POST', `/moderation/ownership/${document.id}/open`, owner)).status, 403);
  const opened = await call('POST', `/moderation/ownership/${document.id}/open`, moderator);
  assert.equal(await (await fetch(opened.body.url)).text(), '%PDF-1.7 test');
  assert.equal(await db.auditLog.count({ where: { entityId: document.id, action: 'document.open' } }), 1);
  assert.equal((await verify()).status, 204);
  assert.equal((await call('GET', `/listings/${id}`, owner)).body.ownershipVerified, true);
});

test("shikoyat faqat faol begona e'lonka yuboriladi; moderator e'lonni yopadi", async () => {
  const id = await submitted();
  const complain = (token: string) => call('POST', `/listings/${id}/complaints`, token, { reason: 'Firibgar' });
  assert.equal((await complain(tenant)).status, 404);
  await db.listing.update({ where: { id }, data: { status: 'active' } });
  assert.equal((await complain(owner)).status, 404);
  const first = (await complain(tenant)).body.id;
  assert.equal((await complain(tenant)).body.id, first);

  const decision = { status: 'resolved', closeListing: true };
  assert.equal((await call('POST', `/moderation/complaints/${first}`, moderator, decision)).status, 204);
  assert.equal((await call('POST', `/moderation/complaints/${first}`, moderator, decision)).status, 409);
  assert.equal((await call('GET', `/listings/${id}`, owner)).body.status, 'closed');
});
