import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { AppModule } from '../src/app.module.js';
import { verifyInitData } from '../src/auth/init-data.js';
import { readEnv } from '../src/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

// Testda haqiqiy token ishlatilmaydi.
const BOT_TOKEN = '1:test-token';
const WEBHOOK_SECRET = 'test-webhook-secret';
const env = readEnv({ ...process.env, BOT_TOKEN, WEBHOOK_SECRET });
const ids = [900000001, 900000002];

let app: INestApplication;
let url: string;

async function cleanup() {
  await app.get(PrismaClient).user.deleteMany({ where: { telegramId: { in: ids.map(BigInt) } } });
  const redis = app.get(Redis);
  const keys = await redis.keys('limit:auth:*');
  if (keys.length) await redis.del(...keys);
}

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: false });
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  await cleanup();
});

after(async () => {
  await cleanup();
  await app.close();
});

function sign(id: number, authDate = Math.floor(Date.now() / 1000), token = BOT_TOKEN) {
  const fields: Record<string, string> = {
    auth_date: String(authDate),
    signature: 'abc',
    user: JSON.stringify({ id, first_name: 'Ali', last_name: 'Test', language_code: 'ru' }),
  };
  const checkString = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(checkString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.text() };
}

const login = async (id: number) => JSON.parse((await post('/auth/telegram', { initData: sign(id) })).body);
const me = async (token: string) => {
  const res = await fetch(`${url}/me`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, user: await res.json() };
};
const share = (from: number, userId: number, secret = WEBHOOK_SECRET) =>
  post(
    '/telegram/webhook',
    { message: { from: { id: from }, contact: { user_id: userId, phone_number: '998900000000' } } },
    { 'x-telegram-bot-api-secret-token': secret },
  );

test("soxta, o'zgartirilgan va eskirgan initData rad etiladi", () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(verifyInitData(sign(1), BOT_TOKEN)?.name, 'Ali Test');
  assert.equal(verifyInitData(sign(1, now, '2:boshqa'), BOT_TOKEN), null);
  assert.equal(verifyInitData(sign(1).replace('Ali', 'Vali'), BOT_TOKEN), null);
  assert.equal(verifyInitData(sign(1, now - 25 * 3600), BOT_TOKEN), null);
  assert.equal(verifyInitData('', BOT_TOKEN), null);
});

test("kirish foydalanuvchi yaratadi va sessiya /me ni ochadi", async () => {
  const first = await login(ids[0]!);
  assert.equal(first.user.locale, 'ru');
  assert.equal(first.user.role, 'user');
  assert.equal('telegramId' in first.user, false);
  assert.equal((await login(ids[0]!)).user.id, first.user.id);
  assert.equal((await me(first.token)).user.id, first.user.id);
  assert.equal((await me('notogri')).status, 401);
  assert.equal((await post('/auth/telegram', { initData: 'hash=00' })).status, 401);
});

test("raqam faqat to'g'ri sir va o'z kontakti bilan saqlanadi", async () => {
  const { token } = await login(ids[0]!);
  assert.equal((await share(ids[0]!, ids[0]!, 'xato')).status, 401);
  await share(ids[0]!, ids[1]!);
  assert.equal((await me(token)).user.phone, null);
  await share(ids[0]!, ids[0]!);
  assert.equal((await me(token)).user.phone, '+998900000000');

  const other = await login(ids[1]!);
  assert.equal((await share(ids[1]!, ids[1]!)).status, 200);
  assert.equal((await me(other.token)).user.phone, '+998900000000');
  assert.equal((await me(token)).user.phone, null);
});

test("foydalanuvchi faqat tilini o'zgartira oladi", async () => {
  const { token } = await login(ids[0]!);
  const patch = async (body: unknown) => {
    const res = await fetch(`${url}/me`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.status;
  };
  assert.equal(await patch({ role: 'moderator' }), 400);
  assert.equal(await patch({ locale: 'uz' }), 200);
  const { user } = await me(token);
  assert.deepEqual([user.locale, user.role], ['uz', 'user']);
});

test("kirish limiti har foydalanuvchiga alohida: bir kishi boshqalarni to'sib qo'ymaydi", async () => {
  for (let i = 0; i < 31; i++) assert.equal((await post('/auth/telegram', {})).status, 401);
  let status = 0;
  for (let i = 0; i < 31; i++) status = (await post('/auth/telegram', { initData: sign(ids[0]!) })).status;
  assert.equal(status, 429);
  assert.equal((await post('/auth/telegram', { initData: sign(ids[1]!) })).status, 200);
});
