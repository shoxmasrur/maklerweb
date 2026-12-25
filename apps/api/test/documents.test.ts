// FR-08, FR-09: hujjat faqat maqullangan nomzoddan, faqat e'lon egasiga, 30 kungacha (REJA 5.7).
// Haqiqiy hujjat ishlatilmaydi.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import sharp from 'sharp';
import { Interviewer } from '../src/ai/interviewer.js';
import { AppModule } from '../src/app.module.js';
import { from } from '../src/applications/status.js';
import { Sessions } from '../src/auth/session.js';
import { DocumentsController } from '../src/documents/documents.controller.js';
import { readEnv } from '../src/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Storage } from '../src/storage/storage.js';
import { Notifier } from '../src/telegram/notifier.js';

const telegramIds = [900000041n, 900000042n, 900000043n];
const DAY = 24 * 3600 * 1000;

let app: INestApplication;
let url: string;
let db: PrismaClient;
let owner: string;
let tenant: string;
let stranger: string;
const sent: string[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { telegramId: { in: telegramIds } } });
  const ids = users.map((u) => u.id);
  const listing = { ownerId: { in: ids } };
  const documents = await db.document.findMany({ where: { application: { listing } } });
  await Promise.all(documents.map((d) => app.get(Storage).delete('documents', d.fileKey)));
  await db.document.deleteMany({ where: { application: { listing } } });
  await db.application.deleteMany({ where: { listing } });
  await db.listing.deleteMany({ where: listing });
  await db.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  const keys = ids.flatMap((id) => [`limit:ai-questions:${id}`, `limit:chat:${id}`, `limit:document:${id}`]);
  if (keys.length) await app.get(Redis).del(...keys);
}

before(async () => {
  app = await NestFactory.create(AppModule.register(readEnv(process.env)), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  // Testlar Claude va Telegram'ga so'rov yubormaydi.
  app.get(Notifier).send = async (_telegramId, text) => void sent.push(text);
  const ai = app.get(Interviewer);
  ai.questions = async () => ({
    items: [
      { rule: "Nikohda bo'lsin", question: 'Turmush qurganmisiz?', proof: 'Nikoh guvohnomasi' },
      { rule: 'Chekmasin', question: 'Chekasizmi?', proof: null },
    ],
    skipped: [],
  });
  ai.reply = async (chat) => ({ answers: [{ id: 0, value: chat.history.at(-1)!.text }], reply: '', ownerQuestion: null });
  ai.evaluate = async (items) => ({
    answers: items.map((_item, id) => ({ id, match: 'yes' as const, note: 'sinov' })),
    summary: 'Xulosa',
  });
  url = await app.getUrl();
  db = app.get(PrismaClient);
  await app.get(Storage).createBuckets();
  await cleanup();
  [owner, tenant, stranger] = (await Promise.all(
    telegramIds.map(async (telegramId, index) => {
      const data = { telegramId, name: 'Test', ...(index === 0 && { phone: '+998000000041' }) };
      return app.get(Sessions).create((await db.user.create({ data })).id);
    }),
  )) as [string, string, string];
});

after(async () => {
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

const send = async (path: string, token: string, file: Uint8Array, type = 'application/pdf') =>
  (await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': type },
    body: new Uint8Array(file),
  })).status;

test("maqullanmagan holatdan hujjat bosqichiga o'tib bo'lmaydi", () => {
  assert.deepEqual(from('verified'), ['approved']);
  assert.equal(from('approved').includes('rejected'), false);
});

test("hujjat: faqat maqullangandan keyin, faqat egasiga, 30 kundan keyin o'chadi", async () => {
  const listingId = (await call('POST', '/listings', owner, {
    city: 'Toshkent', district: 'Yunusobod', mahalla: 'Bodomzor', address: '1-uy', price: 300, rooms: 2,
  })).body.id as string;
  await db.listing.update({ where: { id: listingId }, data: { status: 'active' } });
  const draft = (await call('POST', `/listings/${listingId}/questions/generate`, owner, { text: 'Nikohda va chekmaydigan' })).body;
  assert.deepEqual(draft.questions.map((q: { proof: boolean }) => q.proof), [true, false]);
  const questions = draft.questions.map(({ id, text }: { id: string; text: string }) => ({ id, text }));
  assert.equal((await call('PUT', `/listings/${listingId}/questions`, owner, { questions })).status, 200);

  for (const text of [undefined, 'ha', "yo'q"]) {
    for (const key of await app.get(Redis).keys('limit:chat-turn:*')) await app.get(Redis).del(key);
    await call('POST', `/catalog/${listingId}/chat`, tenant, text ? { text } : {});
  }
  const candidates = async () => (await call('GET', `/listings/${listingId}/applications`, owner)).body;
  const [{ id, status, documents }] = await candidates();
  assert.equal(status, 'ready');
  assert.deepEqual(documents, []);

  const requirement = await db.requirement.findFirstOrThrow({ where: { listingId, needsProof: true } });
  const path = `/applications/${id}/documents/${requirement.id}`;
  const pdf = Buffer.from('%PDF-1.7 sinov');
  assert.deepEqual((await call('GET', `/applications/${id}/documents`, tenant)).body, []);
  assert.equal(await send(`${path}?consent=true`, tenant, pdf), 409);

  assert.equal((await call('POST', `/applications/${id}/approve`, owner)).status, 204);
  assert.ok(sent.some((text) => text.includes('Nikoh guvohnomasi')));
  assert.deepEqual((await call('GET', `/applications/${id}/documents`, tenant)).body,
    [{ requirementId: requirement.id, label: 'Nikoh guvohnomasi', uploaded: false }]);
  assert.equal((await call('GET', `/applications/${id}/documents`, stranger)).status, 404);
  assert.equal(await send(`${path}?consent=true`, stranger, pdf), 404);
  assert.equal(await send(path, tenant, pdf), 400);
  assert.equal(await send(`${path}?consent=true`, tenant, Buffer.from('<html>')), 400);

  const photo = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } })
    .jpeg().withExif({ IFD0: { Copyright: 'maxfiy' } }).toBuffer();
  assert.equal(await send(`${path}?consent=true`, tenant, photo, 'image/jpeg'), 204);
  const first = await db.document.findFirstOrThrow({ where: { applicationId: id } });
  const stored = await app.get(Storage).get('documents', first.fileKey);
  assert.equal((await sharp(stored!).metadata()).exif, undefined);

  // Qayta yuklansa, eski fayl darrov o'chadi.
  assert.equal(await send(`${path}?consent=true`, tenant, pdf), 204);
  assert.equal(await app.get(Storage).get('documents', first.fileKey), null);
  const document = await db.document.findFirstOrThrow({ where: { applicationId: id, status: 'uploaded' } });

  for (const token of [tenant, stranger]) {
    assert.equal((await call('POST', `/documents/${document.id}/open`, token)).status, 404);
  }
  const opened = await call('POST', `/documents/${document.id}/open`, owner);
  assert.equal(opened.status, 200);
  assert.match(opened.body.url, /X-Amz-Expires=120/);
  assert.equal((await candidates())[0].status, 'verified');
  assert.equal(await db.auditLog.count({ where: { action: 'document.open', entityId: document.id } }), 1);
  assert.equal(await db.auditLog.count({ where: { action: 'document.consent', entityId: id } }), 2);
  const mine = (await call('GET', '/applications/mine', tenant)).body;
  assert.equal(mine[0].owner.phone, '+998000000041');

  const purge = (now: number) => app.get(DocumentsController).purge(new Date(now));
  await purge(Date.now());
  assert.equal((await db.document.findUniqueOrThrow({ where: { id: document.id } })).deleteAt, null);

  assert.equal((await call('POST', `/applications/${id}/reject`, owner)).status, 204);
  assert.equal((await call('POST', `/documents/${document.id}/open`, owner)).status, 404);
  const rejectedAt = Date.now();
  await purge(rejectedAt);
  await purge(rejectedAt + 29 * DAY);
  assert.notEqual(await app.get(Storage).get('documents', document.fileKey), null);
  await purge(rejectedAt + 31 * DAY);
  assert.equal(await app.get(Storage).get('documents', document.fileKey), null);
  assert.equal((await db.document.findUniqueOrThrow({ where: { id: document.id } })).status, 'deleted');
});
