import 'reflect-metadata';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { Interviewer, isForbidden, redact } from '../src/ai/interviewer.js';
import { ApplicationsController } from '../src/applications/applications.controller.js';
import { Notifier } from '../src/telegram/notifier.js';
import { Transcriber } from '../src/ai/transcriber.js';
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
const sent: { telegramId: bigint; text: string }[] = [];
const seenByAi: string[][] = [];

async function cleanup() {
  const where = { owner: { telegramId: { in: telegramIds } } };
  const media = await db.media.findMany({ where: { listing: where } });
  await Promise.all(media.map((m) => app.get(Storage).delete('media', m.fileKey)));
  await db.paymentMark.deleteMany({ where: { application: { listing: where } } });
  await db.application.deleteMany({ where: { OR: [{ listing: where }, { tenant: { telegramId: { in: telegramIds } } }] } });
  await db.listing.deleteMany({ where });
  await db.user.deleteMany({ where: { telegramId: { in: telegramIds } } });
}

before(async () => {
  app = await NestFactory.create(AppModule.register(readEnv(process.env)), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  // Testlar Claude va Telegram'ga so'rov yubormaydi.
  app.get(Notifier).send = async (telegramId, text) => void sent.push({ telegramId, text });
  app.get(Transcriber).text = async (audio, type) => `${type}:${audio.length}`;
  const ai = app.get(Interviewer);
  ai.questions = async () => ({
    items: [
      { rule: 'Oilali bo\'lsin', question: 'Oilalimisiz?', proof: null },
      { rule: 'Chekmasin', question: 'Chekasizmi?', proof: null },
    ],
    skipped: [],
  });
  ai.reply = async (chat) => chat.history.at(-1)!.text.endsWith('?')
    ? { answers: [], reply: '', ownerQuestion: 'Internet bormi?' }
    : { answers: chat.pending.length ? [{ id: 0, value: chat.history.at(-1)!.text }] : [], reply: 'Tushunarli.', ownerQuestion: null };
  ai.evaluate = async (items) => {
    seenByAi.push(items.map((item) => item.answer));
    return {
      answers: items.map((item, id) => ({ id, match: item.answer === 'ha' ? 'yes' as const : 'no' as const, note: 'sinov' })),
      summary: 'Xulosa',
    };
  };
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
  await redis.del(...users.flatMap((u) => [`limit:listing:${u.id}`, `limit:upload:${u.id}`, `limit:video:${u.id}`, `limit:ai-questions:${u.id}`, `limit:chat:${u.id}`, `limit:voice:${u.id}`]));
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

test("video qabul qilinadi, GPS va ovoz o'chiriladi; yaroqsizi rad etiladi", async () => {
  const directory = mkdtempSync(join(tmpdir(), 'test-video-'));
  try {
    const make = (name: string, size: string) => {
      const path = join(directory, name);
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}:duration=1`,
        '-f', 'lavfi', '-i', 'sine=duration=1', '-metadata', 'location=+41.3111+069.2797/', '-shortest', '-f', 'mov', path]);
      return readFileSync(path);
    };
    const { id } = await create();
    const path = `/listings/${id}/videos`;
    const send = async (file: Buffer) => {
      const contentType = 'video/mp4';
      const link = (await call('POST', `${path}/upload-url`, owner, { contentType, size: file.length })).body;
      const put = await fetch(link.url, { method: 'PUT', body: new Uint8Array(file), headers: { 'content-type': contentType } });
      assert.equal(put.status, 200);
      return call('POST', path, owner, { key: link.key });
    };

    const original = make('a.mp4', '640x360');
    assert.ok(original.includes('+41.3111'));
    const saved = await send(original);
    assert.equal(saved.status, 201);
    const stored = Buffer.from(await (await fetch(saved.body.url)).arrayBuffer());
    assert.equal(stored.includes('+41.3111'), false);
    const result = join(directory, 'natija.mp4');
    writeFileSync(result, stored);
    const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', result]);
    assert.equal(streams.toString().trim(), 'video');

    // Bitta e'londa bitta video.
    const second = await call('POST', `${path}/upload-url`, owner, { contentType: 'video/mp4', size: 10 });
    assert.equal(second.status, 409);
    assert.equal((await call('DELETE', `${path}/${saved.body.id}`, stranger)).status, 404);
    assert.equal((await call('DELETE', `${path}/${saved.body.id}`)).status, 204);

    assert.equal((await send(make('b.mp4', '2560x1440'))).status, 400);
    assert.equal((await send(Buffer.from('#EXTM3U\nbu video emas'))).status, 400);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("faol e'longa rasm qo'shilsa, qayta tekshiruvga o'tadi va egasi uni to'liq ko'radi", async () => {
  const { id } = await create();
  await db.listing.update({ where: { id }, data: { status: 'active' } });
  const image = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#000' } }).jpeg().toBuffer();
  assert.equal((await upload(id, image)).result.status, 201);
  const listing = (await call('GET', `/listings/${id}`)).body;
  assert.equal(listing.status, 'moderation');
  assert.equal(listing.photos.length, 1);
  assert.deepEqual(listing.videos, []);
});

test("qidiruvda faqat faol e'lon chiqadi, aniq manzil va egasi ko'rsatilmaydi", async () => {
  const { id } = (await call('POST', '/listings', owner, {
    ...base, mahalla: 'Qidiruv', latitude: 41.3, longitude: 69.2, cadastreNumber: '10:01',
  })).body;
  const found = async (query: string) =>
    (await call('GET', `/catalog?${query}`, stranger)).body.find((l: { id: string }) => l.id === id);
  assert.equal(await found(''), undefined);
  assert.equal((await call('GET', `/catalog/${id}`, stranger)).status, 404);

  await db.listing.update({ where: { id }, data: { status: 'active' } });
  const card = await found('city=Toshkent&district=Yunusobod&rooms=2&maxPrice=300&currency=UZS');
  assert.equal(card.own, false);
  assert.equal(await found('rooms=3'), undefined);
  assert.equal(await found('maxPrice=299'), undefined);
  assert.equal(await found('currency=USD&maxPrice=1000'), undefined);
  const details = (await call('GET', `/catalog/${id}`, stranger)).body;
  for (const hidden of ['address', 'latitude', 'longitude', 'cadastreNumber', 'ownerId', 'owner']) {
    assert.equal(hidden in card, false, hidden);
    assert.equal(hidden in details, false, hidden);
  }
  assert.equal((await call('GET', '/catalog?status=draft', stranger)).status, 400);
  assert.equal((await call('GET', '/catalog', 'soxta')).status, 401);
});

test("ariza: faqat tasdiqlangan savol beriladi, raqam tasdiqdan keyin ochiladi, natija e'lonni yopadi", async () => {
  const { id } = await create();
  await db.listing.update({ where: { id }, data: { status: 'active' } });
  const draft = (await call('POST', `/listings/${id}/questions/generate`, owner, { text: 'Oilali va chekmaydigan odam' })).body;
  assert.equal(draft.questions.length, 2);
  assert.equal((await call('POST', `/listings/${id}/questions/generate`, stranger, { text: 'begona odam matni' })).status, 404);

  const speak = (token: string) => fetch(`${url}/listings/${id}/questions/voice`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/webm' }, body: new Uint8Array([1, 2, 3]),
  });
  assert.deepEqual(await (await speak(owner)).json(), { text: 'audio/webm:3' });
  assert.equal((await speak(stranger)).status, 404);

  const forbidden = { questions: [{ id: draft.questions[0].id, text: 'Millatingiz qanaqa?' }] };
  assert.equal((await call('PUT', `/listings/${id}/questions`, owner, forbidden)).status, 400);
  const questions = draft.questions.map(({ id, text }: { id: string; text: string }) => ({ id, text }));
  assert.equal((await call('PUT', `/listings/${id}/questions`, owner, { questions })).status, 200);
  const say = async (body: object, token = stranger) => {
    for (const key of await app.get(Redis).keys('limit:chat-turn:*')) await app.get(Redis).del(key);
    return call('POST', `/catalog/${id}/chat`, token, body);
  };
  assert.equal((await say({}, owner)).status, 404);
  const started = (await say({})).body;
  assert.equal(started.status, 'new');
  assert.match(started.messages[0].text, /AI yordamchiman[\s\S]*Oilalimisiz\?/);
  assert.equal(JSON.stringify(started).includes('Oilali bo'), false);

  const asked = (await say({ text: 'Internet bormi?' })).body;
  assert.match(asked.messages.at(-1).text, /uy egasiga yubordim[\s\S]*Oilalimisiz\?/);
  assert.match((await say({ text: 'ha' })).body.messages.at(-1).text, /Chekasizmi\?/);
  assert.equal(seenByAi.length, 0);
  assert.equal((await say({ text: "yo'q" })).body.status, 'ready');
  assert.deepEqual(seenByAi.at(-1), ['ha', "yo'q"]);
  const notice = sent.findLast((m) => m.telegramId === telegramIds[0])!.text;
  assert.match(notice, /Moslik: 50% \(2 dan 1\)/);
  assert.match(notice, /Mos emas:\n• Chekasizmi\?\n {2}Javobi: yo'q/);


  assert.equal((await call('GET', `/listings/${id}/applications`, stranger)).status, 404);
  const [candidate] = (await call('GET', `/listings/${id}/applications`)).body;
  assert.equal(candidate.percent, 50);
  assert.equal(candidate.messages.length, 7);
  const path = `/applications/${candidate.id}/questions/${candidate.asked[0].id}`;
  assert.equal((await call('POST', path, stranger, { text: 'Bor' })).status, 404);
  assert.equal((await call('POST', path, owner, { text: 'Bor' })).status, 204);
  assert.equal((await call('POST', path, owner, { text: 'Yana' })).status, 409);
  assert.deepEqual((await call('GET', `/catalog/${id}/chat`, stranger)).body.messages.at(-1), { sender: 'owner', text: 'Bor' });
  assert.equal('phone' in candidate, false);

  const mine = async () => (await call('GET', '/applications/mine', stranger)).body.find(
    (a: { id: string }) => a.id === candidate.id);
  assert.equal((await mine()).owner, null);
  assert.equal((await call('POST', `/applications/${candidate.id}/approve`)).status, 409);
  await db.user.update({ where: { telegramId: telegramIds[0]! }, data: { phone: '+998000000021' } });
  assert.equal((await call('POST', `/applications/${candidate.id}/approve`, stranger)).status, 404);
  assert.equal((await call('POST', `/applications/${candidate.id}/approve`)).status, 204);
  assert.equal((await mine()).owner.phone, '+998000000021');
  assert.ok(sent.some((m) => m.telegramId === telegramIds[1] && m.text.includes('+998000000021')));

  const followUps = app.get(ApplicationsController);
  const before = sent.length;
  await followUps.followUps();
  assert.equal(sent.length, before);
  const tomorrow = new Date(Date.now() + 25 * 3600 * 1000);
  await followUps.followUps(tomorrow);
  await followUps.followUps(tomorrow);
  // Boshqa test fayllari parallel yuradi: faqat shu test egasiga kelgan eslatma sanaladi.
  assert.equal(sent.filter((m) => m.telegramId === telegramIds[0] && m.text.includes('kelishdingizmi')).length, 1);

  assert.equal((await call('POST', `/applications/${candidate.id}/payment`, owner,
    { amount: 300, paidAt: '2026-01-10', periodStart: '2026-01-10', periodEnd: '2026-02-10' })).status, 204);
  assert.equal((await db.listing.findUnique({ where: { id } }))?.status, 'closed');
});

test("AI'ga telefon va hujjat raqami yuborilmaydi; taqiqlangan savol tutiladi", () => {
  for (const secret of ['+998 90 123 45 67', '901234567', '90 123 45 67', 'AB 1234567', '31234567890123']) {
    assert.equal(redact(`raqam ${secret} edi`), 'raqam [raqam yashirildi] edi', secret);
  }
  assert.equal(redact('oyiga 3 000 000 so\'m, 2 kishi'), "oyiga 3 000 000 so'm, 2 kishi");
  for (const text of ['Millatingiz?', 'Diningiz qaysi din?', "Sog'lig'ingiz qanday?", 'Ваша национальность?']) {
    assert.ok(isForbidden(text), text);
  }
  for (const text of ['Oilalimisiz?', 'Chekasizmi?', 'Qancha muddatga?', 'Sizda uy hayvoni bormi?']) {
    assert.equal(isForbidden(text), false, text);
  }
});
