import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { readEnv, type Env } from '../src/env.js';

async function health(env: Env) {
  const app = await NestFactory.create(AppModule.register(env), { logger: false });
  app.enableShutdownHooks();
  try {
    await app.listen(0, '127.0.0.1');
    const res = await fetch(`${await app.getUrl()}/health`);
    return { status: res.status, body: await res.json() };
  } finally {
    await app.close();
  }
}

test('baza va Redis ishlayotganda 200', async () => {
  const res = await health(readEnv(process.env));
  assert.deepEqual(res, { status: 200, body: { db: true, redis: true } });
});

test("baza o'chiq bo'lsa 503", async () => {
  const res = await health({ ...readEnv(process.env), DATABASE_URL: 'postgresql://ijara:dev@127.0.0.1:1/ijara' });
  assert.equal(res.status, 503);
});
