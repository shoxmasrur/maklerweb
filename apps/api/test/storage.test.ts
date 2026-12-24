import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readEnv } from '../src/env.js';
import { Storage } from '../src/storage/storage.js';

const storage = new Storage(readEnv(process.env));
const key = storage.newKey();
const body = 'salom';

before(() => storage.createBuckets());
after(async () => {
  await storage.delete('documents', key);
  storage.close();
});

const put = (url: string, data: string, type = 'text/plain') =>
  fetch(url, { method: 'PUT', body: data, headers: { 'content-type': type } });

test('havola orqali yuklanadi va o\'qiladi', async () => {
  const up = await storage.uploadUrl('documents', key, 'text/plain', body.length);
  assert.equal((await put(up, body)).status, 200);
  const down = await storage.downloadUrl('documents', key);
  assert.equal(await (await fetch(down)).text(), body);
});

test("boshqa hajm yoki turdagi fayl qabul qilinmaydi", async () => {
  const up = await storage.uploadUrl('documents', key, 'text/plain', body.length);
  assert.equal((await put(up, `${body} ortiqcha`)).status, 403);
  assert.equal((await put(up, body, 'text/html')).status, 403);
});

test("imzosiz yoki o'zgartirilgan havola ochilmaydi", async () => {
  const url = new URL(await storage.downloadUrl('documents', key));
  assert.equal((await fetch(url.origin + url.pathname)).status, 403);
  url.pathname = url.pathname.replace('/documents/', '/media/');
  assert.equal((await fetch(url)).status, 403);
});

test('hujjat havolasi qisqa muddatli', async () => {
  const url = new URL(await storage.downloadUrl('documents', key));
  assert.equal(url.searchParams.get('X-Amz-Expires'), '120');
});
