// To'liq jarayon (REJA 6.5): e'londan "Pulni oldim" gacha. 6-bosqich mezoni: e'lon yopiladi,
// boshqa nomzodlarga xabar boradi. Claude va Telegram o'rnida stub.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { Interviewer } from '../src/ai/interviewer.js';
import { AppModule } from '../src/app.module.js';
import { Sessions } from '../src/auth/session.js';
import { readEnv } from '../src/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Storage } from '../src/storage/storage.js';
import { Notifier } from '../src/telegram/notifier.js';

// egasi, moderator, tanlanadigan ijarachi, ikkinchi nomzod
const telegramIds = [900000051n, 900000052n, 900000053n, 900000054n];

let app: INestApplication;
let url: string;
let db: PrismaClient;
let tokens: string[];
const sent: { to: bigint; text: string }[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { telegramId: { in: telegramIds } } });
  const ids = users.map((u) => u.id);
  const listing = { ownerId: { in: ids } };
  const documents = await db.document.findMany({ where: { application: { listing } } });
  await Promise.all(documents.map((d) => app.get(Storage).delete('documents', d.fileKey)));
  await db.document.deleteMany({ where: { application: { listing } } });
  await db.paymentMark.deleteMany({ where: { application: { listing } } });
  await db.application.deleteMany({ where: { listing } });
  await db.listing.deleteMany({ where: listing });
  await db.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  const keys = ids.flatMap((id) => [`limit:listing:${id}`, `limit:ai-questions:${id}`, `limit:chat:${id}`, `limit:document:${id}`]);
  if (keys.length) await app.get(Redis).del(...keys);
}

before(async () => {
  app = await NestFactory.create(AppModule.register(readEnv(process.env)), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  app.get(Notifier).send = async (to, text) => void sent.push({ to, text });
  const ai = app.get(Interviewer);
  ai.questions = async () => ({
    items: [{ rule: "Nikohda bo'lsin", question: 'Turmush qurganmisiz?', proof: 'Nikoh guvohnomasi' }],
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
  tokens = await Promise.all(
    telegramIds.map(async (telegramId, index) => {
      const data = {
        telegramId,
        name: `E2E ${index}`,
        ...(index === 0 && { phone: '+998000000051' }),
        ...(index === 1 && { role: 'moderator' as const }),
        ...(index === 3 && { locale: 'ru' as const }),
      };
      return app.get(Sessions).create((await db.user.create({ data })).id);
    }),
  );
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

test("e'londan ijaraga berishgacha", async () => {
  const [owner, moderator, tenant, other] = tokens as [string, string, string, string];

  // 1-2. E'lon va moderatsiya
  const listingId = (await call('POST', '/listings', owner, {
    city: 'Toshkent', district: 'E2E', mahalla: 'Bodomzor', address: '1-uy', price: 300, currency: 'USD', rooms: 2,
  })).body.id as string;
  assert.equal((await call('POST', `/listings/${listingId}/submit`, owner)).status, 200);
  const version = (await db.listing.findUniqueOrThrow({ where: { id: listingId } })).updatedAt.toISOString();
  assert.equal((await call('POST', `/moderation/listings/${listingId}/approve`, moderator, { version })).status, 204);

  // 3. Talabdan savollar, uy egasi tasdiqlaydi
  const draft = (await call('POST', `/listings/${listingId}/questions/generate`, owner, { text: 'Faqat oilaga beraman' })).body;
  const questions = draft.questions.map(({ id, text }: { id: string; text: string }) => ({ id, text }));
  assert.equal((await call('PUT', `/listings/${listingId}/questions`, owner, { questions })).status, 200);

  // 4-5. Ikki ijarachi topadi va AI bilan gaplashadi
  for (const token of [tenant, other]) {
    const found = (await call('GET', '/catalog?district=E2E', token)).body;
    assert.deepEqual(found.map((l: { id: string }) => l.id), [listingId]);
    assert.equal('address' in found[0], false);
    for (const text of [undefined, 'ha']) {
      for (const key of await app.get(Redis).keys('limit:chat-turn:*')) await app.get(Redis).del(key);
      await call('POST', `/catalog/${listingId}/chat`, token, text ? { text } : {});
    }
  }

  // 6. Uy egasi birini tasdiqlaydi
  const candidates = (await call('GET', `/listings/${listingId}/applications`, owner)).body as { id: string; name: string }[];
  const chosen = candidates.find((c) => c.name === 'E2E 2')!.id;
  const payment = { amount: 300, paidAt: '2026-01-10', periodStart: '2026-01-10', periodEnd: '2026-02-10' };
  const pay = (token: string, body: unknown = payment) => call('POST', `/applications/${chosen}/payment`, token, body);
  assert.equal((await pay(owner)).status, 409, 'tasdiqlanmagan nomzoddan pul olinmaydi');
  assert.equal((await db.listing.findUniqueOrThrow({ where: { id: listingId } })).status, 'active');
  assert.equal((await call('POST', `/applications/${chosen}/approve`, owner)).status, 204);
  const approved = sent.findLast((m) => m.to === telegramIds[2])!.text;
  assert.match(approved, /\+998000000051/);
  assert.match(approved, /Uyni ko'rmaguncha pul bermang/);

  // 7-8. Hujjat yuklanadi va ko'riladi
  const [required] = (await call('GET', `/applications/${chosen}/documents`, tenant)).body;
  const uploaded = await fetch(`${url}/applications/${chosen}/documents/${required.requirementId}?consent=true`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tenant}`, 'content-type': 'application/pdf' },
    body: '%PDF-1.7 sinov',
  });
  assert.equal(uploaded.status, 204);
  const document = await db.document.findFirstOrThrow({ where: { applicationId: chosen } });
  assert.equal((await call('POST', `/documents/${document.id}/open`, owner)).status, 200);

  // 9. "Pulni oldim": e'lon yopiladi, boshqa nomzodga xabar boradi
  for (const token of [tenant, other]) assert.equal((await pay(token)).status, 404);
  assert.equal((await pay(owner, { ...payment, periodEnd: payment.periodStart })).status, 400);
  assert.equal((await pay(owner, { ...payment, paidAt: '2999-01-01' })).status, 400);
  const before = sent.length;
  assert.equal((await pay(owner)).status, 204);
  assert.equal((await pay(owner)).status, 409);

  const after = sent.slice(before);
  assert.equal(after.length, 2);
  assert.match(after.find((m) => m.to === telegramIds[2])!.text, /300 USD/);
  assert.match(after.find((m) => m.to === telegramIds[3])!.text, /уже занято/);
  assert.equal((await db.listing.findUniqueOrThrow({ where: { id: listingId } })).status, 'closed');
  assert.deepEqual((await call('GET', '/catalog?district=E2E', other)).body, []);
  assert.equal((await call('GET', '/applications/mine', tenant)).body[0].status, 'paid');
  assert.equal((await call('GET', '/applications/mine', other)).body[0].status, 'rejected');

  // Shartnoma uchun ma'lumot faqat egasiga
  assert.equal((await call('GET', `/listings/${listingId}/rental`, tenant)).status, 404);
  assert.deepEqual((await call('GET', `/listings/${listingId}/rental`, owner)).body.rental,
    { tenant: 'E2E 2', amount: '300', currency: 'USD', paidAt: '2026-01-10', periodStart: '2026-01-10', periodEnd: '2026-02-10' });
});
