import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkVideo, getStatus, submit, type Client, type State } from './kiri.ts';

const meta = { apartment: 'k1', room: 'zal' };
const video = new Blob(['x']);
const save = async () => {};

function fake(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client: Client = {
    apiKey: 'test',
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(body), { status });
    },
  };
  return { client, calls };
}

test('video bir marta yuboriladi', async () => {
  const { client, calls } = fake({ code: 0, msg: 'success', data: { serialize: 'abc' } });
  const state: State = {};
  assert.equal(await submit(client, state, 'h', meta, video, save), 'abc');
  assert.equal(await submit(client, state, 'h', meta, video, save), 'abc');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'https://api.kiriengine.app/api/v1/open/3dgs/video');
});

test("javobsiz qolgan yuborish qayta takrorlanmaydi", async () => {
  const { client, calls } = fake({}, 500);
  const state: State = {};
  await assert.rejects(submit(client, state, 'h', meta, video, save), /HTTP 500/);
  await assert.rejects(submit(client, state, 'h', meta, video, save), /javob olinmagan/);
  assert.equal(calls.length, 1);
});

test("noto'g'ri kalitdan keyin qayta yuborish mumkin", async () => {
  const state: State = {};
  await assert.rejects(submit(fake({}, 401).client, state, 'h', meta, video, save), /HTTP 401/);
  assert.equal(state.h, undefined);
});

test('API xato kodi exception beradi', async () => {
  const { client } = fake({ code: 2001, msg: 'no credit', data: null });
  await assert.rejects(getStatus(client, 'abc'), /2001/);
});

test('video cheklovlari', () => {
  assert.deepEqual(checkVideo({ width: 1080, height: 1920, seconds: 180 }), []);
  assert.equal(checkVideo({ width: 3840, height: 2160, seconds: 181 }).length, 2);
  assert.equal(checkVideo({ width: 1920, height: 1080, seconds: NaN }).length, 1);
});
